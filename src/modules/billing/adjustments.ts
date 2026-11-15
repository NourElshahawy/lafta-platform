// Correcting an issued invoice when no goods come back (ERP phase 2, review; P2-08, PH2-INV-ADJUST-09).
//
// An issued invoice is never edited or deleted. A RETURN is for goods a customer brings back
// (modules/returns). This is for the other case: the invoice itself is wrong. It is corrected by
// a linked credit note of its own kind, with its own number, a written reason, and the name of
// whoever did it. What it does to stock follows what really happened to the goods, and the
// person says which:
//
//   not_delivered  «الفاتورة صدرت بالغلط والبضاعة ماخرجتش من المحل». The whole invoice is
//                  cancelled. The goods are in the shop, so they go back on the shelf at the cost
//                  they left with: Dr المخزون / Cr تكلفة المبيعات. Once per invoice.
//   value          «المبلغ غلط والبضاعة عند العميل». The invoice is reduced by an amount. Stock
//                  and cost of sales are NOT touched: nothing came back, and cancelling paper
//                  never puts goods on a shelf.
//
// Both: Dr مبيعات (the revenue that should not have been recognized) and Dr ضريبة القيمة المضافة
// (its tax) / Cr العملاء for what is still owed on the invoice; anything above that is money the
// customer already paid for it, and goes back to them in the same step, THE WAY IT CAME IN
// (second review, P2-R3-01). The amount is broken down by the invoice's own payment rows, newest
// first (PROPOSED order), and each part goes back by the way of its row:
//   cash put in a till   from the drawer of that same till (its open shift, enough cash in it);
//   transfer             by transfer. The platform moves no money: the person makes the transfer
//                        at the bank and confirms it here (transferSent), and that is recorded;
//   purchase credit      as purchase credit again;
//   card                 not from here. A card refund goes through the card provider, which the
//                        platform does not do; a bank entry would not be a refund. REFUSED;
//   cash taken outside a till   not from any drawer (a safe outside tills is not built). REFUSED.
// A part that cannot go back stops the whole correction: nothing is posted, moved or settled.
// Nobody chooses another way: a card or transfer collection is never paid out of a drawer.
// The one other form is the customer's own choice to keep the amount as purchase credit, with
// their agreement recorded (customer_credit): no money leaves anywhere.
// One balanced entry. Revenue is debited directly (not «مردودات المبيعات») because nothing was
// returned: the sale, or part of its value, was an error. PROPOSED, for the accountant.
//
// Who: invoice.adjust in the invoice's branch (owner only by default, PROPOSED). Selling,
// collecting and approving returns do not give it.
//
// What is refused rather than guessed (NOT COMPLETE, each said in the error):
//   - an invoice that is not a cashier sale on credit (order and booking invoices);
//   - an invoice whose sale has a return that is open or posted: goods came back, or are coming;
//     that is the returns flow, and mixing the two could credit the same value twice. A return
//     of a corrected invoice is refused for the same reason (modules/returns);
//   - the wrong customer with the goods already delivered: that needs a new invoice that does
//     not move stock, which does not exist yet.
// The tax of a `value` correction is the invoice's own tax in proportion to the amount; an
// invoice whose lines carry different rates needs the accountant (release gate).
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { can, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, forbidden, notFound } from "@/server/kernel/errors";
import { assertSameRequest, lockKey, requestHash } from "@/server/kernel/idempotency";
import { toMinor } from "@/server/kernel/money";
import { nextNumber, orgToday } from "@/server/kernel/numbers";
import { docParties, type DocLine, type DocSnapshot } from "@/server/kernel/document";
import { ACCOUNT, postSystemEntry, type LineInput } from "@/modules/ledger/service";
import { isStockItem, stockIn } from "@/modules/inventory/service";
import { openShiftOfTill, takeFromDrawer } from "@/modules/pos/drawer";
import { bookBalance } from "@/modules/treasury/service";
import { lockCredit } from "@/modules/collections/credit";
import { INVOICE_READ_PERMISSIONS } from "./service";

