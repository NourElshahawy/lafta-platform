// The cashier. A register belongs to a branch and sells from one warehouse.
// A cashier opens a session with the cash in the drawer, sells (each sale
// takes stock out at average cost and posts one entry: cash or card / sales
// revenue / VAT, and cost of sales / inventory), then closes the session by
// counting the drawer; any difference posts to "cash over and short".
// A register can have only one open session (enforced by a unique index).
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchesFor, can, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, forbidden, invalid, notFound } from "@/server/kernel/errors";
import { localDate } from "@/server/kernel/time";
import { taxOf, toMinor } from "@/server/kernel/money";
import { nextNumber, orgToday } from "@/server/kernel/numbers";
import { assertSameRequest, lockKey, requestHash } from "@/server/kernel/idempotency";
import { docParties, type DocSnapshot, type DocumentView } from "@/server/kernel/document";
import { ACCOUNT, postSystemEntry, type LineInput } from "@/modules/ledger/service";
import { checkItemQty, isStockItem, stockOut, warehouseBranch } from "@/modules/inventory/service";
import { lineAmount } from "@/server/kernel/quantity";
import { createBranch } from "@/modules/orgs/service";
import { saleTaxRate } from "@/modules/tax/status";

export const registerSchema = z.object({ name: z.string().trim().min(1).max(80), warehouseId: z.uuid() });

export async function createRegister(tx: Tx, ctx: Ctx, input: z.input<typeof registerSchema>): Promise<string> {
  const d = registerSchema.parse(input);
  const branchId = await warehouseBranch(tx, d.warehouseId);
  requirePermission(ctx.access, "pos.manage", branchId);
  const r = await tx.query<{ id: string }>(
    "INSERT INTO pos_registers (org_id, branch_id, warehouse_id, name) VALUES ($1, $2, $3, $4) RETURNING id",
    [ctx.orgId, branchId, d.warehouseId, d.name],
  );
  await audit(tx, ctx, "pos.register.create", "pos_register", r.rows[0]!.id, { name: d.name });
  return r.rows[0]!.id;
}

export const posSetupSchema = z.object({
  /** The register's name (the till or device people sell from; not a person). */
  registerName: z.string().trim().min(1).max(120),
  /** An existing stock place to sell from. Left out when the company has none yet. */
  warehouseId: z.uuid().nullable().default(null),
  /** Only for a company with no stock place at all: the name of the place it sells from. */
  placeName: z.string().trim().max(120).nullable().default(null),
});

/**
 * Makes a point of sale ready in one step (D-POS-OWNER-001): the register, and, only when
 * the company has no stock place at all, the one place it sells from.
 *
 * A register is a till, not a person: whoever holds pos.sell in its branch sells at it with
 * their own account, the owner included. Nothing else is created: no member, no stock, no
 * price, no opening cash and no accounting entry.
 *
 * A company that started without branches has no warehouse, and a sale must leave a real
 * stock place. Its first place is recorded the way the app already records one: as the
 * company's first branch, which gets the first warehouse (createBranch). That needs
 * branches.manage and counts against the plan like any branch.
 */
export async function setupPointOfSale(tx: Tx, ctx: Ctx, input: z.input<typeof posSetupSchema>): Promise<{ registerId: string; createdPlace: boolean }> {
  const d = posSetupSchema.parse(input);
  let warehouseId = d.warehouseId;
  let createdPlace = false;
  if (!warehouseId) {
    const any = await tx.query<{ id: string }>("SELECT id FROM warehouses ORDER BY created_at LIMIT 2");
    if (any.rows.length === 1) {
      warehouseId = any.rows[0]!.id; // one stock place: there is nothing to choose
    } else if (any.rows.length === 0) {
      if (!d.placeName) throw invalid("the place you sell from needs a name");
      await createBranch(tx, ctx, { name: d.placeName });
      warehouseId = (await tx.query<{ id: string }>("SELECT id FROM warehouses ORDER BY created_at LIMIT 1")).rows[0]!.id;
      createdPlace = true;
    } else {
      throw invalid("choose the stock place this register sells from");
    }
  }
  const registerId = await createRegister(tx, ctx, { name: d.registerName, warehouseId });
  return { registerId, createdPlace };
}

