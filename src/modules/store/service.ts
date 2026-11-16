// Online store, tied to stock and to the books.
//
// Visitor side (no account): read the catalog of a published store and place
// an order. Placing reserves the stock straight away, inside the same
// transaction, so the last piece cannot be sold twice. Prices come from the
// items, never from the visitor.
//
// Staff side (store.manage):
//   placed → confirmed: a sales order is made from the order (same prices)
//                       and confirmed; the reservation moves to it.
//   confirmed → shipped: the sales order is delivered: stock leaves at
//                        average cost, Dr cost of sales / Cr inventory.
//   shipped → delivered: the invoice is issued (Dr receivables / Cr sales /
//                        Cr VAT) and the payment recorded (cash on delivery,
//                        or the bank transfer).
//   placed or confirmed → cancelled: the reservation is released.
// The delivery fee is a service item, so it is on the invoice like any line.
import { authorize } from "@/server/kernel/authorize";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { qtySub } from "@/server/kernel/quantity";
import type { Ctx, Tx } from "@/server/kernel/db";
import { can, requireInAnyBranch, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { taxOf, toMinor } from "@/server/kernel/money";
import { nextNumber, orgToday } from "@/server/kernel/numbers";
import { productEnabled } from "@/modules/products/activation";
import { isStockItem, lockStockLevels, release, reserveForOrg, warehouseBranch } from "@/modules/inventory/service";
import { cancelSalesOrder, confirmSalesOrder, createQuote, deliverSalesOrder, invoiceSalesOrder } from "@/modules/sales/service";
import { recordPayment } from "@/modules/billing/service";
import { notify } from "@/modules/notifications/service";
import { customerAvailable } from "@/modules/products/branches";

export type OrderStatus = "placed" | "confirmed" | "shipped" | "delivered" | "cancelled";

// -------------------------------------------------------------- settings --

export const storeSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/, "slug"),
  tagline: z.string().trim().max(200).default(""),
  warehouseId: z.uuid(),
  deliveryFee: z.number().int().nonnegative().default(0),
  freeDeliveryOver: z.number().int().positive().nullable().default(null),
  codEnabled: z.boolean().default(true),
  transferEnabled: z.boolean().default(false),
  transferInstructions: z.string().trim().max(500).default(""),
  isPublished: z.boolean().default(false),
});

export interface StoreSettings {
  id: string; name: string; slug: string; tagline: string; warehouseId: string; warehouseName: string; deliveryFee: number;
  freeDeliveryOver: number | null; codEnabled: boolean; transferEnabled: boolean; transferInstructions: string; isPublished: boolean;
}

async function readStore(tx: Tx): Promise<StoreSettings | null> {
  const r = await tx.query<{ id: string; name: string; slug: string; tagline: string; warehouse_id: string; warehouse: string; delivery_fee: string; free_delivery_over: string | null; cod_enabled: boolean; transfer_enabled: boolean; transfer_instructions: string; is_published: boolean }>(
    `SELECT s.id, s.name, s.slug, s.tagline, s.warehouse_id, w.name AS warehouse, s.delivery_fee, s.free_delivery_over,
            s.cod_enabled, s.transfer_enabled, s.transfer_instructions, s.is_published
       FROM stores s JOIN warehouses w ON w.id = s.warehouse_id`,
  );
  const s = r.rows[0];
  if (!s) return null;
  return {
    id: s.id, name: s.name, slug: s.slug, tagline: s.tagline, warehouseId: s.warehouse_id, warehouseName: s.warehouse,
    deliveryFee: toMinor(s.delivery_fee), freeDeliveryOver: s.free_delivery_over === null ? null : toMinor(s.free_delivery_over),
    codEnabled: s.cod_enabled, transferEnabled: s.transfer_enabled, transferInstructions: s.transfer_instructions, isPublished: s.is_published,
  };
}

export async function getStore(tx: Tx, ctx: Ctx): Promise<StoreSettings | null> {
  requireInAnyBranch(ctx.access, "store.view");
  return readStore(tx);
}