/** The words a customer agrees to when money owed back from a correction is kept as purchase credit. */
export const ADJUST_CREDIT_CONSENT_AR = "العميل وافق إن المبلغ المستحق له عن تصحيح الفاتورة يفضل رصيد مشتريات عنده بدل ما يستلمه، وده اختياره مش شرط من المحل.";

export const adjustmentSchema = z.object({
  invoiceId: z.uuid(),
  kind: z.enum(["not_delivered", "value"]),
  reason: z.string().trim().min(5).max(500),
  /** `value` only: how much the invoice is reduced by, tax included, in piasters. */
  amount: z.number().int().positive().optional(),
  /**
   * How money the customer already paid for the corrected part goes back. Needed only when there
   * is such money. `original`: each part the way it came in. `customer_credit`: the customer
   * chose to keep it as purchase credit. `cash` and `transfer` are accepted only when that is
   * exactly how every part came in; they never turn one way of paying into another.
   */
  backAs: z.enum(["original", "cash", "transfer", "customer_credit"]).optional(),
  /** With customer_credit: the customer said yes, now. */
  customerAgreed: z.boolean().default(false),
  /** With a part that goes back by transfer: the person made the transfer at the bank, and says so. */
  transferSent: z.boolean().default(false),
  idempotencyKey: z.string().min(8).max(100).optional(),
});

export type PaidBy = "cash" | "card" | "transfer" | "customer_credit";
export type BackWay = "cash" | "transfer" | "customer_credit";
/** One part of what went back: from which kind of payment, and how. */
export interface BackPart { method: PaidBy; backAs: BackWay; amount: number }
export interface AdjustmentResult {
  id: string; number: string; kind: "not_delivered" | "value"; total: number; settled: number; back: number;
  /** `original`: the way it came (see backParts). Corrections made before the second review carry the single way chosen then. */
  backAs: string | null; backParts: BackPart[]; costRestored: number;
}

const blocked = (code: string, why: string) => new AppError(409, code, why);

interface Source { id: string; method: PaidBy; amount: number; left: number; sessionId: string | null; till: string | null }

/**
 * The money and purchase credit that settled this invoice and has not gone back yet, newest
 * first: what a correction gives back from, in this order. Rows of a reversed receipt, returns'
 * and corrections' credit notes are not money and are not here. Callers hold the invoice's lock.
 */
async function moneySources(tx: Tx, invoiceId: string): Promise<Source[]> {
  const r = await tx.query<{ id: string; method: PaidBy; amount: string; back: string; pos_session_id: string | null; till: string | null }>(
    `SELECT y.id, y.method, y.amount, y.pos_session_id, g.name AS till,
            COALESCE((SELECT sum(f.amount) FROM invoice_adjustment_refunds f WHERE f.payment_id = y.id), 0) AS back
       FROM payments y LEFT JOIN pos_sessions s ON s.id = y.pos_session_id LEFT JOIN pos_registers g ON g.id = s.register_id
      WHERE y.invoice_id = $1 AND y.reversal_id IS NULL AND y.method IN ('cash', 'card', 'transfer', 'customer_credit')
      ORDER BY y.received_at DESC, (y.method = 'customer_credit') DESC, y.id DESC`,
    [invoiceId],
  );
  return r.rows.map((x) => ({ id: x.id, method: x.method, amount: toMinor(x.amount), left: toMinor(x.amount) - toMinor(x.back), sessionId: x.pos_session_id, till: x.till }))
    .filter((x) => x.left > 0);
}

/** A correction made before parts were kept gave money back with no record of which payment it came from. */
async function hasUntracedBack(tx: Tx, invoiceId: string): Promise<boolean> {
  const r = await tx.query(
    "SELECT 1 FROM invoice_adjustments j WHERE j.invoice_id = $1 AND j.total > j.settled AND NOT EXISTS (SELECT 1 FROM invoice_adjustment_refunds f WHERE f.adjustment_id = j.id) LIMIT 1", [invoiceId],
  );
  return Boolean(r.rowCount);
}

