// Collections: money a customer pays against what they owe (ERP phase 2, slice B).
//
// One receipt is one record of the money. It is split over the customer's open invoices: the
// system suggests the split (due first, then issued first; allocate.ts), the person may change
// it, and what they confirm is what is recorded. The split is rows of `payments` (one per
// invoice, as payments already are) that carry the receipt's id; the receipt posts ONE journal
// entry for its whole amount: Dr cash or bank / Cr receivable.
//
// Rules the server holds, whatever the screen did:
//   - only someone who may collect (payment.collect) in the invoices' branch;
//   - every invoice is this customer's, in this company (row-level security) and still open;
//   - no invoice gets more than it is owed, and the split adds up to the amount exactly;
//   - the invoices are locked in a fixed order while it happens, so two people collecting the
//     same debt at once cannot both succeed;
//   - one idempotency key, one receipt: a retry returns the first.
//
// A receipt covers invoices of ONE branch (the branch the money is taken in). Whether one branch
// may collect another branch's invoices is open (V9, question 5); until it is decided a customer
// who owes in two branches is collected in each.
//
// An amount above everything owed is not taken here: keeping an excess as purchase credit needs
// the customer's agreement (slice C).
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchFilter, can, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { assertSameRequest, lockKey, requestHash } from "@/server/kernel/idempotency";
import { toMinor } from "@/server/kernel/money";
import { nextNumber, orgToday } from "@/server/kernel/numbers";
import { ACCOUNT, postSystemEntry } from "@/modules/ledger/service";
import { collectionOrder, suggestAllocation, type Allocation, type OpenInvoice } from "./allocate";

export interface Debtor { customerId: string; name: string; phone: string | null; invoices: number; due: number; /** The earliest day something is due (an invoice with no due date counts from its issue date). */ earliestDue: string }

/** Customers who owe something, in the branches where this person may collect. The most overdue first. */
export async function debtors(tx: Tx, ctx: Ctx): Promise<Debtor[]> {
  const scope = branchFilter(ctx.access, "payment.collect");
  const r = await tx.query<{ id: string; name: string; phone: string | null; n: number; due: string; earliest: string }>(
    `SELECT c.id, c.name, c.phone, count(*)::int AS n, sum(i.total - i.paid) AS due,
            to_char(min(COALESCE(i.due_date, i.issue_date)), 'YYYY-MM-DD') AS earliest
       FROM invoices i JOIN customers c ON c.id = i.customer_id
      WHERE i.paid < i.total AND ($1::uuid[] IS NULL OR i.branch_id = ANY ($1))
      GROUP BY c.id, c.name, c.phone
      ORDER BY min(COALESCE(i.due_date, i.issue_date)), c.name`,
    [scope],
  );
  return r.rows.map((x) => ({ customerId: x.id, name: x.name, phone: x.phone, invoices: x.n, due: toMinor(x.due), earliestDue: x.earliest }));
}

export interface CustomerDebt {
  customer: { id: string; name: string; phone: string | null };
  /** One group per branch the person may collect in, each in the suggested order. */
  branches: { branchId: string; branchName: string; due: number; invoices: (OpenInvoice & { source: string })[] }[];
}

const SOURCE_SQL = `CASE WHEN i.pos_sale_id IS NOT NULL THEN 'بيع كاشير' WHEN i.sales_order_id IS NOT NULL THEN 'أمر بيع' WHEN i.booking_id IS NOT NULL THEN 'حجز' ELSE 'فاتورة' END`;