/** What stands between this person and a first sale, read with their own access (for the cashier page). */
export async function posReadiness(tx: Tx, ctx: Ctx): Promise<{ warehouses: number; items: number; stockedItems: number }> {
  const scope = branchesFor(ctx.access, "pos.sell");
  if (scope !== "*" && scope.length === 0) requirePermission(ctx.access, "pos.sell");
  const r = await tx.query<{ warehouses: number; items: number; stocked: number }>(
    `SELECT (SELECT count(*)::int FROM warehouses) AS warehouses,
            (SELECT count(*)::int FROM items WHERE is_active) AS items,
            (SELECT count(DISTINCT s.item_id)::int FROM stock_levels s JOIN items i ON i.id = s.item_id AND i.is_active WHERE s.qty > 0) AS stocked`,
  );
  return { warehouses: r.rows[0]!.warehouses, items: r.rows[0]!.items, stockedItems: r.rows[0]!.stocked };
}

export interface RegisterView {
  id: string;
  name: string;
  branchId: string;
  warehouseId: string;
  warehouseName: string;
  openSession: { id: string; openedAt: string; openingCash: number; sales: number; cashSales: number; cardSales: number; cashRefunds: number; count: number } | null;
}

export async function listRegisters(tx: Tx, ctx: Ctx): Promise<RegisterView[]> {
  const scope = branchesFor(ctx.access, "pos.sell");
  if (scope !== "*" && scope.length === 0) requirePermission(ctx.access, "pos.sell");
  const r = await tx.query<{ id: string; name: string; branch_id: string; warehouse_id: string; warehouse: string; session_id: string | null; opened_at: Date | null; opening_cash: string | null; cash: string; card: string; refunds: string; n: number }>(
    `SELECT g.id, g.name, g.branch_id, g.warehouse_id, w.name AS warehouse,
            s.id AS session_id, s.opened_at, s.opening_cash,
            COALESCE((SELECT sum(total) FROM pos_sales p WHERE p.session_id = s.id AND p.method = 'cash'), 0) AS cash,
            COALESCE((SELECT sum(total) FROM pos_sales p WHERE p.session_id = s.id AND p.method = 'card'), 0) AS card,
            COALESCE((SELECT sum(amount) FROM refunds f WHERE f.pos_session_id = s.id AND f.method = 'cash'), 0) AS refunds,
            (SELECT count(*)::int FROM pos_sales p WHERE p.session_id = s.id) AS n
       FROM pos_registers g JOIN warehouses w ON w.id = g.warehouse_id
       LEFT JOIN pos_sessions s ON s.register_id = g.id AND s.status = 'open'
      WHERE g.is_active AND ($1::uuid[] IS NULL OR g.branch_id = ANY($1))
      ORDER BY g.name`,
    [scope === "*" ? null : scope],
  );
  return r.rows.map((g) => ({
    id: g.id, name: g.name, branchId: g.branch_id, warehouseId: g.warehouse_id, warehouseName: g.warehouse,
    openSession: g.session_id
      ? {
          id: g.session_id, openedAt: g.opened_at!.toISOString(), openingCash: toMinor(g.opening_cash),
          cashSales: toMinor(g.cash), cardSales: toMinor(g.card), cashRefunds: toMinor(g.refunds), sales: toMinor(g.cash) + toMinor(g.card), count: g.n,
        }
      : null,
  }));
}

/**
 * How many of each item can be sold now from these warehouses ("warehouseId:itemId" → available),
 * for the sale form. Quantities only, never costs or values, and only for the warehouses of
 * registers the person may sell at.
 */