/** How a payment row's money can go back: its own way, or not from here. */
const wayOf = (s: Pick<Source, "method" | "sessionId">): BackWay | "provider" | "no_till" =>
  s.method === "card" ? "provider" : s.method === "cash" ? (s.sessionId ? "cash" : "no_till") : s.method;

export interface RefundSource { method: PaidBy; amount: number; left: number; way: BackWay | "provider" | "no_till"; till: string | null }

/**
 * What was collected on this invoice and can still be given back, newest first, with the way each
 * would go back: for the correction form, so the person sees it before they press. Whoever may
 * read the invoice.
 */
export async function refundSources(tx: Tx, ctx: Ctx, invoiceId: string): Promise<RefundSource[]> {
  if (!z.uuid().safeParse(invoiceId).success) throw notFound("invoice");
  const i = await tx.query<{ branch_id: string }>("SELECT branch_id FROM invoices WHERE id = $1", [invoiceId]);
  if (!i.rows[0]) throw notFound("invoice");
  if (!canRead(ctx, i.rows[0].branch_id)) throw forbidden("invoice.issue");
  return (await moneySources(tx, invoiceId)).map((s) => ({ method: s.method, amount: s.amount, left: s.left, way: wayOf(s), till: s.till }));
}

async function partsOf(tx: Tx, adjustmentId: string): Promise<BackPart[]> {
  const r = await tx.query<{ method: PaidBy; back_as: BackWay; amount: string }>(
    "SELECT method, back_as, amount FROM invoice_adjustment_refunds WHERE adjustment_id = $1 ORDER BY created_at, id", [adjustmentId],
  );
  return r.rows.map((x) => ({ method: x.method, backAs: x.back_as, amount: toMinor(x.amount) }));
}

