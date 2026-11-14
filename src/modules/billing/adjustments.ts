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
// customer already paid for it, and goes back to them in the same step:
//   cash             from the drawer of the till the sale was made at (open shift, enough cash);
//   transfer         from the bank;
//   customer_credit  kept as their purchase credit, only when they agree (recorded).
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
import { takeFromSaleDrawer } from "@/modules/pos/drawer";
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
  /** How money the customer already paid for the corrected part goes back. Needed only when there is such money. */
  backAs: z.enum(["cash", "transfer", "customer_credit"]).optional(),
  /** With customer_credit: the customer said yes, now. */
  customerAgreed: z.boolean().default(false),
  idempotencyKey: z.string().min(8).max(100).optional(),
});

export interface AdjustmentResult { id: string; number: string; kind: "not_delivered" | "value"; total: number; settled: number; back: number; backAs: string | null; costRestored: number }

const blocked = (code: string, why: string) => new AppError(409, code, why);

export async function adjustInvoice(tx: Tx, ctx: Ctx, input: z.input<typeof adjustmentSchema>): Promise<AdjustmentResult> {
  const d = adjustmentSchema.parse(input);
  const hash = requestHash({ invoiceId: d.invoiceId, kind: d.kind, reason: d.reason, amount: d.amount ?? null, backAs: d.backAs ?? null, customerAgreed: d.customerAgreed });
  if (d.idempotencyKey) {
    await lockKey(tx, "invoice_adjustment", d.idempotencyKey);
    const prior = await tx.query<{ id: string; number: string; kind: "not_delivered" | "value"; total: string; settled: string; back_as: string | null; cost_restored: string; request_hash: string | null }>(
      "SELECT id, number, kind, total, settled, back_as, cost_restored, request_hash FROM invoice_adjustments WHERE idempotency_key = $1", [d.idempotencyKey],
    );
    const p = prior.rows[0];
    if (p) {
      assertSameRequest(p.request_hash, hash);
      return { id: p.id, number: p.number, kind: p.kind, total: toMinor(p.total), settled: toMinor(p.settled), back: toMinor(p.total) - toMinor(p.settled), backAs: p.back_as, costRestored: toMinor(p.cost_restored) };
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

  // Money the customer already paid for the corrected part goes back now, from a named place.
  let backAs: "cash" | "transfer" | "customer_credit" | null = null;
  let sessionId: string | null = null;
  let consent: Record<string, unknown> | null = null;
  if (back > 0) {
    if (!d.backAs) throw new AppError(400, "adjust_back_needed", `the customer already paid ${back} of this; say how it goes back`);
    backAs = d.backAs;
    // Part of what the customer «paid» on this invoice may have been their purchase credit, not
    // money. That part is never handed back as cash or a transfer: it goes back as credit.
    const fromCredit = toMinor((await tx.query<{ c: string }>("SELECT COALESCE(sum(amount), 0) AS c FROM payments WHERE invoice_id = $1 AND method = 'customer_credit'", [inv.id])).rows[0]!.c);
    if (fromCredit > 0 && backAs !== "customer_credit") {
      throw blocked("adjust_back_credit", "part of this invoice was settled from the customer's purchase credit; what goes back goes back as purchase credit");
    }
    if (backAs === "cash") {
      sessionId = await takeFromSaleDrawer(tx, saleId, back);
    } else if (backAs === "transfer") {
      await lockKey(tx, "funds", ACCOUNT.bank);
      const bank = await bookBalance(tx, ACCOUNT.bank);
      if (bank < back) throw new AppError(409, "insufficient_funds", `the bank book balance is ${bank}; ${back} cannot be transferred back`);
    } else {
      if (d.customerAgreed !== true) throw new AppError(400, "credit_needs_consent", "purchase credit needs the customer's agreement");
      await lockCredit(tx, inv.customer_id);
      consent = { agreed: true, statement: ADJUST_CREDIT_CONSENT_AR, recordedBy: ctx.userId, recordedAt: new Date().toISOString(), amount: back };
    }
  } else if (d.backAs) {
    throw new AppError(400, "invalid", "nothing goes back to the customer on this correction");
  }

  const today = await orgToday(tx);
  const number = await nextNumber(tx, ctx.orgId, "ICN", today);
  const entry: LineInput[] = [];
  if (net > 0) entry.push({ accountCode: ACCOUNT.salesRevenue, debit: net });
  if (tax > 0) entry.push({ accountCode: ACCOUNT.vatPayable, debit: tax });
  if (settled > 0) entry.push({ accountCode: ACCOUNT.receivable, credit: settled });
  if (back > 0) entry.push({ accountCode: backAs === "cash" ? ACCOUNT.cash : backAs === "transfer" ? ACCOUNT.bank : ACCOUNT.customerCredit, credit: back });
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
    [id, ctx.orgId, inv.branch_id, inv.id, number, d.kind, d.reason, net, tax, amount, costRestored, settled, backAs, consent ? JSON.stringify(consent) : null, sessionId, entryId,
      JSON.stringify(snapshot), d.idempotencyKey ?? null, d.idempotencyKey ? hash : null, ctx.userId],
  );
  if (settled > 0) {
    // The correction on the invoice: a settlement row of its own (no money), pointing at the correction's entry.
    await tx.query(
      "INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, journal_entry_id, created_by) VALUES ($1, $2, $3, $4, 'adjustment', $5, $6)",
      [ctx.orgId, inv.branch_id, inv.id, settled, entryId, ctx.userId],
    );
    await tx.query("UPDATE invoices SET paid = paid + $2, status = CASE WHEN paid + $2 = total THEN 'paid' ELSE 'issued' END WHERE id = $1", [inv.id, settled]);
  }
  if (backAs === "customer_credit") {
    await tx.query(
      `INSERT INTO customer_credit_moves (org_id, branch_id, customer_id, amount, kind, adjustment_id, journal_entry_id, created_by, consent)
       VALUES ($1, $2, $3, $4, 'adjusted', $5, $6, $7, $8)`,
      [ctx.orgId, inv.branch_id, inv.customer_id, back, id, entryId, ctx.userId, JSON.stringify(consent)],
    );
  }
  await audit(tx, ctx, "invoice.adjust", "invoice", inv.id, {
    adjustmentId: id, number, invoiceNumber: inv.number, kind: d.kind, reason: d.reason, total: amount, tax, settledOnInvoice: settled, back, backAs, costRestored,
    ...(consent ? { consent } : {}), ...(sessionId ? { fromDrawer: sessionId } : {}),
  });
  return { id, number, kind: d.kind, total: amount, settled, back, backAs, costRestored };
}

export interface AdjustmentView {
  id: string; number: string; kind: "not_delivered" | "value"; reason: string; total: number; settled: number; back: number; backAs: string | null;
  costRestored: number; by: string; at: string; snapshot: DocSnapshot; consentStatement: string | null; invoiceId: string; invoiceNumber: string;
}

type Row = { id: string; number: string; kind: "not_delivered" | "value"; reason: string; total: string; settled: string; back_as: string | null; cost_restored: string; name: string; created_at: Date; snapshot: DocSnapshot; consent: { statement?: string } | null; invoice_id: string; invoice_number: string; branch_id: string };
const SELECT = `SELECT j.id, j.number, j.kind, j.reason, j.total, j.settled, j.back_as, j.cost_restored, u.name, j.created_at, j.snapshot, j.consent, j.invoice_id, i.number AS invoice_number, j.branch_id
                  FROM invoice_adjustments j JOIN users u ON u.id = j.created_by JOIN invoices i ON i.id = j.invoice_id`;
const view = (x: Row): AdjustmentView => ({
  id: x.id, number: x.number, kind: x.kind, reason: x.reason, total: toMinor(x.total), settled: toMinor(x.settled), back: toMinor(x.total) - toMinor(x.settled), backAs: x.back_as,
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
  const list = r.rows.map(view);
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
  return view(x);
}