export async function registerStock(tx: Tx, ctx: Ctx, warehouseIds: string[]): Promise<Record<string, number>> {
  if (warehouseIds.length === 0) return {};
  const scope = branchesFor(ctx.access, "pos.sell");
  if (scope !== "*" && scope.length === 0) requirePermission(ctx.access, "pos.sell");
  const r = await tx.query<{ warehouse_id: string; item_id: string; available: number }>(
    `SELECT i.id AS item_id, w.id AS warehouse_id, COALESCE(l.qty - l.reserved, 0)::float8 AS available
       FROM items i CROSS JOIN warehouses w
       LEFT JOIN stock_levels l ON l.item_id = i.id AND l.warehouse_id = w.id
      WHERE i.is_active AND i.kind = 'stock' AND w.id = ANY($1) AND ($2::uuid[] IS NULL OR w.branch_id = ANY($2))`,
    [warehouseIds, scope === "*" ? null : scope],
  );
  return Object.fromEntries(r.rows.map((x) => [`${x.warehouse_id}:${x.item_id}`, Number(x.available)]));
}

/** What a cashier can sell: active items with their price (no costs or stock values). */
export async function sellableItems(tx: Tx, ctx: Ctx): Promise<{ id: string; name: string; salePrice: number }[]> {
  const scope = branchesFor(ctx.access, "pos.sell");
  if (scope !== "*" && scope.length === 0) requirePermission(ctx.access, "pos.sell");
  const r = await tx.query<{ id: string; name: string; sale_price: string }>("SELECT id, name, sale_price FROM items WHERE is_active ORDER BY name");
  return r.rows.map((i) => ({ id: i.id, name: i.name, salePrice: toMinor(i.sale_price) }));
}

async function registerOf(tx: Tx, registerId: string) {
  const r = await tx.query<{ branch_id: string; warehouse_id: string; name: string }>(
    "SELECT branch_id, warehouse_id, name FROM pos_registers WHERE id = $1 AND is_active FOR UPDATE",
    [registerId],
  );
  if (!r.rows[0]) throw notFound("register");
  return r.rows[0];
}

export async function openSession(tx: Tx, ctx: Ctx, registerId: string, openingCash: number): Promise<string> {
  if (!Number.isSafeInteger(openingCash) || openingCash < 0) throw invalid("opening cash must be zero or more");
  const reg = await registerOf(tx, registerId);
  requirePermission(ctx.access, "pos.sell", reg.branch_id);
  const open = await tx.query("SELECT 1 FROM pos_sessions WHERE register_id = $1 AND status = 'open'", [registerId]);
  if (open.rowCount) throw new AppError(409, "session_open", "this register already has an open session");
  const r = await tx.query<{ id: string }>(
    "INSERT INTO pos_sessions (org_id, register_id, opening_cash, opened_by) VALUES ($1, $2, $3, $4) RETURNING id",
    [ctx.orgId, registerId, openingCash, ctx.userId],
  );
  await audit(tx, ctx, "pos.session.open", "pos_session", r.rows[0]!.id, { registerId, openingCash });
  return r.rows[0]!.id;
}

async function lockSession(tx: Tx, sessionId: string) {
  const r = await tx.query<{ status: string; register_id: string; opening_cash: string }>(
    "SELECT status, register_id, opening_cash FROM pos_sessions WHERE id = $1 FOR UPDATE",
    [sessionId],
  );
  const s = r.rows[0];
  if (!s) throw notFound("session");
  return { ...s, register: await registerOf(tx, s.register_id) };
}

export const saleSchema = z.object({
  sessionId: z.uuid(),
  method: z.enum(["cash", "card"]),
  customerId: z.uuid().nullable().default(null),
  lines: z.array(z.object({
    itemId: z.uuid(),
    qty: z.number().positive(),
    /** Defaults to the item's sale price. */
    unitPrice: z.number().int().nonnegative().optional(),
    /** Discount on the whole line, in piasters, before tax. */
    discount: z.number().int().nonnegative().default(0),
  })).min(1),
  /** Same key again (a retried request) returns the first sale instead of selling twice. */
  idempotencyKey: z.string().min(8).max(100).optional(),
});