/** What one customer owes, invoice by invoice, where this person may collect. */
export async function customerDebt(tx: Tx, ctx: Ctx, customerId: string): Promise<CustomerDebt> {
  const scope = branchFilter(ctx.access, "payment.collect");
  if (!z.uuid().safeParse(customerId).success) throw notFound("customer");
  const c = await tx.query<{ id: string; name: string; phone: string | null }>("SELECT id, name, phone FROM customers WHERE id = $1", [customerId]);
  if (!c.rows[0]) throw notFound("customer");
  const r = await tx.query<{ id: string; number: string; branch_id: string; branch: string; issue: string; due: string | null; total: string; paid: string; source: string }>(
    `SELECT i.id, i.number, i.branch_id, b.name AS branch, to_char(i.issue_date, 'YYYY-MM-DD') AS issue, to_char(i.due_date, 'YYYY-MM-DD') AS due,
            i.total, i.paid, ${SOURCE_SQL} AS source
       FROM invoices i JOIN branches b ON b.id = i.branch_id
      WHERE i.customer_id = $1 AND i.paid < i.total AND ($2::uuid[] IS NULL OR i.branch_id = ANY ($2))`,
    [customerId, scope],
  );
  const by = new Map<string, CustomerDebt["branches"][number]>();
  for (const x of r.rows) {
    const g = by.get(x.branch_id) ?? { branchId: x.branch_id, branchName: x.branch, due: 0, invoices: [] };
    const total = toMinor(x.total), paid = toMinor(x.paid);
    g.invoices.push({ id: x.id, number: x.number, issueDate: x.issue, dueDate: x.due, total, paid, due: total - paid, source: x.source });
    g.due += total - paid;
    by.set(x.branch_id, g);
  }
  const branches = [...by.values()].map((g) => ({ ...g, invoices: collectionOrder(g.invoices) })).sort((a, b) => a.branchName.localeCompare(b.branchName));
  return { customer: c.rows[0], branches };
}

export const receiptSchema = z.object({
  customerId: z.uuid(),
  /** What the customer paid, in piasters. */
  amount: z.number().int().positive(),
  method: z.enum(["cash", "card", "transfer"]),
  /** The split the person confirmed: every part above zero, no invoice twice, adding up to the amount. */
  allocations: z.array(z.object({ invoiceId: z.uuid(), amount: z.number().int().positive() })).min(1).max(200),
  /** Cash put in a till's drawer: the open shift it went into, so the drawer's count expects it. */
  posSessionId: z.uuid().nullable().default(null),
  /** Same key again (a retried request) returns the first receipt instead of recording twice. */
  idempotencyKey: z.string().min(8).max(100).optional(),
});

export interface ReceiptResult { id: string; number: string; amount: number; allocations: Allocation[] }