export async function adjustInvoice(tx: Tx, ctx: Ctx, input: z.input<typeof adjustmentSchema>): Promise<AdjustmentResult> {
  const d = adjustmentSchema.parse(input);
  const hash = requestHash({ invoiceId: d.invoiceId, kind: d.kind, reason: d.reason, amount: d.amount ?? null, backAs: d.backAs ?? null, customerAgreed: d.customerAgreed, transferSent: d.transferSent });
  if (d.idempotencyKey) {
    await lockKey(tx, "invoice_adjustment", d.idempotencyKey);
    const prior = await tx.query<{ id: string; number: string; kind: "not_delivered" | "value"; total: string; settled: string; back_as: string | null; cost_restored: string; request_hash: string | null }>(
      "SELECT id, number, kind, total, settled, back_as, cost_restored, request_hash FROM invoice_adjustments WHERE idempotency_key = $1", [d.idempotencyKey],
    );
    const p = prior.rows[0];
    if (p) {
      assertSameRequest(p.request_hash, hash);
      return { id: p.id, number: p.number, kind: p.kind, total: toMinor(p.total), settled: toMinor(p.settled), back: toMinor(p.total) - toMinor(p.settled), backAs: p.back_as, backParts: await partsOf(tx, p.id), costRestored: toMinor(p.cost_restored) };
    }
  }
  const head = await tx.query<{ branch_id: string; pos_sale_id: string | null }>("SELECT branch_id, pos_sale_id FROM invoices WHERE id = $1", [d.invoiceId]);
  if (!head.rows[0]) throw notFound("invoice"); // another company's too: row-level security
  requirePermission(ctx.access, "invoice.adjust", head.rows[0].branch_id);
  const saleId = head.rows[0].pos_sale_id;
  if (!saleId) throw blocked("adjust_not_supported", "only the invoice of a cashier sale on credit can be corrected here");
  // The same lock a return of this sale takes, then the invoice: a return, a collection or
  // another correction of it at this moment waits, and each sees what the other did.
  await lockKey(tx, "return_source", `pos_sale:${saleId}`);
  const r = await tx.query<{ id: string; number: string; branch_id: string; customer_id: string; subtotal: string; tax: string; total: string; paid: string }>(
    "SELECT id, number, branch_id, customer_id, subtotal, tax, total, paid FROM invoices WHERE id = $1 FOR UPDATE", [d.invoiceId],
  );
  const inv = r.rows[0]!;
  const total = toMinor(inv.total), invTax = toMinor(inv.tax), paid = toMinor(inv.paid);

  const returns = await tx.query("SELECT 1 FROM return_documents WHERE pos_sale_id = $1 AND status IN ('draft', 'pending_review', 'approved', 'posted') LIMIT 1", [saleId]);
  if (returns.rowCount) throw blocked("adjust_has_returns", "this sale has a return; goods that came back are handled by the return, not by a correction");
  const before = await tx.query<{ kind: string; total: string; tax: string }>("SELECT kind, total, tax FROM invoice_adjustments WHERE invoice_id = $1", [inv.id]);
  if (before.rows.some((a) => a.kind === "not_delivered")) throw blocked("adjust_cancelled", "this invoice was already cancelled");
  const corrected = before.rows.reduce((a, x) => a + toMinor(x.total), 0);
  const correctedTax = before.rows.reduce((a, x) => a + toMinor(x.tax), 0);
  const remaining = total - corrected;

  const sale = await tx.query<{ number: string; warehouse_id: string }>(
    "SELECT p.number, g.warehouse_id FROM pos_sales p JOIN pos_sessions s ON s.id = p.session_id JOIN pos_registers g ON g.id = s.register_id WHERE p.id = $1", [saleId],
  );
  const s = sale.rows[0]!;
  const id = randomUUID();
  let amount: number, tax: number, costRestored = 0;
  let docLines: DocLine[];
  if (d.kind === "not_delivered") {
    if (d.amount !== undefined) throw new AppError(400, "invalid", "cancelling an invoice takes no amount: it is the whole invoice");
    // A cancellation is of the invoice as issued. One already reduced in value is not that invoice any more.
    if (corrected > 0) throw blocked("adjust_exists", "this invoice was already corrected in value; it cannot also be cancelled as not delivered");
    amount = total; tax = invTax;
    const ls = await tx.query<{ item_id: string; name: string; sku: string | null; unit: string; qty: number; unit_price: string; discount: string; tax_bp: number; tax: string; cost: string }>(
      `SELECT l.item_id, i.name, i.sku, i.unit, l.qty, l.unit_price, l.discount, l.tax_bp, l.tax, l.cost
         FROM pos_sale_lines l JOIN items i ON i.id = l.item_id WHERE l.sale_id = $1 ORDER BY l.id`, [saleId],
    );
    docLines = [];
    for (const l of ls.rows) {
      const lineCost = toMinor(l.cost);
      // The goods never left: they are counted in the shop again, at the cost the sale took them out with.
      if (await isStockItem(tx, l.item_id)) {
        await stockIn(tx, ctx, l.item_id, s.warehouse_id, l.qty, lineCost, { kind: "return", refType: "invoice_adjustment", refId: id, note: `إلغاء ${inv.number}` });
        costRestored += lineCost;
      }
      const net = Math.round(l.qty * toMinor(l.unit_price)) - toMinor(l.discount);
      docLines.push({ description: l.name, sku: l.sku, unit: l.unit, qty: l.qty, unitPrice: toMinor(l.unit_price), discount: toMinor(l.discount), taxBp: l.tax_bp, tax: toMinor(l.tax), total: net + toMinor(l.tax) });
    }
  } else {
    if (d.amount === undefined) throw new AppError(400, "invalid", "say how much the invoice is reduced by");
    if (d.amount > remaining) throw new AppError(409, "adjust_too_much", `only ${remaining} of this invoice is left to correct`);
    amount = d.amount;
    // The invoice's own tax, in proportion; the last correction takes exactly what is left of it.
    tax = amount === remaining ? invTax - correctedTax : Math.min(invTax - correctedTax, Math.round((amount * invTax) / total));
    docLines = [{ description: `تصحيح قيمة الفاتورة ${inv.number} (من غير مرتجع بضاعة)`, sku: null, unit: null, qty: 1, unitPrice: amount - tax, discount: 0, taxBp: 0, tax, total: amount }];
  }
  const net = amount - tax;
  const due = total - paid;
  const settled = Math.min(amount, Math.max(0, due));
  const back = amount - settled;

  // Money the customer already paid for the corrected part goes back now: broken down by the
  // invoice's own payment rows, newest first, each part the way its row came in. Any refusal
  // below throws, and the transaction rolls back whole: the invoice, the books, the drawers and
  // the shelf (goods a cancellation had just put back above) stay exactly as they were.
  let backAs: "original" | "customer_credit" | null = null;
  let consent: Record<string, unknown> | null = null;
  const plan: { source: Source; amount: number; backAs: BackWay; sessionId: string | null }[] = [];
  if (back > 0) {
    if (!d.backAs) throw new AppError(400, "adjust_back_needed", `the customer already paid ${back} of this; it goes back the way it came, or stays as their purchase credit if they choose`);
    if (await hasUntracedBack(tx, inv.id)) throw blocked("adjust_needs_review", "an earlier correction of this invoice gave money back before payments were traced; the accountant must handle this one");
    let need = back;
    for (const source of await moneySources(tx, inv.id)) {
      if (need === 0) break;
      const take = Math.min(source.left, need);
      plan.push({ source, amount: take, backAs: "customer_credit", sessionId: null });
      need -= take;
    }
    if (need > 0) throw blocked("adjust_needs_review", "the money received on this invoice does not cover what would go back");
    if (d.backAs === "customer_credit") {
      // The customer keeps it as purchase credit: nothing leaves a drawer or the bank.
      if (d.customerAgreed !== true) throw new AppError(400, "credit_needs_consent", "purchase credit needs the customer's agreement");
      backAs = "customer_credit";
      consent = { agreed: true, statement: ADJUST_CREDIT_CONSENT_AR, recordedBy: ctx.userId, recordedAt: new Date().toISOString(), amount: back };
    } else {
      backAs = "original";
      // A named way is accepted only when it is exactly how every part came in.
      if (d.backAs !== "original" && plan.some((p) => p.source.method !== d.backAs)) {
        throw blocked("adjust_back_original_only", `money goes back the way it was collected (${[...new Set(plan.map((p) => p.source.method))].join(", ")}), not as ${d.backAs}`);
      }
      const ways = plan.map((p) => wayOf(p.source));
      if (ways.includes("provider")) throw blocked("adjust_back_provider", "part of this was collected by card; a card refund goes through the card provider, which is not done from here. Nothing was changed");
      if (ways.includes("no_till")) throw blocked("adjust_back_no_till", "part of this was collected in cash outside a till; it cannot be paid back from a drawer. Nothing was changed");
      plan.forEach((p, i) => { p.backAs = ways[i] as BackWay; });
      const byTransfer = plan.filter((p) => p.backAs === "transfer").reduce((a, p) => a + p.amount, 0);
      if (byTransfer > 0) {
        if (d.transferSent !== true) throw new AppError(400, "adjust_transfer_unconfirmed", `${byTransfer} was collected by transfer and goes back by transfer; make the transfer at the bank and confirm it`);
        await lockKey(tx, "funds", ACCOUNT.bank);
        const bank = await bookBalance(tx, ACCOUNT.bank);
        if (bank < byTransfer) throw new AppError(409, "insufficient_funds", `the bank book balance is ${bank}; ${byTransfer} cannot be transferred back`);
      }
      // Cash: each part from the open shift of the till it was put in. The shifts are locked in
      // one order (no two corrections can wait on each other), and each drawer must hold all of
      // what leaves it in this correction.
      const perShift = new Map<string, number>();
      for (const p of plan.filter((x) => x.backAs === "cash")) {
        p.sessionId = await openShiftOfTill(tx, p.source.sessionId!);
        perShift.set(p.sessionId, (perShift.get(p.sessionId) ?? 0) + p.amount);
      }
      for (const shift of [...perShift.keys()].sort()) await takeFromDrawer(tx, shift, perShift.get(shift)!);
    }
    if (plan.some((p) => p.backAs === "customer_credit")) await lockCredit(tx, inv.customer_id);
  } else if (d.backAs && d.backAs !== "original") {
    // `original` is the rule, not a choice: sent with a correction that gives nothing back, it asks for nothing.
    throw new AppError(400, "invalid", "nothing goes back to the customer on this correction");
  }
  const backBy = (way: BackWay) => plan.filter((p) => p.backAs === way).reduce((a, p) => a + p.amount, 0);
  const backParts: BackPart[] = plan.map((p) => ({ method: p.source.method, backAs: p.backAs, amount: p.amount }));

  const today = await orgToday(tx);
  const number = await nextNumber(tx, ctx.orgId, "ICN", today);
  const entry: LineInput[] = [];
  if (net > 0) entry.push({ accountCode: ACCOUNT.salesRevenue, debit: net });
  if (tax > 0) entry.push({ accountCode: ACCOUNT.vatPayable, debit: tax });
  if (settled > 0) entry.push({ accountCode: ACCOUNT.receivable, credit: settled });
  if (backBy("cash") > 0) entry.push({ accountCode: ACCOUNT.cash, credit: backBy("cash") });
  if (backBy("transfer") > 0) entry.push({ accountCode: ACCOUNT.bank, credit: backBy("transfer") });
  if (backBy("customer_credit") > 0) entry.push({ accountCode: ACCOUNT.customerCredit, credit: backBy("customer_credit") });
  if (costRestored > 0) entry.push({ accountCode: ACCOUNT.inventory, debit: costRestored }, { accountCode: ACCOUNT.costOfSales, credit: costRestored });
  const entryId = await postSystemEntry(tx, ctx, {
    date: today, branchId: inv.branch_id, sourceType: "invoice_adjustment", sourceId: id, lines: entry,
    memo: d.kind === "not_delivered" ? `إلغاء فاتورة ${inv.number} صدرت بالغلط (${number})` : `تصحيح قيمة فاتورة ${inv.number} (${number})`,
  });
  const now = (await tx.query<{ t: Date }>("SELECT now() AS t")).rows[0]!.t;
  const snapshot: DocSnapshot = {
    version: 1, kind: "credit_note", noteKind: d.kind, number, issuedAt: now.toISOString(), date: today,
    ...(await docParties(tx, inv.branch_id, inv.customer_id)),
    method: null, source: inv.number, sourceLabel: "فاتورة", reason: d.reason,
    lines: docLines, subtotal: net, discount: 0, tax, total: amount,
  };
  await tx.query(
    `INSERT INTO invoice_adjustments (id, org_id, branch_id, invoice_id, number, kind, reason, subtotal, tax, total, cost_restored, settled, back_as, consent, pos_session_id, journal_entry_id, snapshot, idempotency_key, request_hash, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
    [id, ctx.orgId, inv.branch_id, inv.id, number, d.kind, d.reason, net, tax, amount, costRestored, settled, backAs, consent ? JSON.stringify(consent) : null, null, entryId,
      JSON.stringify(snapshot), d.idempotencyKey ?? null, d.idempotencyKey ? hash : null, ctx.userId],
  );
  // What went back, per payment row it came from (the table refuses a part that is not the way its payment came in).
  for (const p of plan) {
    await tx.query(
      "INSERT INTO invoice_adjustment_refunds (org_id, branch_id, adjustment_id, payment_id, method, back_as, amount, pos_session_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
      [ctx.orgId, inv.branch_id, id, p.source.id, p.source.method, p.backAs, p.amount, p.sessionId],
    );
  }
  if (settled > 0) {
    // The correction on the invoice: a settlement row of its own (no money), pointing at the correction's entry.
    await tx.query(
      "INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, journal_entry_id, created_by) VALUES ($1, $2, $3, $4, 'adjustment', $5, $6)",
      [ctx.orgId, inv.branch_id, inv.id, settled, entryId, ctx.userId],
    );
    await tx.query("UPDATE invoices SET paid = paid + $2, status = CASE WHEN paid + $2 = total THEN 'paid' ELSE 'issued' END WHERE id = $1", [inv.id, settled]);
  }
  if (backBy("customer_credit") > 0) {
    // Purchase credit that goes back as purchase credit carries no new agreement: it was the customer's.
    await tx.query(
      `INSERT INTO customer_credit_moves (org_id, branch_id, customer_id, amount, kind, adjustment_id, journal_entry_id, created_by, consent)
       VALUES ($1, $2, $3, $4, 'adjusted', $5, $6, $7, $8)`,
      [ctx.orgId, inv.branch_id, inv.customer_id, backBy("customer_credit"), id, entryId, ctx.userId, consent ? JSON.stringify(consent) : null],
    );
  }
  await audit(tx, ctx, "invoice.adjust", "invoice", inv.id, {
    adjustmentId: id, number, invoiceNumber: inv.number, kind: d.kind, reason: d.reason, total: amount, tax, settledOnInvoice: settled, back, backAs, costRestored,
    ...(plan.length ? { backParts: plan.map((p) => ({ paymentId: p.source.id, method: p.source.method, backAs: p.backAs, amount: p.amount, ...(p.sessionId ? { fromDrawer: p.sessionId } : {}) })) } : {}),
    // The platform did not move this money: the person says they made the transfer.
    ...(backBy("transfer") > 0 ? { transferConfirmedBy: ctx.userId } : {}),
    ...(consent ? { consent } : {}),
  });
  return { id, number, kind: d.kind, total: amount, settled, back, backAs, backParts, costRestored };
}

export interface AdjustmentView {
  id: string; number: string; kind: "not_delivered" | "value"; reason: string; total: number; settled: number; back: number; backAs: string | null;
  /** How what went back went back, part by part. A correction made before parts were kept has one part, of the single way chosen then. */
  backParts: (Omit<BackPart, "method"> & { method: PaidBy | null; till: string | null })[];
  costRestored: number; by: string; at: string; snapshot: DocSnapshot; consentStatement: string | null; invoiceId: string; invoiceNumber: string;
}

type Row = { id: string; number: string; kind: "not_delivered" | "value"; reason: string; total: string; settled: string; back_as: string | null; cost_restored: string; name: string; created_at: Date; snapshot: DocSnapshot; consent: { statement?: string } | null; invoice_id: string; invoice_number: string; branch_id: string };
const SELECT = `SELECT j.id, j.number, j.kind, j.reason, j.total, j.settled, j.back_as, j.cost_restored, u.name, j.created_at, j.snapshot, j.consent, j.invoice_id, i.number AS invoice_number, j.branch_id
                  FROM invoice_adjustments j JOIN users u ON u.id = j.created_by JOIN invoices i ON i.id = j.invoice_id`;
type PartRow = { adjustment_id: string; method: PaidBy; back_as: BackWay; amount: string; till: string | null };
async function views(tx: Tx, rows: Row[]): Promise<AdjustmentView[]> {
  const p = await tx.query<PartRow>(
    `SELECT f.adjustment_id, f.method, f.back_as, f.amount, g.name AS till
       FROM invoice_adjustment_refunds f LEFT JOIN pos_sessions s ON s.id = f.pos_session_id LEFT JOIN pos_registers g ON g.id = s.register_id
      WHERE f.adjustment_id = ANY ($1) ORDER BY f.created_at, f.id`,
    [rows.map((x) => x.id)],
  );
  return rows.map((x) => view(x, p.rows.filter((f) => f.adjustment_id === x.id)));
}
const view = (x: Row, parts: PartRow[]): AdjustmentView => ({
  id: x.id, number: x.number, kind: x.kind, reason: x.reason, total: toMinor(x.total), settled: toMinor(x.settled), back: toMinor(x.total) - toMinor(x.settled), backAs: x.back_as,
  backParts: parts.length
    ? parts.map((f) => ({ method: f.method, backAs: f.back_as, amount: toMinor(f.amount), till: f.till }))
    : toMinor(x.total) > toMinor(x.settled) ? [{ method: null, backAs: x.back_as as BackWay, amount: toMinor(x.total) - toMinor(x.settled), till: null }] : [],
  costRestored: toMinor(x.cost_restored), by: x.name, at: x.created_at.toISOString(), snapshot: x.snapshot, consentStatement: x.consent?.statement ?? null, invoiceId: x.invoice_id, invoiceNumber: x.invoice_number,
});
const canRead = (ctx: Ctx, branchId: string) => can(ctx.access, "invoice.adjust", branchId) || INVOICE_READ_PERMISSIONS.some((p) => can(ctx.access, p, branchId));

/** The corrections of an invoice, oldest first, and what this person may still do to it. Whoever may read the invoice. */
export async function invoiceAdjustments(tx: Tx, ctx: Ctx, invoiceId: string): Promise<{ list: AdjustmentView[]; canAdjust: boolean; cancelled: boolean; remaining: number; blockedBy: "not_pos" | "returns" | "cancelled" | "nothing_left" | null }> {
  if (!z.uuid().safeParse(invoiceId).success) throw notFound("invoice");
  const i = await tx.query<{ branch_id: string; total: string; pos_sale_id: string | null }>("SELECT branch_id, total, pos_sale_id FROM invoices WHERE id = $1", [invoiceId]);
  const inv = i.rows[0];
  if (!inv) throw notFound("invoice");
  if (!canRead(ctx, inv.branch_id)) throw forbidden("invoice.issue");
  const r = await tx.query<Row>(`${SELECT} WHERE j.invoice_id = $1 ORDER BY j.created_at`, [invoiceId]);
  const list = await views(tx, r.rows);
  const cancelled = list.some((a) => a.kind === "not_delivered");
  const remaining = toMinor(inv.total) - list.reduce((a, x) => a + x.total, 0);
  const hasReturn = inv.pos_sale_id
    ? Boolean((await tx.query("SELECT 1 FROM return_documents WHERE pos_sale_id = $1 AND status IN ('draft', 'pending_review', 'approved', 'posted') LIMIT 1", [inv.pos_sale_id])).rowCount)
    : false;
  const blockedBy = !inv.pos_sale_id ? "not_pos" : cancelled ? "cancelled" : hasReturn ? "returns" : remaining <= 0 ? "nothing_left" : null;
  return { list, canAdjust: can(ctx.access, "invoice.adjust", inv.branch_id), cancelled, remaining, blockedBy };
}

/** One correction, for its printable page. */
export async function getAdjustment(tx: Tx, ctx: Ctx, id: string): Promise<AdjustmentView> {
  if (!z.uuid().safeParse(id).success) throw notFound("adjustment");
  const r = await tx.query<Row>(`${SELECT} WHERE j.id = $1`, [id]);
  const x = r.rows[0];
  if (!x) throw notFound("adjustment");
  if (!canRead(ctx, x.branch_id)) throw forbidden("invoice.issue");
  return (await views(tx, [x]))[0]!;
}