export interface SaleResult { id: string; number: string; subtotal: number; discount: number; tax: number; total: number; cost: number }

export async function sell(tx: Tx, ctx: Ctx, input: z.input<typeof saleSchema>): Promise<SaleResult> {
  const d = saleSchema.parse(input);
  const hash = requestHash({ sessionId: d.sessionId, method: d.method, customerId: d.customerId, lines: d.lines });
  if (d.idempotencyKey) {
    await lockKey(tx, "pos_sale", d.idempotencyKey);
    const prior = await tx.query<{ id: string; number: string; subtotal: string; discount: string; tax: string; total: string; cost: string; request_hash: string | null }>(
      "SELECT id, number, subtotal, discount, tax, total, cost, request_hash FROM pos_sales WHERE idempotency_key = $1",
      [d.idempotencyKey],
    );
    const p = prior.rows[0];
    if (p) {
      assertSameRequest(p.request_hash, hash);
      return { id: p.id, number: p.number, subtotal: toMinor(p.subtotal), discount: toMinor(p.discount), tax: toMinor(p.tax), total: toMinor(p.total), cost: toMinor(p.cost) };
    }
  }
  const s = await lockSession(tx, d.sessionId);
  requirePermission(ctx.access, "pos.sell", s.register.branch_id);
  if (s.status !== "open") throw new AppError(409, "session_closed", "this session is closed");

  const saleId = randomUUID();
  const ref = { kind: "pos" as const, refType: "pos_sale", refId: saleId };
  const rate = await saleTaxRate(tx); // the company's VAT status decides (modules/tax/status.ts)
  const lines = [];
  for (const l of d.lines) {
    const it = await tx.query<{ sale_price: string; tax_bp: number; name: string; sku: string | null; unit: string }>(
      "SELECT sale_price, tax_bp, name, sku, unit FROM items WHERE id = $1 AND is_active", [l.itemId],
    );
    if (!it.rows[0]) throw notFound("item");
    const listPrice = toMinor(it.rows[0].sale_price);
    const unitPrice = l.unitPrice ?? listPrice;
    // The price and the discount come from the item unless the person may change them,
    // whatever the screen shows: a direct API call is checked the same way.
    if (unitPrice !== listPrice) requirePermission(ctx.access, "price.override", s.register.branch_id);
    if (l.discount > 0) requirePermission(ctx.access, "discount.give", s.register.branch_id);
    await checkItemQty(tx, l.itemId, l.qty);
    const gross = lineAmount(l.qty, unitPrice);
    if (l.discount > gross) throw invalid("a discount cannot be more than the line");
    const taxBp = rate(it.rows[0].tax_bp);
    const tax = taxOf(gross - l.discount, taxBp);
    const cost = (await isStockItem(tx, l.itemId))
      ? await stockOut(tx, ctx, l.itemId, s.register.warehouse_id, l.qty, ref)
      : 0;
    lines.push({ ...l, unitPrice, listPrice, gross, tax, taxBp, cost, name: it.rows[0].name, sku: it.rows[0].sku, unit: it.rows[0].unit });
  }
  const subtotal = lines.reduce((a, l) => a + l.gross, 0);
  const discount = lines.reduce((a, l) => a + l.discount, 0);
  const tax = lines.reduce((a, l) => a + l.tax, 0);
  const cost = lines.reduce((a, l) => a + l.cost, 0);
  const total = subtotal - discount + tax;

  const today = await orgToday(tx);
  const number = await nextNumber(tx, ctx.orgId, "POS", today);
  // The receipt as printed now; later changes to names or prices do not touch it.
  const now = (await tx.query<{ t: Date }>("SELECT now() AS t")).rows[0]!.t;
  const cashier = await tx.query<{ name: string }>("SELECT name FROM users WHERE id = $1", [ctx.userId]);
  const snapshot: DocSnapshot = {
    version: 1, kind: "pos_receipt", number, issuedAt: now.toISOString(), date: today,
    ...(await docParties(tx, s.register.branch_id, d.customerId)),
    register: s.register.name, cashier: cashier.rows[0]?.name ?? "", method: d.method, source: null,
    lines: lines.map((l) => ({
      description: l.name, sku: l.sku, unit: l.unit, qty: l.qty, unitPrice: l.unitPrice, discount: l.discount,
      taxBp: l.taxBp, tax: l.tax, total: l.gross - l.discount + l.tax,
    })),
    subtotal, discount, tax, total,
  };
  await tx.query(
    `INSERT INTO pos_sales (id, org_id, session_id, number, customer_id, method, subtotal, discount, tax, total, cost, idempotency_key, created_by, request_hash, snapshot)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [saleId, ctx.orgId, d.sessionId, number, d.customerId, d.method, subtotal, discount, tax, total, cost, d.idempotencyKey ?? null, ctx.userId, d.idempotencyKey ? hash : null, JSON.stringify(snapshot)],
  );
  for (const l of lines) {
    await tx.query(
      `INSERT INTO pos_sale_lines (org_id, sale_id, item_id, qty, unit_price, discount, tax_bp, tax, cost)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [ctx.orgId, saleId, l.itemId, l.qty, l.unitPrice, l.discount, l.taxBp, l.tax, l.cost],
    );
  }
  const entry: LineInput[] = [];
  if (total > 0) entry.push({ accountCode: d.method === "cash" ? ACCOUNT.cash : ACCOUNT.bank, debit: total });
  if (subtotal - discount > 0) entry.push({ accountCode: ACCOUNT.salesRevenue, credit: subtotal - discount });
  if (tax > 0) entry.push({ accountCode: ACCOUNT.vatPayable, credit: tax });
  if (cost > 0) entry.push({ accountCode: ACCOUNT.costOfSales, debit: cost }, { accountCode: ACCOUNT.inventory, credit: cost });
  if (entry.length >= 2) {
    const entryId = await postSystemEntry(tx, ctx, {
      date: today, branchId: s.register.branch_id, memo: `كاشير ${number}`, sourceType: "pos_sale", sourceId: saleId, lines: entry,
    });
    await tx.query("UPDATE pos_sales SET journal_entry_id = $2 WHERE id = $1", [saleId, entryId]);
  }
  await audit(tx, ctx, "pos.sale", "pos_sale", saleId, { number, total, method: d.method });
  const changed = lines.filter((l) => l.unitPrice !== l.listPrice || l.discount > 0);
  if (changed.length) {
    await audit(tx, ctx, "pos.price_change", "pos_sale", saleId, {
      number,
      lines: changed.map((l) => ({ itemId: l.itemId, listPrice: l.listPrice, unitPrice: l.unitPrice, discount: l.discount })),
    });
  }
  return { id: saleId, number, subtotal, discount, tax, total, cost };
}

