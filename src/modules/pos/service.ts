// The cashier. A register belongs to a branch and sells from one warehouse.
// A cashier opens a session with the cash in the drawer, sells (each sale
// takes stock out at average cost and posts one entry: cash or card / sales
// revenue / VAT, and cost of sales / inventory), then closes the session by
// counting the drawer; any difference posts to "cash over and short".
// A register can have only one open session (enforced by a unique index).
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchesFor, can, canOrApproved, requirePermission, type Access, type OneOffGrant } from "@/server/kernel/access";
import { authorize } from "@/server/kernel/authorize";
import { createdHere, lockOrder } from "@/server/kernel/lock-order";
import { audit } from "@/server/kernel/audit";
import { AppError, forbidden, invalid, notFound } from "@/server/kernel/errors";
import { localDate } from "@/server/kernel/time";
import { taxOf, toMinor } from "@/server/kernel/money";
import { nextNumber, orgToday } from "@/server/kernel/numbers";
import { assertSameRequest, lockKey, requestHash } from "@/server/kernel/idempotency";
import { docParties, type DocSnapshot, type DocumentView } from "@/server/kernel/document";
import { ACCOUNT, postSystemEntry, type LineInput } from "@/modules/ledger/service";
import { checkItemQty, isStockItem, lockStockLevels, stockOut, warehouseBranch } from "@/modules/inventory/service";
import { lineAmount } from "@/server/kernel/quantity";
import { createBranch } from "@/modules/orgs/service";
import { saleTaxRate } from "@/modules/tax/status";
import { invoiceSettlement, invoiceSettlements, openInvoiceForPosSale, recordPayment, settleInvoiceFromCredit, type InvoiceSettlement, type SaleDebt } from "@/modules/billing/service";
import { creditBalance, lockCredit, useCredit } from "@/modules/collections/credit";
import { drawerCash } from "./drawer";

export const registerSchema = z.object({ name: z.string().trim().min(1).max(80), warehouseId: z.uuid() });

export async function createRegister(tx: Tx, ctx: Ctx, input: z.input<typeof registerSchema>): Promise<string> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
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
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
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
  openSession: {
    id: string; openedAt: string; openingCash: number; sales: number; cashSales: number; cardSales: number;
    /** Cash paid out of this drawer in the shift: refunds of returns, money given back on a corrected invoice, and wrong collections reversed. */
    cashRefunds: number; count: number;
    /** Sold on credit in this shift (owed, not received), and the cash and card payments taken at this till. */
    creditSales: number; cashCollected: number; cardCollected: number;
    /** Settled from customers' purchase credit in this shift (no money came in for it). */
    fromCustomerCredit: number;
  } | null;
}

