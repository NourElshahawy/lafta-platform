// Invoices and payments. Each one writes its journal entry in the same
// transaction, so an invoice without its entry (or the reverse) cannot exist.
import { assertSameRequest, lockKey, requestHash } from "@/server/kernel/idempotency";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { taxOf, toMinor } from "@/server/kernel/money";
import { localDate } from "@/server/kernel/time";
import { ACCOUNT, postSystemEntry, type LineInput } from "@/modules/ledger/service";

async function orgSettings(tx: Tx): Promise<{ timezone: string; currency: string }> {
  const r = await tx.query<{ timezone: string; currency: string }>(
    "SELECT timezone, currency FROM organizations WHERE id = app_current_org()",
  );
  return r.rows[0]!;
}

/** Next gap-free number for this organization and year, e.g. INV-2026-000001. */
async function nextInvoiceNumber(tx: Tx, orgId: string, year: number): Promise<{ seq: number; number: string }> {
  const r = await tx.query<{ last_number: number }>(
    `INSERT INTO invoice_counters (org_id, year, last_number) VALUES ($1, $2, 1)
     ON CONFLICT (org_id, year) DO UPDATE SET last_number = invoice_counters.last_number + 1
     RETURNING last_number`,
    [orgId, year],
  );
  const seq = r.rows[0]!.last_number;
  return { seq, number: `INV-${year}-${String(seq).padStart(6, "0")}` };
}

export interface InvoiceView {
  id: string;
  number: string;
  issueDate: string;
  currency: string;
  subtotal: number;
  tax: number;
  total: number;
  paid: number;
  status: "issued" | "paid";
  journalEntryId: string;
}