/**
 * Closes the session with the cash counted in the drawer. Expected cash is
 * the opening cash plus cash sales, less cash refunds paid from the drawer;
 * a difference posts against "cash over and short".
 */
export async function closeSession(
  tx: Tx, ctx: Ctx, sessionId: string, countedCash: number,
): Promise<{ expected: number; counted: number; difference: number }> {
  if (!Number.isSafeInteger(countedCash) || countedCash < 0) throw invalid("counted cash must be zero or more");
  const s = await lockSession(tx, sessionId);
  requirePermission(ctx.access, "pos.sell", s.register.branch_id);
  if (s.status !== "open") throw new AppError(409, "session_closed", "this session is already closed");
  const c = await tx.query<{ cash: string }>(
    "SELECT COALESCE(sum(total), 0) AS cash FROM pos_sales WHERE session_id = $1 AND method = 'cash'",
    [sessionId],
  );
  // Cash refunds of returns paid from this drawer during the session.
  const out = await tx.query<{ cash: string }>(
    "SELECT COALESCE(sum(amount), 0) AS cash FROM refunds WHERE pos_session_id = $1 AND method = 'cash'",
    [sessionId],
  );
  const expected = toMinor(s.opening_cash) + toMinor(c.rows[0]!.cash) - toMinor(out.rows[0]!.cash);
  const difference = countedCash - expected;
  let entryId: string | null = null;
  if (difference !== 0) {
    const amount = Math.abs(difference);
    entryId = await postSystemEntry(tx, ctx, {
      date: await orgToday(tx), branchId: s.register.branch_id,
      memo: difference < 0 ? `عجز خزينة ${s.register.name}` : `زيادة خزينة ${s.register.name}`,
      sourceType: "pos_close", sourceId: sessionId,
      lines: difference < 0
        ? [{ accountCode: ACCOUNT.cashOverShort, debit: amount }, { accountCode: ACCOUNT.cash, credit: amount }]
        : [{ accountCode: ACCOUNT.cash, debit: amount }, { accountCode: ACCOUNT.cashOverShort, credit: amount }],
    });
  }
  await tx.query(
    `UPDATE pos_sessions SET status = 'closed', expected_cash = $2, counted_cash = $3, closed_by = $4, closed_at = now(), journal_entry_id = $5
      WHERE id = $1`,
    [sessionId, expected, countedCash, ctx.userId, entryId],
  );
  await audit(tx, ctx, "pos.session.close", "pos_session", sessionId, { expected, countedCash, difference });
  return { expected, counted: countedCash, difference };
}