export async function recordReceipt(tx: Tx, ctx: Ctx, input: z.input<typeof receiptSchema>): Promise<ReceiptResult> {
  const d = receiptSchema.parse(input);
  const byInvoice = (a: Allocation, b: Allocation) => (a.invoiceId < b.invoiceId ? -1 : a.invoiceId > b.invoiceId ? 1 : 0);
  const split = [...d.allocations].sort(byInvoice);
  const hash = requestHash({ customerId: d.customerId, amount: d.amount, method: d.method, allocations: split, posSessionId: d.posSessionId });
  if (d.idempotencyKey) {
    await lockKey(tx, "receipt", d.idempotencyKey);
    const prior = await tx.query<{ id: string; number: string; amount: string; request_hash: string | null }>(
      "SELECT id, number, amount, request_hash FROM receipts WHERE idempotency_key = $1", [d.idempotencyKey],
    );
    const p = prior.rows[0];
    if (p) {
      assertSameRequest(p.request_hash, hash);
      const rows = await tx.query<{ invoice_id: string; amount: string }>("SELECT invoice_id, amount FROM payments WHERE receipt_id = $1 ORDER BY invoice_id", [p.id]);
      return { id: p.id, number: p.number, amount: toMinor(p.amount), allocations: rows.rows.map((x) => ({ invoiceId: x.invoice_id, amount: toMinor(x.amount) })) };
    }
  }
  if (new Set(split.map((a) => a.invoiceId)).size !== split.length) throw invalid("an invoice appears twice in the split");
  const sum = split.reduce((a, x) => a + x.amount, 0);
  if (sum !== d.amount) throw new AppError(400, "allocation_mismatch", `the split adds up to ${sum}, the amount is ${d.amount}`);

  // Lock the invoices in id order: two receipts over the same invoices wait for each other and
  // the second one sees what the first one paid.
  const r = await tx.query<{ id: string; number: string; branch_id: string; customer_id: string; total: string; paid: string }>(
    "SELECT id, number, branch_id, customer_id, total, paid FROM invoices WHERE id = ANY ($1) ORDER BY id FOR UPDATE",
    [split.map((a) => a.invoiceId)],
  );
  if (r.rows.length !== split.length) throw notFound("invoice"); // another company's, or none: row-level security shows neither
  const branchId = r.rows[0]!.branch_id;
  for (const inv of r.rows) {
    if (inv.customer_id !== d.customerId) throw new AppError(400, "invoice_other_customer", `invoice ${inv.number} is another customer's`);
    if (inv.branch_id !== branchId) throw new AppError(400, "receipt_one_branch", "a receipt covers the invoices of one branch");
  }
  requirePermission(ctx.access, "payment.collect", branchId);
  const byId = new Map(r.rows.map((x) => [x.id, x]));
  for (const a of split) {
    const inv = byId.get(a.invoiceId)!;
    const due = toMinor(inv.total) - toMinor(inv.paid);
    if (due <= 0) throw new AppError(409, "already_paid", `invoice ${inv.number} is fully paid`);
    if (a.amount > due) throw new AppError(409, "over_allocation", `invoice ${inv.number} is owed ${due}, not ${a.amount}`);
  }
  if (d.posSessionId) {
    const s = await tx.query<{ status: string; branch_id: string }>(
      "SELECT s.status, g.branch_id FROM pos_sessions s JOIN pos_registers g ON g.id = s.register_id WHERE s.id = $1 FOR UPDATE OF s", [d.posSessionId],
    );
    if (!s.rows[0]) throw notFound("session");
    if (s.rows[0].status !== "open" || s.rows[0].branch_id !== branchId) throw new AppError(409, "session_closed", "the shift is closed or belongs to another branch");
    if (d.method !== "cash") throw invalid("only cash goes into a drawer");
  }

  // What the system would have suggested now, kept next to what was confirmed.
  const open = await tx.query<{ id: string; number: string; issue: string; due: string | null; total: string; paid: string }>(
    `SELECT id, number, to_char(issue_date, 'YYYY-MM-DD') AS issue, to_char(due_date, 'YYYY-MM-DD') AS due, total, paid
       FROM invoices WHERE customer_id = $1 AND branch_id = $2 AND paid < total`,
    [d.customerId, branchId],
  );
  const suggested = suggestAllocation(open.rows.map((x) => ({ id: x.id, number: x.number, issueDate: x.issue, dueDate: x.due, total: toMinor(x.total), paid: toMinor(x.paid), due: toMinor(x.total) - toMinor(x.paid) })), d.amount);
  const sameAsSuggested = suggested.excess === 0 && JSON.stringify([...suggested.allocations].sort(byInvoice)) === JSON.stringify(split);

  const today = await orgToday(tx);
  const receiptId = randomUUID();
  const number = await nextNumber(tx, ctx.orgId, "REC", today);
  const entryId = await postSystemEntry(tx, ctx, {
    date: today, branchId, memo: `تحصيل ${number}`, sourceType: "payment", sourceId: receiptId,
    lines: [
      { accountCode: d.method === "cash" ? ACCOUNT.cash : ACCOUNT.bank, debit: d.amount },
      { accountCode: ACCOUNT.receivable, credit: d.amount },
    ],
  });
  await tx.query(
    `INSERT INTO receipts (id, org_id, branch_id, number, customer_id, amount, method, pos_session_id, suggested, idempotency_key, request_hash, journal_entry_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [receiptId, ctx.orgId, branchId, number, d.customerId, d.amount, d.method, d.posSessionId, JSON.stringify({ allocations: suggested.allocations, changed: !sameAsSuggested }),
      d.idempotencyKey ?? null, d.idempotencyKey ? hash : null, entryId, ctx.userId],
  );
  for (const a of split) {
    await tx.query(
      `INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, journal_entry_id, created_by, pos_session_id, receipt_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [ctx.orgId, branchId, a.invoiceId, a.amount, d.method, entryId, ctx.userId, d.posSessionId, receiptId],
    );
    await tx.query("UPDATE invoices SET paid = paid + $2, status = CASE WHEN paid + $2 = total THEN 'paid' ELSE 'issued' END WHERE id = $1", [a.invoiceId, a.amount]);
  }
  await audit(tx, ctx, "receipt.record", "receipt", receiptId, {
    number, customerId: d.customerId, amount: d.amount, method: d.method, allocations: split, suggested: suggested.allocations, changedFromSuggestion: !sameAsSuggested,
  });
  return { id: receiptId, number, amount: d.amount, allocations: split };
}