export async function issueInvoiceForBooking(tx: Tx, ctx: Ctx, bookingId: string): Promise<InvoiceView> {
  const b = await tx.query<{ branch_id: string; customer_id: string; status: string; price: string; tax_bp: number; service: string }>(
    `SELECT b.branch_id, b.customer_id, b.status, b.price, b.tax_bp, s.name AS service
       FROM bookings b JOIN services s ON s.id = b.service_id
      WHERE b.id = $1 FOR UPDATE OF b`,
    [bookingId],
  );
  const booking = b.rows[0];
  if (!booking) throw notFound("booking");
  requirePermission(ctx.access, "invoice.issue", booking.branch_id);
  if (booking.status !== "confirmed" && booking.status !== "completed") {
    throw new AppError(409, "not_billable", `a ${booking.status} booking cannot be invoiced`);
  }
  const existing = await tx.query("SELECT 1 FROM invoices WHERE booking_id = $1", [bookingId]);
  if (existing.rowCount) throw new AppError(409, "already_invoiced", "this booking already has an invoice");

  const { timezone, currency } = await orgSettings(tx);
  const issueDate = localDate(new Date(), timezone);
  const year = Number(issueDate.slice(0, 4));
  const { seq, number } = await nextInvoiceNumber(tx, ctx.orgId, year);

  const subtotal = toMinor(booking.price);
  const tax = taxOf(subtotal, booking.tax_bp);
  const total = subtotal + tax;

  const inv = await tx.query<{ id: string }>(
    `INSERT INTO invoices (org_id, branch_id, number, year, seq, customer_id, booking_id, issue_date, currency, subtotal, tax, total, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [ctx.orgId, booking.branch_id, number, year, seq, booking.customer_id, bookingId, issueDate, currency, subtotal, tax, total, ctx.userId],
  );
  const invoiceId = inv.rows[0]!.id;
  await tx.query(
    `INSERT INTO invoice_lines (org_id, invoice_id, description, quantity, unit_price, tax_bp, subtotal, tax)
     VALUES ($1, $2, $3, 1, $4, $5, $4, $6)`,
    [ctx.orgId, invoiceId, booking.service, subtotal, booking.tax_bp, tax],
  );

  let journalEntryId: string | null = null;
  if (total > 0) {
    const lines: LineInput[] = [
      { accountCode: ACCOUNT.receivable, debit: total },
      { accountCode: ACCOUNT.serviceRevenue, credit: subtotal },
    ];
    if (tax > 0) lines.push({ accountCode: ACCOUNT.vatPayable, credit: tax });
    journalEntryId = await postSystemEntry(tx, ctx, {
      date: issueDate,
      branchId: booking.branch_id,
      memo: `فاتورة ${number}`,
      sourceType: "invoice",
      sourceId: invoiceId,
      lines,
    });
    await tx.query("UPDATE invoices SET journal_entry_id = $2 WHERE id = $1", [invoiceId, journalEntryId]);
  } else {
    // A free service: nothing to collect, so the invoice is settled at once.
    await tx.query("UPDATE invoices SET status = 'paid' WHERE id = $1", [invoiceId]);
  }

  await audit(tx, ctx, "invoice.issue", "invoice", invoiceId, { number, total, bookingId });
  return getInvoice(tx, invoiceId);
}

export interface InvoiceLineInput {
  description: string;
  quantity: number;
  unitPrice: number;
  taxBp: number;
}

/**
 * Issues an invoice for a sales order (lines priced by the order) and posts
 * Dr receivables / Cr sales revenue / Cr VAT. The sales module calls this;
 * billing never reads sales tables.
 */
export async function issueInvoiceForSalesOrder(
  tx: Tx,
  ctx: Ctx,
  so: { salesOrderId: string; branchId: string; customerId: string; orderNumber: string; lines: InvoiceLineInput[] },
): Promise<InvoiceView> {
  requirePermission(ctx.access, "invoice.issue", so.branchId);
  if (so.lines.length === 0) throw invalid("an invoice needs at least one line");
  const existing = await tx.query("SELECT 1 FROM invoices WHERE sales_order_id = $1", [so.salesOrderId]);
  if (existing.rowCount) throw new AppError(409, "already_invoiced", "this order already has an invoice");

  const { timezone, currency } = await orgSettings(tx);
  const issueDate = localDate(new Date(), timezone);
  const year = Number(issueDate.slice(0, 4));
  const { seq, number } = await nextInvoiceNumber(tx, ctx.orgId, year);

  const priced = so.lines.map((l) => {
    const sub = l.unitPrice * l.quantity;
    return { ...l, sub, tax: taxOf(sub, l.taxBp) };
  });
  const subtotal = priced.reduce((s, l) => s + l.sub, 0);
  const tax = priced.reduce((s, l) => s + l.tax, 0);
  const total = subtotal + tax;

  const inv = await tx.query<{ id: string }>(
    `INSERT INTO invoices (org_id, branch_id, number, year, seq, customer_id, sales_order_id, issue_date, currency, subtotal, tax, total, status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, CASE WHEN $12::bigint = 0 THEN 'paid' ELSE 'issued' END, $13) RETURNING id`,
    [ctx.orgId, so.branchId, number, year, seq, so.customerId, so.salesOrderId, issueDate, currency, subtotal, tax, total, ctx.userId],
  );
  const invoiceId = inv.rows[0]!.id;
  for (const l of priced) {
    await tx.query(
      `INSERT INTO invoice_lines (org_id, invoice_id, description, quantity, unit_price, tax_bp, subtotal, tax)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [ctx.orgId, invoiceId, l.description, l.quantity, l.unitPrice, l.taxBp, l.sub, l.tax],
    );
  }
  if (total > 0) {
    const lines: LineInput[] = [{ accountCode: ACCOUNT.receivable, debit: total }];
    if (subtotal > 0) lines.push({ accountCode: ACCOUNT.salesRevenue, credit: subtotal });
    if (tax > 0) lines.push({ accountCode: ACCOUNT.vatPayable, credit: tax });
    const entryId = await postSystemEntry(tx, ctx, {
      date: issueDate, branchId: so.branchId, memo: `فاتورة ${number} لأمر ${so.orderNumber}`, sourceType: "invoice", sourceId: invoiceId, lines,
    });
    await tx.query("UPDATE invoices SET journal_entry_id = $2 WHERE id = $1", [invoiceId, entryId]);
  }
  await audit(tx, ctx, "invoice.issue", "invoice", invoiceId, { number, total, salesOrderId: so.salesOrderId });
  return getInvoice(tx, invoiceId);
}