export async function listRegisters(tx: Tx, ctx: Ctx): Promise<RegisterView[]> {
  const scope = branchesFor(ctx.access, "pos.sell");
  if (scope !== "*" && scope.length === 0) requirePermission(ctx.access, "pos.sell");
  const r = await tx.query<{ id: string; name: string; branch_id: string; warehouse_id: string; warehouse: string; session_id: string | null; opened_at: Date | null; opening_cash: string | null; cash: string; card: string; from_credit: string; credit_on_credit: string; credit: string; got_cash: string; got_card: string; refunds: string; n: number }>(
    `SELECT g.id, g.name, g.branch_id, g.warehouse_id, w.name AS warehouse,
            s.id AS session_id, s.opened_at, s.opening_cash,
            COALESCE((SELECT sum(total - credit_applied) FROM pos_sales p WHERE p.session_id = s.id AND p.method = 'cash'), 0) AS cash,
            COALESCE((SELECT sum(total - credit_applied) FROM pos_sales p WHERE p.session_id = s.id AND p.method = 'card'), 0) AS card,
            COALESCE((SELECT sum(credit_applied) FROM pos_sales p WHERE p.session_id = s.id), 0) AS from_credit,
            COALESCE((SELECT sum(credit_applied) FROM pos_sales p WHERE p.session_id = s.id AND p.method = 'credit'), 0) AS credit_on_credit,
            COALESCE((SELECT sum(total) FROM pos_sales p WHERE p.session_id = s.id AND p.method = 'credit'), 0) AS credit,
            COALESCE((SELECT sum(amount) FROM payments y WHERE y.pos_session_id = s.id AND y.method = 'cash' AND y.receipt_id IS NULL), 0)
              + COALESCE((SELECT sum(amount) FROM receipts r WHERE r.pos_session_id = s.id AND r.method = 'cash'), 0) AS got_cash,
            COALESCE((SELECT sum(amount) FROM payments y WHERE y.pos_session_id = s.id AND y.method IN ('card', 'transfer') AND y.receipt_id IS NULL), 0) AS got_card,
            COALESCE((SELECT sum(amount) FROM refunds f WHERE f.pos_session_id = s.id AND f.method = 'cash'), 0)
              + COALESCE((SELECT sum(amount) FROM receipt_reversals v WHERE v.pos_session_id = s.id), 0)
              + COALESCE((SELECT sum(amount) FROM invoice_adjustment_refunds f WHERE f.pos_session_id = s.id AND f.back_as = 'cash'), 0)
              + COALESCE((SELECT sum(amount) FROM return_refund_parts f WHERE f.pos_session_id = s.id AND f.back_as = 'cash'), 0)
              + COALESCE((SELECT sum(total - settled) FROM invoice_adjustments j WHERE j.pos_session_id = s.id AND j.back_as = 'cash'), 0) AS refunds,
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
          cashSales: toMinor(g.cash), cardSales: toMinor(g.card), cashRefunds: toMinor(g.refunds), sales: toMinor(g.cash) + toMinor(g.card) + toMinor(g.credit) + toMinor(g.from_credit) - toMinor(g.credit_on_credit), count: g.n,
          fromCustomerCredit: toMinor(g.from_credit),
          creditSales: toMinor(g.credit), cashCollected: toMinor(g.got_cash), cardCollected: toMinor(g.got_card),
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
  await authorize(tx, ctx); // the authorization point, before any lock (kernel/authorize.ts)
  // Who may open it, from the till's branch read without a lock (a till never changes branch),
  // before the till is locked: someone without the right is refused at once, never kept waiting.
  const till = await tx.query<{ branch_id: string }>("SELECT branch_id FROM pos_registers WHERE id = $1 AND is_active", [registerId]);
  if (!till.rows[0]) throw notFound("register");
  requirePermission(ctx.access, "pos.sell", till.rows[0].branch_id);
  const reg = await registerOf(tx, registerId);
  requirePermission(ctx.access, "pos.sell", reg.branch_id);
  const open = await tx.query("SELECT 1 FROM pos_sessions WHERE register_id = $1 AND status = 'open'", [registerId]);
  if (open.rowCount) throw new AppError(409, "session_open", "this register already has an open session");
  const r = await tx.query<{ id: string }>(
    "INSERT INTO pos_sessions (org_id, register_id, opening_cash, opened_by) VALUES ($1, $2, $3, $4) RETURNING id",
    [ctx.orgId, registerId, openingCash, ctx.userId],
  );
  createdHere(tx, "shift", r.rows[0]!.id); // this transaction's own row: locking it later is not contended
  await audit(tx, ctx, "pos.session.open", "pos_session", r.rows[0]!.id, { registerId, openingCash });
  return r.rows[0]!.id;
}

/**
 * The branch of a shift's till, read WITHOUT a lock: a shift never changes till and a till never
 * changes branch, so it can decide who may act before the shift is locked (another transaction
 * may hold it; someone without the right must be refused at once, not wait for it).
 */
async function shiftBranch(tx: Tx, sessionId: string): Promise<string> {
  const r = await tx.query<{ branch_id: string }>(
    "SELECT g.branch_id FROM pos_sessions s JOIN pos_registers g ON g.id = s.register_id WHERE s.id = $1", [sessionId],
  );
  if (!r.rows[0]) throw notFound("session");
  return r.rows[0].branch_id;
}

/** Locks the shift and its till. Only after the caller checked pos.sell in the shift's branch (shiftBranch). */
async function lockSession(tx: Tx, sessionId: string) {
  lockOrder(tx, "shift", sessionId, { after: ["pos.sell"] });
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
  /** cash and card: paid in full now. credit: the customer owes the sale (needs sale.credit and a customer). */
  method: z.enum(["cash", "card", "credit"]),
  customerId: z.uuid().nullable().default(null),
  /**
   * Credit only: what the customer pays now, in piasters (0: nothing). It is recorded as a payment
   * of its own, by someone who may collect (payment.collect), never as part of the sale.
   */
  paidNow: z.number().int().nonnegative().default(0),
  paidMethod: z.enum(["cash", "card"]).default("cash"),
  /**
   * Part of the customer's purchase credit used on this sale, in piasters (0: none). Any sale with
   * a customer; whoever uses it needs payment.collect (PH2-COL-CREDIT-PERM-08). It is never applied
   * unless asked for here, and never more than the customer has or the sale is worth.
   */
  useCredit: z.number().int().nonnegative().default(0),
  /** Credit only: the day the rest is due (YYYY-MM-DD), or null when none was agreed. */
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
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

/** A real day of the calendar written YYYY-MM-DD (2099-02-31 is not one). */
function isCalendarDate(s: string): boolean {
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/**
 * The fixed discount of the sale's customer, in basis points (0: none, or no customer). It is
 * read from the customer's own record here, never from the request: a cashier cannot give it,
 * change it or skip it, and needs no right for it (the owner decided it for that customer).
 */
async function customerDiscountBp(tx: Tx, customerId: string | null): Promise<number> {
  if (!customerId) return 0;
  const r = await tx.query<{ discount_bp: number }>("SELECT discount_bp FROM customers WHERE id = $1", [customerId]);
  return r.rows[0]?.discount_bp ?? 0;
}
/** A line's share of the customer's fixed discount: the rate on the line's gross amount, rounded half up to the piaster. */
export const fixedDiscount = (gross: number, bp: number): number => Math.floor((gross * bp + 5000) / 10000);

/** One line of a sale exactly as it was priced: what a manager's approval is bound to (modules/approvals). */
export interface PricedLine {
  itemId: string; qty: number; unitPrice: number;
  /** The seller's own discount, and the customer's fixed one, on the whole line, before tax. */
  manualDiscount: number; customerDiscount: number;
  taxBp: number; tax: number; total: number;
}
export interface PricedSale { customerDiscountBp: number; lines: PricedLine[]; subtotal: number; discount: number; tax: number; total: number }

export interface SaleResult {
  id: string; number: string; subtotal: number; discount: number; tax: number; total: number; cost: number;
  /** How each line was priced. Present on the call that made the sale (not on a retry that found it). */
  priced?: PricedSale;
  /** A sale on credit: its invoice, what was received with it and what is still owed. Absent on a sale paid in full. */
  credit?: { invoiceId: string; invoiceNumber: string; paid: number; due: number; dueDate: string | null };
  /** Settled from the customer's purchase credit (no money), and what credit they have left. Absent when none was used. */
  creditApplied?: number; creditLeft?: number;
}

/** True when a line asks for a price other than its item's own (needs price.override). Read without a lock. */
async function changesPrice(tx: Tx, d: z.output<typeof saleSchema>): Promise<boolean> {
  const asked = d.lines.filter((l) => l.unitPrice !== undefined);
  if (!asked.length) return false;
  const r = await tx.query<{ id: string; sale_price: string }>("SELECT id, sale_price FROM items WHERE id = ANY ($1::uuid[])", [asked.map((l) => l.itemId)]);
  const price = new Map(r.rows.map((i) => [i.id, toMinor(i.sale_price)]));
  return asked.some((l) => price.has(l.itemId) && l.unitPrice !== price.get(l.itemId));
}

/**
 * Every right a sale needs in its till's branch, whatever the screen showed (P2-PERM-01): selling,
 * creating a debt, taking money now or using the customer's credit (each its own right; holding one
 * never stands in for another), and changing a price or giving a discount.
 */
function requireSaleRights(access: Access, d: z.output<typeof saleSchema>, branchId: string, grant: OneOffGrant | undefined, priceChanged: boolean): void {
  requirePermission(access, "pos.sell", branchId);
  if (d.method === "credit") {
    if (!canOrApproved(access, "sale.credit", branchId, grant)) throw new AppError(403, "credit_not_allowed", "missing permission sale.credit");
    if (d.paidNow > 0 && !canOrApproved(access, "payment.collect", branchId, grant)) throw new AppError(403, "collect_not_allowed", "missing permission payment.collect");
  }
  if (d.useCredit > 0 && !canOrApproved(access, "payment.collect", branchId, grant)) throw new AppError(403, "credit_use_not_allowed", "missing permission payment.collect");
  if (priceChanged) requirePermission(access, "price.override", branchId);
  if (d.lines.some((l) => l.discount > 0)) requirePermission(access, "discount.give", branchId);
}

export async function sell(
  tx: Tx, ctx: Ctx, input: z.input<typeof saleSchema>,
  /** A manager's approval of this one sale (modules/approvals). Never from a request. */
  grant?: OneOffGrant,
): Promise<SaleResult> {
  const d = saleSchema.parse(input);
  // The authorization point, before any lock and any check: every right below is read here, and no
  // change of access can commit until this sale has (kernel/authorize.ts).
  await authorize(tx, ctx);
  const onCredit = d.method === "credit";
  if (!onCredit && (d.paidNow !== 0 || d.dueDate !== null)) throw invalid("a first payment and a due date belong to a sale on credit");
  // The terms are part of what a retried request must repeat exactly (a cash sale's hash is unchanged).
  const hash = requestHash({
    sessionId: d.sessionId, method: d.method, customerId: d.customerId, lines: d.lines,
    ...(onCredit ? { paidNow: d.paidNow, paidMethod: d.paidMethod, dueDate: d.dueDate } : {}),
    ...(d.useCredit > 0 ? { useCredit: d.useCredit } : {}),
  });
  // The right to sell at this till, in its branch, before any lock: someone without it is refused at
  // once and never learns an earlier sale from its key (a retry of a sale made with a manager's
  // approval finds it here without that approval, so only pos.sell is asked before the key).
  const tillBranch = await shiftBranch(tx, d.sessionId);
  requirePermission(ctx.access, "pos.sell", tillBranch);
  if (d.idempotencyKey) {
    await lockKey(tx, "pos_sale", d.idempotencyKey);
    const prior = await tx.query<{ id: string; number: string; subtotal: string; discount: string; tax: string; total: string; cost: string; request_hash: string | null; credit_applied: string; customer_id: string | null }>(
      "SELECT id, number, subtotal, discount, tax, total, cost, request_hash, credit_applied, customer_id FROM pos_sales WHERE idempotency_key = $1",
      [d.idempotencyKey],
    );
    const p = prior.rows[0];
    if (p) {
      assertSameRequest(p.request_hash, hash);
      const debt = await saleDebt(tx, p.id);
      return {
        id: p.id, number: p.number, subtotal: toMinor(p.subtotal), discount: toMinor(p.discount), tax: toMinor(p.tax), total: toMinor(p.total), cost: toMinor(p.cost),
        // `paid` is money received with the sale; credit put on the invoice is reported on its own.
        ...(debt ? { credit: { invoiceId: debt.invoiceId, invoiceNumber: debt.invoiceNumber, paid: debt.paid - toMinor(p.credit_applied), due: debt.due, dueDate: debt.dueDate } } : {}),
        ...(toMinor(p.credit_applied) > 0 ? { creditApplied: toMinor(p.credit_applied), creditLeft: await creditBalance(tx, p.customer_id!) } : {}),
      };
    }
  }
  // Every right this sale needs, BEFORE the shared locks (the shift, the customer's credit, the
  // stock): someone without one is refused at once, never kept waiting behind another sale.
  // Checked again at the end, on access read again (below).
  requireSaleRights(ctx.access, d, tillBranch, grant, await changesPrice(tx, d));
  const s = await lockSession(tx, d.sessionId);
  if (s.status !== "open") throw new AppError(409, "session_closed", "this session is closed");
  const branchId = s.register.branch_id;
  const today = await orgToday(tx);
  if (onCredit) {
    // Two separate rights, each checked here whatever the screen showed (P2-PERM-01): creating the
    // debt, and taking money. Holding one never stands in for the other.
    if (!canOrApproved(ctx.access, "sale.credit", branchId, grant)) throw new AppError(403, "credit_not_allowed", "missing permission sale.credit");
    if (d.paidNow > 0 && !canOrApproved(ctx.access, "payment.collect", branchId, grant)) throw new AppError(403, "collect_not_allowed", "missing permission payment.collect");
    if (!d.customerId) throw new AppError(400, "credit_needs_customer", "a sale on credit needs a customer");
    const c = await tx.query("SELECT 1 FROM customers WHERE id = $1", [d.customerId]); // this company's (row-level security)
    if (!c.rowCount) throw notFound("customer");
    if (d.dueDate !== null && (!isCalendarDate(d.dueDate) || d.dueDate < today)) throw new AppError(400, "bad_due_date", "the due date cannot be before today");
  }
  if (d.useCredit > 0) {
    // Using a customer's credit lowers what the shop owes them: the right to collect, checked here
    // whatever the screen showed. Selling on credit alone does not give it.
    if (!canOrApproved(ctx.access, "payment.collect", branchId, grant)) throw new AppError(403, "credit_use_not_allowed", "missing permission payment.collect");
    if (!d.customerId) throw new AppError(400, "credit_needs_customer", "credit belongs to a customer");
    const c = await tx.query("SELECT 1 FROM customers WHERE id = $1", [d.customerId]);
    if (!c.rowCount) throw notFound("customer");
    // From here to the end of the sale nobody else can spend this customer's credit.
    await lockCredit(tx, d.customerId);
    const has = await creditBalance(tx, d.customerId);
    if (d.useCredit > has) throw new AppError(409, "credit_not_enough", `the customer has ${has} of credit, not ${d.useCredit}`);
  }

  const saleId = randomUUID();
  const ref = { kind: "pos" as const, refType: "pos_sale", refId: saleId };
  const rate = await saleTaxRate(tx); // the company's VAT status decides (modules/tax/status.ts)
  const customerBp = await customerDiscountBp(tx, d.customerId);
  // Every stock row this sale moves, ascending, before any line moves (kernel/lock-order.ts).
  const stocked: { itemId: string; warehouseId: string }[] = [];
  for (const l of d.lines) if (await isStockItem(tx, l.itemId)) stocked.push({ itemId: l.itemId, warehouseId: s.register.warehouse_id });
  await lockStockLevels(tx, ctx.orgId, stocked);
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
    // The cashier's own discount (needs discount.give, above) and the customer's fixed one, together, before tax.
    const manual = l.discount;
    const discount = manual + fixedDiscount(gross, customerBp);
    if (discount > gross) throw invalid("a discount cannot be more than the line");
    const taxBp = rate(it.rows[0].tax_bp);
    const tax = taxOf(gross - discount, taxBp);
    const cost = (await isStockItem(tx, l.itemId))
      ? await stockOut(tx, ctx, l.itemId, s.register.warehouse_id, l.qty, ref)
      : 0;
    lines.push({ ...l, discount, manual, unitPrice, listPrice, gross, tax, taxBp, cost, name: it.rows[0].name, sku: it.rows[0].sku, unit: it.rows[0].unit });
  }
  const subtotal = lines.reduce((a, l) => a + l.gross, 0);
  const discount = lines.reduce((a, l) => a + l.discount, 0);
  const tax = lines.reduce((a, l) => a + l.tax, 0);
  const cost = lines.reduce((a, l) => a + l.cost, 0);
  const total = subtotal - discount + tax;
  if (onCredit) {
    if (total <= 0) throw new AppError(400, "credit_nothing_owed", "a sale of zero is not a sale on credit");
    // Paying all of it now is a cash sale; more than all of it is not this sale's money.
    if (d.paidNow + d.useCredit >= total) throw new AppError(400, "credit_paid_in_full", "the first payment covers the whole sale");
  }
  if (d.useCredit > total) throw new AppError(400, "credit_more_than_sale", "the credit used is more than the sale");
  // What money has to come in now for a sale paid in full: the total less the credit used.
  const tender = onCredit ? 0 : total - d.useCredit;

  // The prices as they were actually read under the stock locks: a line priced differently from its
  // item needs price.override (on the access read at the authorization point, still valid: no change
  // of access can commit before this sale does).
  requireSaleRights(ctx.access, d, branchId, grant, lines.some((l) => l.unitPrice !== l.listPrice));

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
    ...(onCredit ? { credit: { paidAtIssue: d.paidNow, paidMethod: d.paidNow > 0 ? d.paidMethod : null, dueAtIssue: total - d.paidNow - d.useCredit, dueDate: d.dueDate } } : {}),
    ...(d.useCredit > 0 ? { creditApplied: d.useCredit } : {}),
    ...(customerBp > 0 ? { customerDiscountBp: customerBp } : {}),
  };
  await tx.query(
    `INSERT INTO pos_sales (id, org_id, session_id, number, customer_id, method, subtotal, discount, tax, total, cost, idempotency_key, created_by, request_hash, snapshot, credit_applied, customer_discount_bp)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
    [saleId, ctx.orgId, d.sessionId, number, d.customerId, d.method, subtotal, discount, tax, total, cost, d.idempotencyKey ?? null, ctx.userId, d.idempotencyKey ? hash : null, JSON.stringify(snapshot), d.useCredit, customerBp],
  );
  for (const l of lines) {
    await tx.query(
      `INSERT INTO pos_sale_lines (org_id, sale_id, item_id, qty, unit_price, discount, tax_bp, tax, cost)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [ctx.orgId, saleId, l.itemId, l.qty, l.unitPrice, l.discount, l.taxBp, l.tax, l.cost],
    );
  }
  const entry: LineInput[] = [];
  // Paid now: the till or the bank. On credit: the customer owes all of it; what they pay with the
  // sale is a payment of its own below (Dr cash / Cr receivable), so cash is never counted before it is received.
  // Credit used on a sale paid in full replaces that much money: Dr رصيد مشتريات للعملاء (the shop
  // owes the customer less), and only the rest reaches the till. On a sale on credit the whole
  // total is owed first and the credit is then put on the invoice, below.
  if (onCredit) { if (total > 0) entry.push({ accountCode: ACCOUNT.receivable, debit: total }); }
  else {
    if (tender > 0) entry.push({ accountCode: d.method === "cash" ? ACCOUNT.cash : ACCOUNT.bank, debit: tender });
    if (d.useCredit > 0) entry.push({ accountCode: ACCOUNT.customerCredit, debit: d.useCredit });
  }
  if (subtotal - discount > 0) entry.push({ accountCode: ACCOUNT.salesRevenue, credit: subtotal - discount });
  if (tax > 0) entry.push({ accountCode: ACCOUNT.vatPayable, credit: tax });
  if (cost > 0) entry.push({ accountCode: ACCOUNT.costOfSales, debit: cost }, { accountCode: ACCOUNT.inventory, credit: cost });
  let entryId: string | null = null;
  if (entry.length >= 2) {
    entryId = await postSystemEntry(tx, ctx, {
      date: today, branchId, memo: onCredit ? `كاشير ${number} (آجل)` : `كاشير ${number}`, sourceType: "pos_sale", sourceId: saleId, lines: entry,
    });
    await tx.query("UPDATE pos_sales SET journal_entry_id = $2 WHERE id = $1", [saleId, entryId]);
  }
  let credit: SaleResult["credit"];
  let creditLeft: number | undefined;
  if (onCredit) {
    const inv = await openInvoiceForPosSale(tx, ctx, {
      posSaleId: saleId, saleNumber: number, branchId, customerId: d.customerId!, issueDate: today, dueDate: d.dueDate,
      journalEntryId: entryId, lines: snapshot.lines, subtotal, discount, tax, total,
    });
    if (d.useCredit > 0) {
      // Credit put on the new invoice: Dr رصيد مشتريات للعملاء / Cr العملاء. No money, no cash receipt.
      const settled = await settleInvoiceFromCredit(tx, ctx, { invoiceId: inv.id, amount: d.useCredit, date: today, memo: `رصيد مشتريات على ${inv.number}` });
      creditLeft = await useCredit(tx, ctx, { customerId: d.customerId!, branchId, amount: d.useCredit, posSaleId: saleId, journalEntryId: settled.journalEntryId });
    }
    let paid = 0;
    if (d.paidNow > 0) {
      // The first payment: an ordinary payment record with its own entry and its own permission
      // (payment.collect, checked again inside). The sale's key covers it: a retry returned above.
      const p = await recordPayment(tx, ctx, {
        invoiceId: inv.id, amount: d.paidNow, method: d.paidMethod,
        ...(d.idempotencyKey ? { idempotencyKey: `${d.idempotencyKey}:first` } : {}),
      }, { posSessionId: d.sessionId, grant });
      paid = d.paidNow;
    }
    credit = { invoiceId: inv.id, invoiceNumber: inv.number, paid, due: total - paid - d.useCredit, dueDate: d.dueDate };
  } else if (d.useCredit > 0) {
    creditLeft = await useCredit(tx, ctx, { customerId: d.customerId!, branchId, amount: d.useCredit, posSaleId: saleId, journalEntryId: entryId! });
  }
  await audit(tx, ctx, "pos.sale", "pos_sale", saleId, {
    number, total, method: d.method,
    ...(credit ? { invoiceId: credit.invoiceId, paidNow: credit.paid, due: credit.due, dueDate: credit.dueDate } : {}),
    ...(d.useCredit > 0 ? { creditApplied: d.useCredit, creditLeft, customerId: d.customerId } : {}),
    ...(customerBp > 0 ? { customerDiscountBp: customerBp, customerId: d.customerId } : {}),
  });
  // What the seller changed by their own right; the customer's fixed discount is not their doing.
  const changed = lines.filter((l) => l.unitPrice !== l.listPrice || l.manual > 0);
  if (changed.length) {
    await audit(tx, ctx, "pos.price_change", "pos_sale", saleId, {
      number,
      lines: changed.map((l) => ({ itemId: l.itemId, listPrice: l.listPrice, unitPrice: l.unitPrice, discount: l.manual })),
    });
  }
  const priced: PricedSale = {
    customerDiscountBp: customerBp, subtotal, discount, tax, total,
    lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, unitPrice: l.unitPrice, manualDiscount: l.manual, customerDiscount: l.discount - l.manual, taxBp: l.taxBp, tax: l.tax, total: l.gross - l.discount + l.tax })),
  };
  return { id: saleId, number, subtotal, discount, tax, total, cost, priced, ...(credit ? { credit } : {}), ...(d.useCredit > 0 ? { creditApplied: d.useCredit, creditLeft } : {}) };
}

export interface SaleQuote {
  branchId: string; registerName: string;
  lines: { itemId: string; name: string; qty: number; unitPrice: number; discount: number; tax: number; total: number }[];
  subtotal: number; discount: number; tax: number; total: number;
  /** The same line-by-line pricing sell() reports, for an approval to be bound to. */
  priced: PricedSale;
}

/**
 * What a sale would come to if it were made now, by the same pricing rules as sell(), with
 * nothing recorded: no stock, no entry, no document. For a draft waiting for approval. The sale
 * itself prices again when it runs, and an approval is void if any line is no longer priced the same.
 */
export async function quoteSale(tx: Tx, ctx: Ctx, input: z.input<typeof saleSchema>): Promise<SaleQuote> {
  const d = saleSchema.parse(input);
  const r = await tx.query<{ status: string; branch_id: string; name: string }>(
    "SELECT s.status, g.branch_id, g.name FROM pos_sessions s JOIN pos_registers g ON g.id = s.register_id WHERE s.id = $1", [d.sessionId],
  );
  const s = r.rows[0];
  if (!s) throw notFound("session");
  requirePermission(ctx.access, "pos.sell", s.branch_id);
  if (s.status !== "open") throw new AppError(409, "session_closed", "this session is closed");
  const rate = await saleTaxRate(tx);
  const customerBp = await customerDiscountBp(tx, d.customerId);
  const lines: SaleQuote["lines"] = [];
  const pricedLines: PricedLine[] = [];
  for (const l of d.lines) {
    const it = await tx.query<{ sale_price: string; tax_bp: number; name: string }>("SELECT sale_price, tax_bp, name FROM items WHERE id = $1 AND is_active", [l.itemId]);
    if (!it.rows[0]) throw notFound("item");
    const listPrice = toMinor(it.rows[0].sale_price);
    const unitPrice = l.unitPrice ?? listPrice;
    if (unitPrice !== listPrice) requirePermission(ctx.access, "price.override", s.branch_id);
    if (l.discount > 0) requirePermission(ctx.access, "discount.give", s.branch_id);
    await checkItemQty(tx, l.itemId, l.qty);
    const gross = lineAmount(l.qty, unitPrice);
    const discount = l.discount + fixedDiscount(gross, customerBp);
    if (discount > gross) throw invalid("a discount cannot be more than the line");
    const taxBp = rate(it.rows[0].tax_bp);
    const tax = taxOf(gross - discount, taxBp);
    lines.push({ itemId: l.itemId, name: it.rows[0].name, qty: l.qty, unitPrice, discount, tax, total: gross - discount + tax });
    pricedLines.push({ itemId: l.itemId, qty: l.qty, unitPrice, manualDiscount: l.discount, customerDiscount: discount - l.discount, taxBp, tax, total: gross - discount + tax });
  }
  const subtotal = lines.reduce((a, l) => a + lineAmount(l.qty, l.unitPrice), 0);
  const discount = lines.reduce((a, l) => a + l.discount, 0);
  const tax = lines.reduce((a, l) => a + l.tax, 0);
  const total = subtotal - discount + tax;
  return { branchId: s.branch_id, registerName: s.name, lines, subtotal, discount, tax, total, priced: { customerDiscountBp: customerBp, lines: pricedLines, subtotal, discount, tax, total } };
}

/** The debt of a cashier sale made on credit, as it stands now; null for a sale paid in full. Callers check who may read it. */
export async function saleDebt(tx: Tx, saleId: string): Promise<SaleDebt | null> {
  const r = await tx.query<{ id: string; number: string; customer_id: string; total: string; paid: string; due_date: string | null }>(
    "SELECT id, number, customer_id, total, paid, to_char(due_date, 'YYYY-MM-DD') AS due_date FROM invoices WHERE pos_sale_id = $1",
    [saleId],
  );
  const i = r.rows[0];
  if (!i) return null;
  return { invoiceId: i.id, invoiceNumber: i.number, customerId: i.customer_id, total: toMinor(i.total), paid: toMinor(i.paid), due: toMinor(i.total) - toMinor(i.paid), dueDate: i.due_date, settlement: await invoiceSettlement(tx, i.id) };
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
  await authorize(tx, ctx); // the authorization point, before any lock (kernel/authorize.ts)
  requirePermission(ctx.access, "pos.sell", await shiftBranch(tx, sessionId)); // before the shift is locked
  const s = await lockSession(tx, sessionId);
  if (s.status !== "open") throw new AppError(409, "session_closed", "this session is already closed");
  // Opening cash, plus cash sales and cash taken at this till, less cash paid out of it (pos/drawer.ts).
  const expected = await drawerCash(tx, sessionId);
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

export interface RecentSaleView {
  id: string; number: string; registerName: string; createdAt: string; method: string; total: number; customerName: string | null;
  /** A sale on credit: everything that lowered its debt so far, money or not. Never shown as «paid» on its own. */
  paid: number | null;
  /** A sale on credit: how that was settled (money received, settled without money, given back). Null for a sale paid in full when made. */
  settlement: InvoiceSettlement | null;
}

/** The latest cashier sales in the branches this person sells in or manages. */
export async function recentSales(tx: Tx, ctx: Ctx, limit = 20): Promise<RecentSaleView[]> {
  const scope = branchesFor(ctx.access, "pos.sell");
  if (scope !== "*" && scope.length === 0) return [];
  const r = await tx.query<{ id: string; number: string; register: string; created_at: Date; method: string; total: string; customer: string | null; paid: string | null; invoice_id: string | null }>(
    `SELECT p.id, p.number, g.name AS register, p.created_at, p.method, p.total, c.name AS customer, i.paid, i.id AS invoice_id
       FROM pos_sales p JOIN pos_sessions s ON s.id = p.session_id JOIN pos_registers g ON g.id = s.register_id
       LEFT JOIN customers c ON c.id = p.customer_id
       LEFT JOIN invoices i ON i.pos_sale_id = p.id
      WHERE ($1::uuid[] IS NULL OR g.branch_id = ANY($1))
      ORDER BY p.created_at DESC, p.number DESC LIMIT $2`,
    [scope === "*" ? null : scope, limit],
  );
  const how = await invoiceSettlements(tx, r.rows.flatMap((p) => (p.invoice_id ? [p.invoice_id] : [])));
  return r.rows.map((p) => ({
    id: p.id, number: p.number, registerName: p.register, createdAt: p.created_at.toISOString(), method: p.method,
    total: toMinor(p.total), customerName: p.customer, paid: p.paid === null ? null : toMinor(p.paid),
    settlement: p.invoice_id ? how.get(p.invoice_id)! : null,
  }));
}