export interface ClosedSessionView {
  id: string; registerName: string; openedAt: string; closedAt: string; expected: number; counted: number; difference: number;
}

export async function recentClosedSessions(tx: Tx, ctx: Ctx): Promise<ClosedSessionView[]> {
  const scope = branchesFor(ctx.access, "pos.sell");
  if (scope !== "*" && scope.length === 0) requirePermission(ctx.access, "pos.sell");
  const r = await tx.query<{ id: string; name: string; opened_at: Date; closed_at: Date; expected_cash: string; counted_cash: string }>(
    `SELECT s.id, g.name, s.opened_at, s.closed_at, s.expected_cash, s.counted_cash
       FROM pos_sessions s JOIN pos_registers g ON g.id = s.register_id
      WHERE s.status = 'closed' AND ($1::uuid[] IS NULL OR g.branch_id = ANY($1))
      ORDER BY s.closed_at DESC LIMIT 20`,
    [scope === "*" ? null : scope],
  );
  return r.rows.map((s) => ({
    id: s.id, registerName: s.name, openedAt: s.opened_at.toISOString(), closedAt: s.closed_at.toISOString(),
    expected: toMinor(s.expected_cash), counted: toMinor(s.counted_cash), difference: toMinor(s.counted_cash) - toMinor(s.expected_cash),
  }));
}

// ---------------------------------------------------------------- receipts --

/** May this person open receipts of this branch: the cashier, the manager, or whoever reads its books. */
function canSeeBranchSales(ctx: Ctx, branchId: string): boolean {
  return (["pos.sell", "pos.manage", "reports.view", "journal.view"] as const).some((p) => can(ctx.access, p, branchId));
}

/**
 * A cashier receipt as it was printed. Sales made before fixed copies were
 * kept are rebuilt from the sale's own amounts with today's names, and say so.
 */