export async function getInvoice(tx: Tx, invoiceId: string): Promise<InvoiceView> {
  const r = await tx.query<{ id: string; number: string; issue_date: string; currency: string; subtotal: string; tax: string; total: string; paid: string; status: "issued" | "paid"; journal_entry_id: string }>(
    `SELECT id, number, to_char(issue_date, 'YYYY-MM-DD') AS issue_date, currency, subtotal, tax, total, paid, status, journal_entry_id
       FROM invoices WHERE id = $1`,
    [invoiceId],
  );
  const i = r.rows[0];
  if (!i) throw notFound("invoice");
  return {
    id: i.id,
    number: i.number,
    issueDate: i.issue_date,
    currency: i.currency,
    subtotal: toMinor(i.subtotal),
    tax: toMinor(i.tax),
    total: toMinor(i.total),
    paid: toMinor(i.paid),
    status: i.status,
    journalEntryId: i.journal_entry_id,
  };
}

export const paymentSchema = z.object({
  invoiceId: z.uuid(),
  amount: z.number().int().positive(),
  method: z.enum(["cash", "card", "transfer"]),
  /** Send the same key again (e.g. after a timeout) and the payment is not recorded twice. */
  idempotencyKey: z.string().min(8).max(100).optional(),
});

export async function recordPayment(
  tx: Tx,
  ctx: Ctx,
  input: z.input<typeof paymentSchema>,
): Promise<{ paymentId: string; invoice: InvoiceView }> {
  const d = paymentSchema.parse(input);

  const hash = requestHash({ invoiceId: d.invoiceId, amount: d.amount, method: d.method });
  if (d.idempotencyKey) {
    await lockKey(tx, "payment", d.idempotencyKey);
    const prior = await tx.query<{ id: string; invoice_id: string; request_hash: string | null }>(
      "SELECT id, invoice_id, request_hash FROM payments WHERE idempotency_key = $1",
      [d.idempotencyKey],
    );
    if (prior.rows[0]) {
      assertSameRequest(prior.rows[0].request_hash, hash);
      return { paymentId: prior.rows[0].id, invoice: await getInvoice(tx, prior.rows[0].invoice_id) };
    }
  }

  const r = await tx.query<{ branch_id: string; total: string; paid: string; number: string }>(
    "SELECT branch_id, total, paid, number FROM invoices WHERE id = $1 FOR UPDATE",
    [d.invoiceId],
  );
  const inv = r.rows[0];
  if (!inv) throw notFound("invoice");
  requirePermission(ctx.access, "payment.collect", inv.branch_id);
  const due = toMinor(inv.total) - toMinor(inv.paid);
  if (due <= 0) throw new AppError(409, "already_paid", "this invoice is fully paid");
  if (d.amount > due) throw invalid(`amount is more than what is due (${due})`);

  const { timezone } = await orgSettings(tx);
  const p = await tx.query<{ id: string }>(
    `INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, idempotency_key, created_by, request_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ctx.orgId, inv.branch_id, d.invoiceId, d.amount, d.method, d.idempotencyKey ?? null, ctx.userId, d.idempotencyKey ? hash : null],
  );
  const paymentId = p.rows[0]!.id;

  const entryId = await postSystemEntry(tx, ctx, {
    date: localDate(new Date(), timezone),
    branchId: inv.branch_id,
    memo: `تحصيل ${inv.number}`,
    sourceType: "payment",
    sourceId: paymentId,
    lines: [
      { accountCode: d.method === "cash" ? ACCOUNT.cash : ACCOUNT.bank, debit: d.amount },
      { accountCode: ACCOUNT.receivable, credit: d.amount },
    ],
  });
  await tx.query("UPDATE payments SET journal_entry_id = $2 WHERE id = $1", [paymentId, entryId]);
  await tx.query(
    `UPDATE invoices SET paid = paid + $2, status = CASE WHEN paid + $2 = total THEN 'paid' ELSE 'issued' END
      WHERE id = $1`,
    [d.invoiceId, d.amount],
  );
  await audit(tx, ctx, "payment.record", "payment", paymentId, { invoiceId: d.invoiceId, amount: d.amount, method: d.method });
  return { paymentId, invoice: await getInvoice(tx, d.invoiceId) };
}