export interface ReceiptView {
  id: string; number: string; receivedAt: string; amount: number; method: string; branchName: string; collector: string;
  company: string; timezone: string;
  customer: { id: string; name: string; phone: string | null };
  /** Each invoice the receipt paid: what this receipt put on it, and how the invoice stands now. */
  lines: { invoiceId: string; invoiceNumber: string; amount: number; total: number; paidNow: number; dueNow: number }[];
  /** True when the person confirmed a split other than the suggested one. */
  changedFromSuggestion: boolean;
}

/** A receipt as it was recorded, for its page. Whoever may collect or read the books of its branch. */
export async function getReceiptRecord(tx: Tx, ctx: Ctx, receiptId: string): Promise<ReceiptView> {
  if (!z.uuid().safeParse(receiptId).success) throw notFound("receipt");
  const r = await tx.query<{ id: string; number: string; received_at: Date; amount: string; method: string; branch_id: string; branch: string; collector: string; customer_id: string; customer: string; phone: string | null; suggested: { changed?: boolean }; company: string; timezone: string }>(
    `SELECT r.id, r.number, r.received_at, r.amount, r.method, r.branch_id, b.name AS branch, u.name AS collector, r.customer_id, c.name AS customer, c.phone, r.suggested,
            o.name AS company, o.timezone
       FROM receipts r JOIN branches b ON b.id = r.branch_id JOIN users u ON u.id = r.created_by JOIN customers c ON c.id = r.customer_id
       JOIN organizations o ON o.id = r.org_id
      WHERE r.id = $1`,
    [receiptId],
  );
  const x = r.rows[0];
  if (!x) throw notFound("receipt");
  if (!(["payment.collect", "reports.view", "journal.view"] as const).some((p) => can(ctx.access, p, x.branch_id))) throw new AppError(403, "forbidden", "missing permission payment.collect");
  const ls = await tx.query<{ invoice_id: string; number: string; amount: string; total: string; paid: string }>(
    `SELECT p.invoice_id, i.number, p.amount, i.total, i.paid FROM payments p JOIN invoices i ON i.id = p.invoice_id
      WHERE p.receipt_id = $1 ORDER BY COALESCE(i.due_date, i.issue_date), i.issue_date, i.number`,
    [receiptId],
  );
  return {
    id: x.id, number: x.number, receivedAt: x.received_at.toISOString(), amount: toMinor(x.amount), method: x.method, branchName: x.branch, collector: x.collector,
    company: x.company, timezone: x.timezone,
    customer: { id: x.customer_id, name: x.customer, phone: x.phone },
    lines: ls.rows.map((l) => ({ invoiceId: l.invoice_id, invoiceNumber: l.number, amount: toMinor(l.amount), total: toMinor(l.total), paidNow: toMinor(l.paid), dueNow: toMinor(l.total) - toMinor(l.paid) })),
    changedFromSuggestion: x.suggested?.changed === true,
  };
}

export interface RecentReceipt { id: string; number: string; receivedAt: string; customerName: string; amount: number; method: string }

/** The latest receipts in the branches where this person may collect. */
export async function recentReceipts(tx: Tx, ctx: Ctx, limit = 20): Promise<RecentReceipt[]> {
  const scope = branchFilter(ctx.access, "payment.collect");
  const r = await tx.query<{ id: string; number: string; received_at: Date; customer: string; amount: string; method: string }>(
    `SELECT r.id, r.number, r.received_at, c.name AS customer, r.amount, r.method
       FROM receipts r JOIN customers c ON c.id = r.customer_id
      WHERE ($1::uuid[] IS NULL OR r.branch_id = ANY ($1))
      ORDER BY r.received_at DESC, r.number DESC LIMIT $2`,
    [scope, limit],
  );
  return r.rows.map((x) => ({ id: x.id, number: x.number, receivedAt: x.received_at.toISOString(), customerName: x.customer, amount: toMinor(x.amount), method: x.method }));
}

/** Open shifts in a branch, for «the cash went into this drawer». */
export async function openDrawers(tx: Tx, ctx: Ctx, branchId: string): Promise<{ sessionId: string; registerName: string }[]> {
  requirePermission(ctx.access, "payment.collect", branchId);
  const r = await tx.query<{ id: string; name: string }>(
    "SELECT s.id, g.name FROM pos_sessions s JOIN pos_registers g ON g.id = s.register_id WHERE s.status = 'open' AND g.branch_id = $1 ORDER BY g.name",
    [branchId],
  );
  return r.rows.map((x) => ({ sessionId: x.id, registerName: x.name }));
}