/** Creates the store the first time, updates it after. The address (slug) is unique across LAFTA. */
export async function saveStore(tx: Tx, ctx: Ctx, input: z.input<typeof storeSchema>): Promise<string> {
  const d = storeSchema.parse(input);
  const shipsFrom = await warehouseBranch(tx, d.warehouseId);
  requirePermission(ctx.access, "store.manage", shipsFrom);
  if (!d.codEnabled && !d.transferEnabled) throw invalid("turn on at least one way to pay");
  // Customers only see a store whose shipping branch is active for the store (D-ORG-008).
  if (d.isPublished && !(await customerAvailable(tx, "store", shipsFrom))) {
    throw new AppError(409, "branch_not_active", "activate the shipping branch for the online store first");
  }
  if (d.transferEnabled && !d.transferInstructions) throw invalid("write how to transfer the money");
  const taken = await tx.query<{ org_id: string }>("SELECT org_id FROM store_directory WHERE slug = $1", [d.slug]);
  if (taken.rows[0] && taken.rows[0].org_id !== ctx.orgId) throw new AppError(409, "slug_taken", "this store address is taken");

  const existing = await readStore(tx);
  let id: string;
  if (existing) {
    // The store belongs to the branch it ships from: someone from another branch cannot take it over.
    requirePermission(ctx.access, "store.manage", await warehouseBranch(tx, existing.warehouseId));
    if (existing.warehouseId !== d.warehouseId) {
      // Open orders hold stock in the current warehouse; moving the store would strand those reservations.
      const open = await tx.query("SELECT 1 FROM store_orders WHERE status IN ('placed', 'confirmed') LIMIT 1");
      if (open.rowCount) throw new AppError(409, "open_orders", "finish or cancel the open orders before changing the shipping warehouse");
    }
    id = existing.id;
    await tx.query(
      `UPDATE stores SET name = $2, slug = $3, tagline = $4, warehouse_id = $5, delivery_fee = $6, free_delivery_over = $7,
              cod_enabled = $8, transfer_enabled = $9, transfer_instructions = $10, is_published = $11 WHERE id = $1`,
      [id, d.name, d.slug, d.tagline, d.warehouseId, d.deliveryFee, d.freeDeliveryOver, d.codEnabled, d.transferEnabled, d.transferInstructions, d.isPublished],
    );
    await tx.query("UPDATE store_directory SET slug = $1, is_published = $2 WHERE org_id = $3", [d.slug, d.isPublished, ctx.orgId]);
  } else {
    const fee = await tx.query<{ id: string }>(
      "INSERT INTO items (org_id, name, unit, kind, sale_price, tax_bp) VALUES ($1, 'رسوم التوصيل', 'طلب', 'service', 0, 0) RETURNING id",
      [ctx.orgId],
    );
    const r = await tx.query<{ id: string }>(
      `INSERT INTO stores (org_id, name, slug, tagline, warehouse_id, delivery_item_id, delivery_fee, free_delivery_over, cod_enabled, transfer_enabled, transfer_instructions, is_published)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [ctx.orgId, d.name, d.slug, d.tagline, d.warehouseId, fee.rows[0]!.id, d.deliveryFee, d.freeDeliveryOver, d.codEnabled, d.transferEnabled, d.transferInstructions, d.isPublished],
    );
    id = r.rows[0]!.id;
    await tx.query("INSERT INTO store_directory (slug, org_id, is_published) VALUES ($1, $2, $3)", [d.slug, ctx.orgId, d.isPublished]);
  }
  await audit(tx, ctx, existing ? "store.update" : "store.create", "store", id, { slug: d.slug, published: d.isPublished });
  return id;
}

// -------------------------------------------------------------- products --

export const productSchema = z.object({
  itemId: z.uuid(),
  description: z.string().trim().max(2000).default(""),
  imageUrl: z.string().trim().max(500).optional().transform((v) => v || null)
    .refine((v) => v === null || /^https:\/\/\S+$/.test(v), "the picture link must start with https://"),
  position: z.number().int().min(0).max(10000).default(0),
  isPublished: z.boolean().default(true),
});

export async function saveProduct(tx: Tx, ctx: Ctx, input: z.input<typeof productSchema>): Promise<void> {
  requireInAnyBranch(ctx.access, "store.manage");
  // What the store shows and sells belongs to the branch it ships from, like the store itself and its
  // orders: someone with store.manage in another branch only may not publish or withdraw products.
  const current = await readStore(tx);
  if (current) requirePermission(ctx.access, "store.manage", await warehouseBranch(tx, current.warehouseId));
  const d = productSchema.parse(input);
  const it = await tx.query<{ kind: string; sale_price: string; is_active: boolean }>("SELECT kind, sale_price, is_active FROM items WHERE id = $1", [d.itemId]);
  if (!it.rows[0]) throw notFound("item");
  const store = await readStore(tx);
  if (store) {
    const fee = await tx.query("SELECT 1 FROM stores WHERE delivery_item_id = $1", [d.itemId]);
    if (fee.rowCount) throw invalid("the delivery fee cannot be sold as a product");
  }
  if (d.isPublished && toMinor(it.rows[0].sale_price) <= 0) throw invalid("set a sale price for this item first");
  await tx.query(
    `INSERT INTO store_products (org_id, item_id, description, image_url, position, is_published) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (org_id, item_id) DO UPDATE SET description = EXCLUDED.description, image_url = EXCLUDED.image_url,
            position = EXCLUDED.position, is_published = EXCLUDED.is_published`,
    [ctx.orgId, d.itemId, d.description, d.imageUrl, d.position, d.isPublished],
  );
}

export interface CatalogProduct {
  itemId: string; name: string; description: string; imageUrl: string | null; unit: string;
  price: number; taxBp: number; priceWithTax: number; available: number | null; isStock: boolean;
}

/** Published products with the quantity that can still be ordered (null for services). */
async function catalog(tx: Tx, warehouseId: string, opts: { all?: boolean } = {}): Promise<(CatalogProduct & { isPublished: boolean })[]> {
  const r = await tx.query<{ item_id: string; name: string; description: string | null; image_url: string | null; unit: string; sale_price: string; tax_bp: number; kind: string; qty: number | null; reserved: number | null; is_published: boolean | null }>(
    `SELECT i.id AS item_id, i.name, p.description, p.image_url, i.unit, i.sale_price, i.tax_bp, i.kind, l.qty, l.reserved, p.is_published
       FROM items i
       LEFT JOIN store_products p ON p.item_id = i.id
       LEFT JOIN stock_levels l ON l.item_id = i.id AND l.warehouse_id = $1
      WHERE i.is_active AND i.id NOT IN (SELECT delivery_item_id FROM stores)
        AND ($2 OR (p.is_published AND i.sale_price > 0))
      ORDER BY p.position NULLS LAST, i.name`,
    [warehouseId, opts.all ?? false],
  );
  return r.rows.map((x) => {
    const price = toMinor(x.sale_price);
    const isStock = x.kind === "stock";
    return {
      itemId: x.item_id, name: x.name, description: x.description ?? "", imageUrl: x.image_url, unit: x.unit, price, taxBp: x.tax_bp,
      priceWithTax: price + taxOf(price, x.tax_bp), isStock,
      available: isStock ? Math.max(0, qtySub(x.qty ?? 0, x.reserved ?? 0)) : null, isPublished: x.is_published ?? false,
    };
  });
}

/** Every active item, with whether it is on the store, for the staff products screen. */
export async function listStoreProducts(tx: Tx, ctx: Ctx) {
  requireInAnyBranch(ctx.access, "store.view");
  const store = await readStore(tx);
  if (!store) return [];
  return catalog(tx, store.warehouseId, { all: true });
}

// ---------------------------------------------------------- visitor side --

export interface PublicStore {
  orgId: string; name: string; slug: string; tagline: string; deliveryFee: number; freeDeliveryOver: number | null;
  codEnabled: boolean; transferEnabled: boolean; transferInstructions: string; currency: string;
}

/** Finds a published store by its address and enters its organization. Null when there is none. */
export async function openPublicStore(tx: Tx, enterOrg: (orgId: string) => Promise<void>, slug: string): Promise<PublicStore | null> {
  const dir = await tx.query<{ org_id: string }>("SELECT org_id FROM store_directory WHERE slug = $1 AND is_published", [slug.toLowerCase()]);
  if (!dir.rows[0]) return null;
  await enterOrg(dir.rows[0].org_id);
  if (!(await productEnabled(tx, "store"))) return null;
  const s = await readStore(tx);
  if (!s || !s.isPublished) return null;
  const o = await tx.query<{ currency: string }>("SELECT currency FROM organizations WHERE id = app_current_org()");
  return {
    orgId: dir.rows[0].org_id, name: s.name, slug: s.slug, tagline: s.tagline, deliveryFee: s.deliveryFee, freeDeliveryOver: s.freeDeliveryOver,
    codEnabled: s.codEnabled, transferEnabled: s.transferEnabled, transferInstructions: s.transferInstructions, currency: o.rows[0]?.currency ?? "EGP",
  };
}

export async function publicCatalog(tx: Tx): Promise<CatalogProduct[]> {
  const s = await readStore(tx);
  if (!s) return [];
  return (await catalog(tx, s.warehouseId)).map(({ isPublished: _p, ...p }) => p);
}

export interface CartLine { itemId: string; qty: number }

export interface PricedCart {
  lines: { itemId: string; name: string; qty: number; unitPrice: number; taxBp: number; subtotal: number; tax: number; available: number | null }[];
  subtotal: number; tax: number; deliveryFee: number; total: number;
}

/** Prices a cart from the catalog. Unknown or unpublished items are dropped. */
export async function priceCart(tx: Tx, cart: CartLine[]): Promise<PricedCart> {
  const s = await readStore(tx);
  if (!s) throw notFound("store");
  const products = new Map((await catalog(tx, s.warehouseId)).map((p) => [p.itemId, p]));
  const lines: PricedCart["lines"] = [];
  for (const c of cart) {
    const p = products.get(c.itemId);
    if (!p || !Number.isInteger(c.qty) || c.qty <= 0) continue;
    const subtotal = p.price * c.qty;
    lines.push({ itemId: p.itemId, name: p.name, qty: c.qty, unitPrice: p.price, taxBp: p.taxBp, subtotal, tax: taxOf(subtotal, p.taxBp), available: p.available });
  }
  const subtotal = lines.reduce((a, l) => a + l.subtotal, 0);
  const tax = lines.reduce((a, l) => a + l.tax, 0);
  const deliveryFee = lines.length === 0 || (s.freeDeliveryOver !== null && subtotal + tax >= s.freeDeliveryOver) ? 0 : s.deliveryFee;
  return { lines, subtotal, tax, deliveryFee, total: subtotal + tax + deliveryFee };
}

export const checkoutSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().transform((v) => v.replace(/[\s-]/g, "")).pipe(z.string().regex(/^\+?\d{8,15}$/, "phone")),
  address: z.string().trim().min(5).max(500),
  city: z.string().trim().max(80).default(""),
  notes: z.string().trim().max(500).default(""),
  paymentMethod: z.enum(["cod", "transfer"]),
  lines: z.array(z.object({ itemId: z.uuid(), qty: z.number().int().min(1).max(99) })).min(1).max(30),
  idempotencyKey: z.string().min(8).max(100).optional(),
});

/**
 * Limits on orders nobody in the company has confirmed yet. A visitor needs no
 * account, so without them one script with made-up phone numbers could
 * reserve a store's whole stock. They are checked here, inside the order's
 * transaction and under one lock per store, so requests at the same moment
 * cannot pass together. The numbers are security defaults, not product
 * decisions (when stock is reserved and for how long is open: Q-STORE-02).
 */
export const UNCONFIRMED = {
  /** Orders waiting for confirmation with the same phone number. */
  perPhone: 5,
  /** Orders waiting for confirmation in one store. Staff confirm or cancel them to make room. */
  perStore: 40,
  /** Share of an item's stock on hand that unconfirmed orders may hold together (rounded up, at least one unit). */
  stockShare: 0.5,
} as const;

/** A visitor places an order. Runs inside openPublicStore's organization. */
export async function placeOrder(tx: Tx, input: z.input<typeof checkoutSchema>): Promise<{ number: string; token: string; total: number }> {
  const d = checkoutSchema.parse(input);
  const s = await readStore(tx);
  if (!s || !s.isPublished) throw notFound("store");
  if (d.paymentMethod === "cod" && !s.codEnabled) throw invalid("this store does not take cash on delivery");
  if (d.paymentMethod === "transfer" && !s.transferEnabled) throw invalid("this store does not take transfers");
  // Only new orders stop when the shipping branch is hidden or lost an essential check (D-ORG-010).
  if (!(await customerAvailable(tx, "store", await warehouseBranch(tx, s.warehouseId)))) {
    throw new AppError(409, "store_unavailable", "this store is not taking orders right now");
  }
  const orgId = (await tx.query<{ id: string }>("SELECT app_current_org() AS id")).rows[0]!.id;

  if (d.idempotencyKey) {
    const prior = await tx.query<{ number: string; public_token: string; total: string }>(
      "SELECT number, public_token, total FROM store_orders WHERE idempotency_key = $1", [d.idempotencyKey],
    );
    if (prior.rows[0]) return { number: prior.rows[0].number, token: prior.rows[0].public_token, total: toMinor(prior.rows[0].total) };
  }

  // One order at a time per store from here on, so the limits below see every earlier order.
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1 || ':store_order', 0))", [s.id]);
  if (d.idempotencyKey) {
    const again = await tx.query<{ number: string; public_token: string; total: string }>(
      "SELECT number, public_token, total FROM store_orders WHERE idempotency_key = $1", [d.idempotencyKey],
    );
    if (again.rows[0]) return { number: again.rows[0].number, token: again.rows[0].public_token, total: toMinor(again.rows[0].total) };
  }
  const waiting = await tx.query<{ store: number; phone: number }>(
    "SELECT count(*)::int AS store, count(*) FILTER (WHERE phone = $2)::int AS phone FROM store_orders WHERE store_id = $1 AND status = 'placed'",
    [s.id, d.phone],
  );
  if (waiting.rows[0]!.phone >= UNCONFIRMED.perPhone) {
    throw new AppError(429, "too_many_pending", "this phone number already has orders waiting for confirmation");
  }
  if (waiting.rows[0]!.store >= UNCONFIRMED.perStore) {
    throw new AppError(429, "store_busy", "this store has many orders waiting for confirmation; try again later");
  }

  // Merge repeated items, then price from the catalog.
  const merged = new Map<string, number>();
  for (const l of d.lines) merged.set(l.itemId, Math.min(99, (merged.get(l.itemId) ?? 0) + l.qty));
  const cart = await priceCart(tx, [...merged].map(([itemId, qty]) => ({ itemId, qty })));
  if (cart.lines.length !== merged.size) throw new AppError(409, "unavailable", "some items are no longer sold");

  await lockStockLevels(tx, orgId, cart.lines.filter((l) => l.available !== null).map((l) => ({ itemId: l.itemId, warehouseId: s.warehouseId })));
  for (const l of cart.lines) {
    if (l.available === null) continue;
    try {
      await reserveForOrg(tx, orgId, l.itemId, s.warehouseId, l.qty);
    } catch (e) {
      if (e instanceof AppError && e.code === "insufficient_stock") {
        throw new AppError(409, "insufficient_stock", `only ${l.available} left of ${l.name}`);
      }
      throw e;
    }
    // Unconfirmed orders together hold at most a share of what is on hand; the rest stays free for the
    // cashier, for confirmed orders and for the next real customer.
    const held = await tx.query<{ held: string; on_hand: string }>(
      `SELECT COALESCE((SELECT sum(ol.qty) FROM store_order_lines ol JOIN store_orders o ON o.id = ol.order_id
                         WHERE ol.item_id = $1 AND o.store_id = $2 AND o.status = 'placed'), 0) AS held,
              COALESCE((SELECT qty FROM stock_levels WHERE item_id = $1 AND warehouse_id = $3), 0) AS on_hand`,
      [l.itemId, s.id, s.warehouseId],
    );
    const ceiling = Math.max(1, Math.ceil(Number(held.rows[0]!.on_hand) * UNCONFIRMED.stockShare));
    if (Number(held.rows[0]!.held) + l.qty > ceiling) {
      throw new AppError(409, "held_for_review", `${l.name}: this quantity cannot be held before the store confirms earlier orders; order less or contact the store`);
    }
  }

  const existing = await tx.query<{ id: string }>("SELECT id FROM customers WHERE phone = $1 ORDER BY created_at LIMIT 1", [d.phone]);
  const customerId = existing.rows[0]?.id
    ?? (await tx.query<{ id: string }>("INSERT INTO customers (org_id, name, phone, source) VALUES ($1, $2, $3, 'online_store') RETURNING id", [orgId, d.name, d.phone])).rows[0]!.id;

  const number = await nextNumber(tx, orgId, "WEB", await orgToday(tx));
  const token = randomBytes(24).toString("hex");
  const o = await tx.query<{ id: string }>(
    `INSERT INTO store_orders (org_id, store_id, number, public_token, customer_id, customer_name, phone, address, city, notes, payment_method,
                               subtotal, tax, delivery_fee, total, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
    [orgId, s.id, number, token, customerId, d.name, d.phone, d.address, d.city, d.notes, d.paymentMethod,
      cart.subtotal, cart.tax, cart.deliveryFee, cart.total, d.idempotencyKey ?? null],
  );
  for (const l of cart.lines) {
    await tx.query(
      `INSERT INTO store_order_lines (org_id, order_id, item_id, name, qty, unit_price, tax_bp, subtotal, tax)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [orgId, o.rows[0]!.id, l.itemId, l.name, l.qty, l.unitPrice, l.taxBp, l.subtotal, l.tax],
    );
  }
  await notify(tx, {
    kind: "store_order", permission: "store.manage", branchId: await warehouseBranch(tx, s.warehouseId),
    title: `طلب أونلاين جديد ${number}`, body: `${d.name} · ${d.city}`, href: "/app/store",
  });
  return { number, token, total: cart.total };
}

export interface OrderView {
  id: string; number: string; status: OrderStatus; customerName: string; phone: string; address: string; city: string; notes: string;
  paymentMethod: "cod" | "transfer"; subtotal: number; tax: number; deliveryFee: number; total: number; paid: boolean;
  cancelReason: string | null; createdAt: string; salesOrderNumber: string | null; invoiceNumber: string | null;
  lines: { name: string; qty: number; unitPrice: number; subtotal: number; tax: number }[];
}

async function readOrders(tx: Tx, where: { id?: string; token?: string; status?: OrderStatus } = {}): Promise<OrderView[]> {
  const r = await tx.query<{ id: string; number: string; status: OrderStatus; customer_name: string; phone: string; address: string; city: string; notes: string; payment_method: "cod" | "transfer"; subtotal: string; tax: string; delivery_fee: string; total: string; cancel_reason: string | null; created_at: Date; so_number: string | null; inv_number: string | null; inv_status: string | null }>(
    `SELECT o.id, o.number, o.status, o.customer_name, o.phone, o.address, o.city, o.notes, o.payment_method, o.subtotal, o.tax, o.delivery_fee, o.total,
            o.cancel_reason, o.created_at, so.number AS so_number, inv.number AS inv_number, inv.status AS inv_status
       FROM store_orders o LEFT JOIN sales_orders so ON so.id = o.sales_order_id LEFT JOIN invoices inv ON inv.id = o.invoice_id
      WHERE ($1::uuid IS NULL OR o.id = $1) AND ($2::text IS NULL OR o.public_token = $2) AND ($3::text IS NULL OR o.status = $3)
      ORDER BY o.status IN ('delivered', 'cancelled'), o.created_at DESC LIMIT 200`,
    [where.id ?? null, where.token ?? null, where.status ?? null],
  );
  const l = await tx.query<{ order_id: string; name: string; qty: number; unit_price: string; subtotal: string; tax: string }>(
    "SELECT order_id, name, qty, unit_price, subtotal, tax FROM store_order_lines WHERE order_id = ANY($1) ORDER BY name",
    [r.rows.map((o) => o.id)],
  );
  return r.rows.map((o) => ({
    id: o.id, number: o.number, status: o.status, customerName: o.customer_name, phone: o.phone, address: o.address, city: o.city, notes: o.notes,
    paymentMethod: o.payment_method, subtotal: toMinor(o.subtotal), tax: toMinor(o.tax), deliveryFee: toMinor(o.delivery_fee), total: toMinor(o.total),
    paid: o.inv_status === "paid", cancelReason: o.cancel_reason, createdAt: o.created_at.toISOString(), salesOrderNumber: o.so_number, invoiceNumber: o.inv_number,
    lines: l.rows.filter((x) => x.order_id === o.id).map((x) => ({ name: x.name, qty: x.qty, unitPrice: toMinor(x.unit_price), subtotal: toMinor(x.subtotal), tax: toMinor(x.tax) })),
  }));
}

/** What the visitor sees with the link they got after ordering. */
export async function orderByToken(tx: Tx, token: string): Promise<OrderView | null> {
  if (!/^[0-9a-f]{48}$/.test(token)) return null;
  return (await readOrders(tx, { token }))[0] ?? null;
}

// ------------------------------------------------------------ staff side --

/**
 * Orders belong to the branch the store ships from. True when the member may
 * read them there (D-REPORT-SCOPE-001: store.view in another branch is not enough).
 */
export async function canSeeStoreOrders(tx: Tx, ctx: Ctx): Promise<boolean> {
  const s = await readStore(tx);
  if (!s) return ctx.access.grants.has("store.view");
  const branch = await tx.query<{ branch_id: string }>("SELECT branch_id FROM warehouses WHERE id = $1", [s.warehouseId]);
  return !!branch.rows[0] && can(ctx.access, "store.view", branch.rows[0].branch_id);
}

export async function listOrders(tx: Tx, ctx: Ctx, status?: OrderStatus): Promise<OrderView[]> {
  requireInAnyBranch(ctx.access, "store.view");
  if (!(await canSeeStoreOrders(tx, ctx))) return [];
  return readOrders(tx, { status });
}

async function lockOrder(tx: Tx, ctx: Ctx, id: string) {
  const r = await tx.query<{ status: OrderStatus; sales_order_id: string | null; customer_id: string; number: string; payment_method: "cod" | "transfer"; total: string; warehouse_id: string; delivery_item_id: string; delivery_fee: string }>(
    `SELECT o.status, o.sales_order_id, o.customer_id, o.number, o.payment_method, o.total, s.warehouse_id, s.delivery_item_id, o.delivery_fee
       FROM store_orders o JOIN stores s ON s.id = o.store_id WHERE o.id = $1 FOR UPDATE OF o`,
    [id],
  );
  const o = r.rows[0];
  if (!o) throw notFound("order");
  requirePermission(ctx.access, "store.manage", await warehouseBranch(tx, o.warehouse_id));
  return o;
}

const wrongStep = (from: OrderStatus, to: string) => new AppError(409, "bad_transition", `a ${from} order cannot be ${to}`);

export async function confirmOrder(tx: Tx, ctx: Ctx, id: string): Promise<{ salesOrderNumber: string }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const o = await lockOrder(tx, ctx, id);
  if (o.status !== "placed") throw wrongStep(o.status, "confirmed");
  const lines = await tx.query<{ item_id: string; qty: number; unit_price: string; tax_bp: number }>(
    "SELECT item_id, qty, unit_price, tax_bp FROM store_order_lines WHERE order_id = $1", [id],
  );
  // The visitor's reservation moves to the sales order.
  await lockStockLevels(tx, ctx.orgId, lines.rows.map((l) => ({ itemId: l.item_id, warehouseId: o.warehouse_id })));
  for (const l of lines.rows) if (await isStockItem(tx, l.item_id)) await release(tx, l.item_id, o.warehouse_id, l.qty);
  const soLines = lines.rows.map((l) => ({ itemId: l.item_id, qty: l.qty, unitPrice: toMinor(l.unit_price), taxBp: l.tax_bp }));
  const fee = toMinor(o.delivery_fee);
  if (fee > 0) soLines.push({ itemId: o.delivery_item_id, qty: 1, unitPrice: fee, taxBp: 0 });
  const so = await createQuote(tx, ctx, { customerId: o.customer_id, warehouseId: o.warehouse_id, notes: `طلب المتجر ${o.number}`, lines: soLines });
  await confirmSalesOrder(tx, ctx, so.id);
  await tx.query("UPDATE store_orders SET status = 'confirmed', sales_order_id = $2, confirmed_at = now() WHERE id = $1", [id, so.id]);
  await audit(tx, ctx, "store_order.confirm", "store_order", id, { salesOrder: so.number });
  return { salesOrderNumber: so.number };
}

export async function shipOrder(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const o = await lockOrder(tx, ctx, id);
  if (o.status !== "confirmed") throw wrongStep(o.status, "shipped");
  await deliverSalesOrder(tx, ctx, o.sales_order_id!);
  await tx.query("UPDATE store_orders SET status = 'shipped', shipped_at = now() WHERE id = $1", [id]);
  await audit(tx, ctx, "store_order.ship", "store_order", id);
}

/** The customer received it and paid: invoice and payment. */
export async function markDelivered(tx: Tx, ctx: Ctx, id: string): Promise<{ invoiceNumber: string }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const o = await lockOrder(tx, ctx, id);
  if (o.status !== "shipped") throw wrongStep(o.status, "delivered");
  const invoice = await invoiceSalesOrder(tx, ctx, o.sales_order_id!);
  if (invoice.total > 0) {
    await recordPayment(tx, ctx, {
      invoiceId: invoice.id, amount: invoice.total, method: o.payment_method === "cod" ? "cash" : "transfer", idempotencyKey: `store-order-${id}`,
    });
  }
  await tx.query("UPDATE store_orders SET status = 'delivered', invoice_id = $2, delivered_at = now() WHERE id = $1", [id, invoice.id]);
  await audit(tx, ctx, "store_order.deliver", "store_order", id, { invoice: invoice.number });
  return { invoiceNumber: invoice.number };
}

export async function cancelOrder(tx: Tx, ctx: Ctx, id: string, reason: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const o = await lockOrder(tx, ctx, id);
  if (!reason.trim()) throw new AppError(400, "reason_required", "say why the order is cancelled");
  if (o.status === "placed") {
    const lines = await tx.query<{ item_id: string; qty: number }>("SELECT item_id, qty FROM store_order_lines WHERE order_id = $1", [id]);
    await lockStockLevels(tx, ctx.orgId, lines.rows.map((l) => ({ itemId: l.item_id, warehouseId: o.warehouse_id })));
    for (const l of lines.rows) if (await isStockItem(tx, l.item_id)) await release(tx, l.item_id, o.warehouse_id, l.qty);
  } else if (o.status === "confirmed") {
    await cancelSalesOrder(tx, ctx, o.sales_order_id!);
  } else {
    throw wrongStep(o.status, "cancelled");
  }
  await tx.query("UPDATE store_orders SET status = 'cancelled', cancel_reason = $2 WHERE id = $1", [id, reason.trim()]);
  await audit(tx, ctx, "store_order.cancel", "store_order", id, { reason: reason.trim() });
}

export interface StoreSummary { hasStore: boolean; published: boolean; waiting: number; toShip: number; monthSales: number; monthOrders: number }

export async function storeSummary(tx: Tx, ctx: Ctx): Promise<StoreSummary> {
  requireInAnyBranch(ctx.access, "store.view");
  const s = await readStore(tx);
  if (!(await canSeeStoreOrders(tx, ctx))) return { hasStore: !!s, published: !!s?.isPublished, waiting: 0, toShip: 0, monthSales: 0, monthOrders: 0 };
  const r = await tx.query<{ waiting: number; to_ship: number; month_sales: string; month_orders: number }>(
    `SELECT count(*) FILTER (WHERE status = 'placed')::int AS waiting,
            count(*) FILTER (WHERE status = 'confirmed')::int AS to_ship,
            coalesce(sum(total) FILTER (WHERE status = 'delivered' AND delivered_at >= date_trunc('month', now())), 0) AS month_sales,
            count(*) FILTER (WHERE status <> 'cancelled' AND created_at >= date_trunc('month', now()))::int AS month_orders
       FROM store_orders`,
  );
  const x = r.rows[0]!;
  return { hasStore: !!s, published: !!s?.isPublished, waiting: x.waiting, toShip: x.to_ship, monthSales: toMinor(x.month_sales), monthOrders: x.month_orders };
}