export async function getReceipt(tx: Tx, ctx: Ctx, saleId: string): Promise<DocumentView> {
  if (!z.uuid().safeParse(saleId).success) throw notFound("sale");
  const r = await tx.query<{ id: string; branch_id: string; snapshot: DocSnapshot | null }>(
    `SELECT p.id, g.branch_id, p.snapshot
       FROM pos_sales p JOIN pos_sessions s ON s.id = p.session_id JOIN pos_registers g ON g.id = s.register_id
      WHERE p.id = $1`,
    [saleId],
  );
  const sale = r.rows[0];
  if (!sale) throw notFound("sale");
  if (!canSeeBranchSales(ctx, sale.branch_id)) throw forbidden("pos.sell");
  if (sale.snapshot) return { id: sale.id, snapshot: sale.snapshot, rebuilt: false };

  const h = await tx.query<{ number: string; created_at: Date; customer_id: string | null; method: string; subtotal: string; discount: string; tax: string; total: string; register: string; cashier: string }>(
    `SELECT p.number, p.created_at, p.customer_id, p.method, p.subtotal, p.discount, p.tax, p.total, g.name AS register, u.name AS cashier
       FROM pos_sales p JOIN pos_sessions s ON s.id = p.session_id JOIN pos_registers g ON g.id = s.register_id
       JOIN users u ON u.id = p.created_by WHERE p.id = $1`,
    [saleId],
  );
  const p = h.rows[0]!;
  const ls = await tx.query<{ name: string; sku: string | null; unit: string; qty: number; unit_price: string; discount: string; tax_bp: number; tax: string }>(
    `SELECT i.name, i.sku, i.unit, l.qty, l.unit_price, l.discount, l.tax_bp, l.tax
       FROM pos_sale_lines l JOIN items i ON i.id = l.item_id WHERE l.sale_id = $1 ORDER BY l.id`,
    [saleId],
  );
  const parties = await docParties(tx, sale.branch_id, p.customer_id);
  return {
    id: sale.id,
    rebuilt: true,
    snapshot: {
      version: 1, kind: "pos_receipt", number: p.number, issuedAt: p.created_at.toISOString(),
      date: localDate(p.created_at, parties.timezone), ...parties,
      register: p.register, cashier: p.cashier, method: p.method, source: null,
      lines: ls.rows.map((l) => {
        const gross = lineAmount(l.qty, toMinor(l.unit_price));
        return {
          description: l.name, sku: l.sku, unit: l.unit, qty: l.qty, unitPrice: toMinor(l.unit_price), discount: toMinor(l.discount),
          taxBp: l.tax_bp, tax: toMinor(l.tax), total: gross - toMinor(l.discount) + toMinor(l.tax),
        };
      }),
      subtotal: toMinor(p.subtotal), discount: toMinor(p.discount), tax: toMinor(p.tax), total: toMinor(p.total),
    },
  };
}

export interface RecentSaleView { id: string; number: string; registerName: string; createdAt: string; method: string; total: number; customerName: string | null }

/** The latest cashier sales in the branches this person sells in or manages. */
export async function recentSales(tx: Tx, ctx: Ctx, limit = 20): Promise<RecentSaleView[]> {
  const scope = branchesFor(ctx.access, "pos.sell");
  if (scope !== "*" && scope.length === 0) return [];
  const r = await tx.query<{ id: string; number: string; register: string; created_at: Date; method: string; total: string; customer: string | null }>(
    `SELECT p.id, p.number, g.name AS register, p.created_at, p.method, p.total, c.name AS customer
       FROM pos_sales p JOIN pos_sessions s ON s.id = p.session_id JOIN pos_registers g ON g.id = s.register_id
       LEFT JOIN customers c ON c.id = p.customer_id
      WHERE ($1::uuid[] IS NULL OR g.branch_id = ANY($1))
      ORDER BY p.created_at DESC, p.number DESC LIMIT $2`,
    [scope === "*" ? null : scope, limit],
  );
  return r.rows.map((p) => ({
    id: p.id, number: p.number, registerName: p.register, createdAt: p.created_at.toISOString(), method: p.method,
    total: toMinor(p.total), customerName: p.customer,
  }));
}
