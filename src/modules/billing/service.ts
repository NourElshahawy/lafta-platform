// Invoices and payments. Each one writes its journal entry in the same
// transaction, so an invoice without its entry (or the reverse) cannot exist.
import { authorize } from "@/server/kernel/authorize";
import { assertSameRequest, lockKey, requestHash } from "@/server/kernel/idempotency";
import { createdHere, lockOrder } from "@/server/kernel/lock-order";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { can, canOrApproved, requirePermission, type OneOffGrant } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, forbidden, invalid, notFound } from "@/server/kernel/errors";
import { taxOf, toMinor } from "@/server/kernel/money";
import { localDate } from "@/server/kernel/time";
import { lineAmount } from "@/server/kernel/quantity";
import { docParties, type DocLine, type DocSnapshot, type DocumentView } from "@/server/kernel/document";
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
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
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

  const snapshot = await invoiceSnapshot(tx, {
    number, issueDate, branchId: booking.branch_id, customerId: booking.customer_id, source: null,
    lines: [{ description: booking.service, sku: null, unit: null, qty: 1, unitPrice: subtotal, discount: 0, taxBp: booking.tax_bp, tax, total }],
  });
  const inv = await tx.query<{ id: string }>(
    `INSERT INTO invoices (org_id, branch_id, number, year, seq, customer_id, booking_id, issue_date, currency, subtotal, tax, total, created_by, snapshot)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
    [ctx.orgId, booking.branch_id, number, year, seq, booking.customer_id, bookingId, issueDate, currency, subtotal, tax, total, ctx.userId, JSON.stringify(snapshot)],
  );
  const invoiceId = inv.rows[0]!.id;
  createdHere(tx, "invoice", invoiceId); // this transaction's own row: locking it later is not contended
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
  sku?: string | null;
  unit?: string | null;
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
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "invoice.issue", so.branchId);
  if (so.lines.length === 0) throw invalid("an invoice needs at least one line");
  const existing = await tx.query("SELECT 1 FROM invoices WHERE sales_order_id = $1", [so.salesOrderId]);
  if (existing.rowCount) throw new AppError(409, "already_invoiced", "this order already has an invoice");

  const { timezone, currency } = await orgSettings(tx);
  const issueDate = localDate(new Date(), timezone);
  const year = Number(issueDate.slice(0, 4));
  const { seq, number } = await nextInvoiceNumber(tx, ctx.orgId, year);

  const priced = so.lines.map((l) => {
    const sub = lineAmount(l.quantity, l.unitPrice);
    return { ...l, sub, tax: taxOf(sub, l.taxBp) };
  });
  const subtotal = priced.reduce((s, l) => s + l.sub, 0);
  const tax = priced.reduce((s, l) => s + l.tax, 0);
  const total = subtotal + tax;

  const snapshot = await invoiceSnapshot(tx, {
    number, issueDate, branchId: so.branchId, customerId: so.customerId, source: so.orderNumber,
    lines: priced.map((l) => ({
      description: l.description, sku: l.sku ?? null, unit: l.unit ?? null, qty: l.quantity, unitPrice: l.unitPrice, discount: 0,
      taxBp: l.taxBp, tax: l.tax, total: l.sub + l.tax,
    })),
  });
  const inv = await tx.query<{ id: string }>(
    `INSERT INTO invoices (org_id, branch_id, number, year, seq, customer_id, sales_order_id, issue_date, currency, subtotal, tax, total, status, created_by, snapshot)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, CASE WHEN $12::bigint = 0 THEN 'paid' ELSE 'issued' END, $13, $14) RETURNING id`,
    [ctx.orgId, so.branchId, number, year, seq, so.customerId, so.salesOrderId, issueDate, currency, subtotal, tax, total, ctx.userId, JSON.stringify(snapshot)],
  );
  const invoiceId = inv.rows[0]!.id;
  createdHere(tx, "invoice", invoiceId); // this transaction's own row: locking it later is not contended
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

/**
 * The invoice of a cashier sale made on credit: what the customer owes for it (ERP phase 2, slice A).
 *
 * It records the debt and nothing else. The sale's own journal entry already debited the
 * receivable and credited revenue (pos.sell), so this posts NO entry: revenue is recognized once.
 * The invoice points at that entry. Whoever may sell on credit may create it: the caller has
 * checked sale.credit, and invoice.issue (issuing invoices for bookings and orders) is not asked.
 * Payments are separate records (recordPayment), each with its own permission.
 */
export async function openInvoiceForPosSale(
  tx: Tx,
  ctx: Ctx,
  sale: {
    posSaleId: string; saleNumber: string; branchId: string; customerId: string; issueDate: string; dueDate: string | null;
    journalEntryId: string | null; lines: DocLine[]; subtotal: number; discount: number; tax: number; total: number;
  },
): Promise<InvoiceView> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  if (sale.total <= 0) throw invalid("nothing is owed on a sale of zero");
  if (sale.dueDate !== null && sale.dueDate < sale.issueDate) throw invalid("the due date cannot be before the sale");
  const { currency } = await orgSettings(tx);
  const year = Number(sale.issueDate.slice(0, 4));
  const { seq, number } = await nextInvoiceNumber(tx, ctx.orgId, year);
  const now = (await tx.query<{ t: Date }>("SELECT now() AS t")).rows[0]!.t;
  const snapshot: DocSnapshot = {
    version: 1, kind: "invoice", number, issuedAt: now.toISOString(), date: sale.issueDate,
    ...(await docParties(tx, sale.branchId, sale.customerId)),
    method: null, source: sale.saleNumber, sourceLabel: "إيصال بيع", lines: sale.lines,
    subtotal: sale.subtotal, discount: sale.discount, tax: sale.tax, total: sale.total,
  };
  // The invoice's subtotal is what was sold after the discount (its table keeps total = subtotal + tax).
  const net = sale.subtotal - sale.discount;
  const inv = await tx.query<{ id: string }>(
    `INSERT INTO invoices (org_id, branch_id, number, year, seq, customer_id, pos_sale_id, issue_date, due_date, currency, subtotal, tax, total, journal_entry_id, created_by, snapshot)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
    [ctx.orgId, sale.branchId, number, year, seq, sale.customerId, sale.posSaleId, sale.issueDate, sale.dueDate, currency, net, sale.tax, sale.total, sale.journalEntryId, ctx.userId, JSON.stringify(snapshot)],
  );
  const invoiceId = inv.rows[0]!.id;
  createdHere(tx, "invoice", invoiceId); // this transaction's own row: locking it later is not contended
  for (const l of sale.lines) {
    await tx.query(
      `INSERT INTO invoice_lines (org_id, invoice_id, description, quantity, unit_price, tax_bp, subtotal, tax)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [ctx.orgId, invoiceId, l.description, l.qty, l.unitPrice, l.taxBp, l.total - l.tax, l.tax],
    );
  }
  await audit(tx, ctx, "invoice.issue", "invoice", invoiceId, { number, total: sale.total, posSaleId: sale.posSaleId, dueDate: sale.dueDate });
  return getInvoice(tx, invoiceId);
}

/**
 * Puts part of a customer's purchase credit on an invoice: Dr رصيد مشتريات للعملاء / Cr العملاء.
 * No money is received. The caller holds the credit lock, has checked who may do it
 * (payment.collect) and records the use of the credit with the entry returned here.
 */
export async function settleInvoiceFromCredit(
  tx: Tx, ctx: Ctx, m: { invoiceId: string; amount: number; date: string; memo: string },
): Promise<{ paymentId: string; journalEntryId: string }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  if (!Number.isSafeInteger(m.amount) || m.amount <= 0) throw invalid("the credit used must be above zero");
  lockOrder(tx, "invoice", m.invoiceId);
  const r = await tx.query<{ branch_id: string; total: string; paid: string }>("SELECT branch_id, total, paid FROM invoices WHERE id = $1 FOR UPDATE", [m.invoiceId]);
  const inv = r.rows[0];
  if (!inv) throw notFound("invoice");
  if (m.amount > toMinor(inv.total) - toMinor(inv.paid)) throw invalid("the credit is more than what is due");
  const p = await tx.query<{ id: string }>(
    "INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, created_by) VALUES ($1, $2, $3, $4, 'customer_credit', $5) RETURNING id",
    [ctx.orgId, inv.branch_id, m.invoiceId, m.amount, ctx.userId],
  );
  const paymentId = p.rows[0]!.id;
  const journalEntryId = await postSystemEntry(tx, ctx, {
    date: m.date, branchId: inv.branch_id, memo: m.memo, sourceType: "payment", sourceId: paymentId,
    lines: [{ accountCode: ACCOUNT.customerCredit, debit: m.amount }, { accountCode: ACCOUNT.receivable, credit: m.amount }],
  });
  await tx.query("UPDATE payments SET journal_entry_id = $2 WHERE id = $1", [paymentId, journalEntryId]);
  await tx.query("UPDATE invoices SET paid = paid + $2, status = CASE WHEN paid + $2 = total THEN 'paid' ELSE 'issued' END WHERE id = $1", [m.invoiceId, m.amount]);
  return { paymentId, journalEntryId };
}

/**
 * How an invoice was settled, by what really happened. `invoices.paid` is everything that
 * lowered the debt; only part of it may be money. Screens and printed pages show these apart and
 * never call a credit note or purchase credit «paid» or «collected».
 */
export interface InvoiceSettlement {
  /** Money that came in, as it was collected: cash, card and transfer. Money given back later is NOT taken off here. */
  received: number;
  /** Settled from the customer's purchase credit (no money came in for it now). */
  fromCredit: number;
  /** Settled by credit notes: returns and corrections (no money). */
  creditNotes: number;
  /** Money that really went back to the customer, by a return's refund or a correction: cash out of a drawer plus transfers. */
  givenBack: number;
  /** Of givenBack: cash paid out of a till's drawer. */
  givenBackCash: number;
  /** Of givenBack: by bank transfer (and, before refunds followed the way of paying, anything recorded as card). */
  givenBackBank: number;
  /** Money collected that the customer chose to leave as purchase credit instead of taking it back. Not a refund: no money left. */
  keptAsCredit: number;
  /** Purchase credit that had been used on the invoice and went back to the customer as purchase credit. Never money. */
  creditReturned: number;
  /** Still owed to the customer by posted returns of this invoice: neither paid back nor kept as credit yet. */
  owedBack: number;
  /** received − givenBack: the cash and bank money of this invoice still with the shop. */
  netRetained: number;
}

/**
 * How each invoice stands, from the posted records themselves, in one query (the sales list
 * shows many):
 *   the invoice's settlement rows (`payments`; rows of a reversed receipt do not count):
 *     `received` + `fromCredit` + `creditNotes` is `invoices.paid`;
 *   what went back, from the parts kept against each collection (`invoice_adjustment_refunds`
 *     for corrections, `return_refund_parts` for returns), by the way each part went back; and
 *     for documents older than those tables, their own single method;
 *   what posted returns still owe the customer (`return_documents`).
 * A credit note, purchase credit used, and purchase credit going back are never counted as money
 * received or refunded. Each record is read once: a part belongs to one refund or correction.
 */
export async function invoiceSettlements(tx: Tx, invoiceIds: string[]): Promise<Map<string, InvoiceSettlement>> {
  const out = new Map<string, InvoiceSettlement>();
  if (invoiceIds.length === 0) return out;
  const r = await tx.query<{ id: string; received: string; from_credit: string; notes: string; cash: string; bank: string; kept: string; credit_back: string; owed: string }>(
    `SELECT i.id,
            COALESCE(y.received, 0) AS received, COALESCE(y.from_credit, 0) AS from_credit, COALESCE(y.notes, 0) AS notes,
            COALESCE(b.cash, 0) + COALESCE(o.cash, 0) + COALESCE(rp.cash, 0) + COALESCE(ro.cash, 0) AS cash,
            COALESCE(b.bank, 0) + COALESCE(o.bank, 0) + COALESCE(rp.bank, 0) + COALESCE(ro.bank, 0) AS bank,
            COALESCE(b.kept, 0) + COALESCE(o.kept, 0) + COALESCE(rp.kept, 0) + COALESCE(ro.kept, 0) AS kept,
            COALESCE(b.credit_back, 0) + COALESCE(rp.credit_back, 0) AS credit_back,
            COALESCE(rd.owed, 0) AS owed
       FROM unnest($1::uuid[]) AS i(id)
       LEFT JOIN LATERAL (
         SELECT sum(amount) FILTER (WHERE method IN ('cash', 'card', 'transfer')) AS received,
                sum(amount) FILTER (WHERE method = 'customer_credit') AS from_credit,
                sum(amount) FILTER (WHERE method NOT IN ('cash', 'card', 'transfer', 'customer_credit')) AS notes
           FROM payments WHERE invoice_id = i.id AND reversal_id IS NULL) y ON true
       LEFT JOIN LATERAL (
         -- corrections: each part, by the way it went back
         SELECT sum(f.amount) FILTER (WHERE f.back_as = 'cash') AS cash, sum(f.amount) FILTER (WHERE f.back_as = 'transfer') AS bank,
                sum(f.amount) FILTER (WHERE f.back_as = 'customer_credit' AND f.method <> 'customer_credit') AS kept,
                sum(f.amount) FILTER (WHERE f.method = 'customer_credit') AS credit_back
           FROM invoice_adjustment_refunds f JOIN invoice_adjustments j ON j.id = f.adjustment_id WHERE j.invoice_id = i.id) b ON true
       LEFT JOIN LATERAL (
         -- corrections made before parts were kept (migration 0040): the single way chosen then
         SELECT sum(j.total - j.settled) FILTER (WHERE j.back_as = 'cash') AS cash, sum(j.total - j.settled) FILTER (WHERE j.back_as = 'transfer') AS bank,
                sum(j.total - j.settled) FILTER (WHERE j.back_as = 'customer_credit') AS kept
           FROM invoice_adjustments j WHERE j.invoice_id = i.id AND j.total > j.settled
            AND NOT EXISTS (SELECT 1 FROM invoice_adjustment_refunds f WHERE f.adjustment_id = j.id)) o ON true
       LEFT JOIN LATERAL (
         -- returns: each part of a refund, or of a purchase credit the customer chose, by the way it went back
         SELECT sum(f.amount) FILTER (WHERE f.back_as = 'cash') AS cash, sum(f.amount) FILTER (WHERE f.back_as = 'transfer') AS bank,
                sum(f.amount) FILTER (WHERE f.back_as = 'customer_credit' AND f.method <> 'customer_credit') AS kept,
                sum(f.amount) FILTER (WHERE f.method = 'customer_credit') AS credit_back
           FROM return_refund_parts f JOIN return_documents d ON d.id = f.return_id WHERE d.invoice_id = i.id AND d.kind <> 'supplier') rp ON true
       LEFT JOIN LATERAL (
         -- returns settled before parts were kept (migration 0041): the refund rows' own method, and the credit the return carries
         SELECT sum((SELECT COALESCE(sum(f.amount), 0) FROM refunds f WHERE f.return_id = d.id AND f.method = 'cash')) AS cash,
                sum((SELECT COALESCE(sum(f.amount), 0) FROM refunds f WHERE f.return_id = d.id AND f.method IN ('card', 'transfer'))) AS bank,
                sum(d.credited) AS kept
           FROM return_documents d WHERE d.invoice_id = i.id AND d.kind <> 'supplier'
            AND NOT EXISTS (SELECT 1 FROM return_refund_parts f WHERE f.return_id = d.id)) ro ON true
       LEFT JOIN LATERAL (
         SELECT sum(d.total - d.settled - d.refunded - d.credited) AS owed
           FROM return_documents d WHERE d.invoice_id = i.id AND d.kind <> 'supplier' AND d.status = 'posted') rd ON true`,
    [invoiceIds],
  );
  for (const x of r.rows) {
    const received = toMinor(x.received), cash = toMinor(x.cash), bank = toMinor(x.bank);
    out.set(x.id, {
      received, fromCredit: toMinor(x.from_credit), creditNotes: toMinor(x.notes),
      givenBack: cash + bank, givenBackCash: cash, givenBackBank: bank,
      keptAsCredit: toMinor(x.kept), creditReturned: toMinor(x.credit_back), owedBack: toMinor(x.owed), netRetained: received - cash - bank,
    });
  }
  return out;
}

/** The same for one invoice. */
export async function invoiceSettlement(tx: Tx, invoiceId: string): Promise<InvoiceSettlement> {
  return (await invoiceSettlements(tx, [invoiceId])).get(invoiceId)!;
}

/** What a customer still owes on the invoice of a cashier sale, for the receipt page and the sales list. `paid` is everything settled; `settlement` says how. */
export interface SaleDebt { invoiceId: string; invoiceNumber: string; customerId: string; total: number; paid: number; due: number; dueDate: string | null; settlement: InvoiceSettlement }

async function invoiceSnapshot(
  tx: Tx,
  d: { number: string; issueDate: string; branchId: string; customerId: string; source: string | null; lines: DocLine[] },
): Promise<DocSnapshot> {
  const now = (await tx.query<{ t: Date }>("SELECT now() AS t")).rows[0]!.t;
  const subtotal = d.lines.reduce((a, l) => a + lineAmount(l.qty, l.unitPrice), 0);
  const tax = d.lines.reduce((a, l) => a + l.tax, 0);
  return {
    version: 1, kind: "invoice", number: d.number, issuedAt: now.toISOString(), date: d.issueDate,
    ...(await docParties(tx, d.branchId, d.customerId)),
    method: null, source: d.source, lines: d.lines, subtotal, discount: 0, tax, total: subtotal + tax,
  };
}

export interface InvoiceDocument extends DocumentView {
  /** Live state, not part of the printed copy: what was settled so far (`paid`), and how much of it was money. */
  paid: number;
  settlement: InvoiceSettlement;
  status: "issued" | "paid";
  /** Every settlement row, oldest first. `reversed`: a row of a receipt that was later reversed; it no longer counts. */
  payments: { amount: number; method: string; receivedAt: string; reversed: boolean }[];
  /** The sales order it was issued for, if any (returns start from it). */
  salesOrderId: string | null;
  /** Whose debt it is (collections start from the customer). */
  customerId: string;
}

/** May this person open invoices of this branch. */
/** Who may read the invoices of a branch (also used by search). */
export const INVOICE_READ_PERMISSIONS = ["invoice.issue", "payment.collect", "sales.manage", "journal.view", "reports.view"] as const;

function canSeeBranchInvoices(ctx: Ctx, branchId: string): boolean {
  return INVOICE_READ_PERMISSIONS.some((p) => can(ctx.access, p, branchId));
}

/**
 * An invoice as it was issued, for its view and print page. Invoices issued
 * before fixed copies were kept are rebuilt from their own lines and today's
 * names, and say so.
 */
export async function getInvoiceDocument(tx: Tx, ctx: Ctx, invoiceId: string): Promise<InvoiceDocument> {
  if (!z.uuid().safeParse(invoiceId).success) throw notFound("invoice");
  const r = await tx.query<{ id: string; branch_id: string; customer_id: string; number: string; issue_date: string; created_at: Date; subtotal: string; tax: string; total: string; paid: string; status: "issued" | "paid"; snapshot: DocSnapshot | null; sales_order_id: string | null }>(
    `SELECT id, branch_id, customer_id, sales_order_id, number, to_char(issue_date, 'YYYY-MM-DD') AS issue_date, created_at, subtotal, tax, total, paid, status, snapshot
       FROM invoices WHERE id = $1`,
    [invoiceId],
  );
  const i = r.rows[0];
  if (!i) throw notFound("invoice");
  if (!canSeeBranchInvoices(ctx, i.branch_id)) throw forbidden("invoice.issue");
  const pays = await tx.query<{ amount: string; method: string; received_at: Date; reversed: boolean }>(
    "SELECT amount, method, received_at, reversal_id IS NOT NULL AS reversed FROM payments WHERE invoice_id = $1 ORDER BY received_at",
    [invoiceId],
  );
  const live = {
    paid: toMinor(i.paid), status: i.status, salesOrderId: i.sales_order_id, customerId: i.customer_id,
    settlement: await invoiceSettlement(tx, invoiceId),
    payments: pays.rows.map((p) => ({ amount: toMinor(p.amount), method: p.method, receivedAt: p.received_at.toISOString(), reversed: p.reversed })),
  };
  if (i.snapshot) return { id: i.id, snapshot: i.snapshot, rebuilt: false, ...live };

  const ls = await tx.query<{ description: string; quantity: number; unit_price: string; tax_bp: number; subtotal: string; tax: string }>(
    "SELECT description, quantity, unit_price, tax_bp, subtotal, tax FROM invoice_lines WHERE invoice_id = $1 ORDER BY id",
    [invoiceId],
  );
  const parties = await docParties(tx, i.branch_id, i.customer_id);
  return {
    id: i.id, rebuilt: true, ...live,
    snapshot: {
      version: 1, kind: "invoice", number: i.number, issuedAt: i.created_at.toISOString(), date: i.issue_date, ...parties,
      method: null, source: null,
      lines: ls.rows.map((l) => ({
        description: l.description, sku: null, unit: null, qty: l.quantity, unitPrice: toMinor(l.unit_price), discount: 0,
        taxBp: l.tax_bp, tax: toMinor(l.tax), total: toMinor(l.subtotal) + toMinor(l.tax),
      })),
      subtotal: toMinor(i.subtotal), discount: 0, tax: toMinor(i.tax), total: toMinor(i.total),
    },
  };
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
  /** The till shift the money was taken in, and a manager's approval of this one operation (both set by server code, never read from a request). */
  at: { posSessionId?: string; grant?: OneOffGrant } = {},
): Promise<{ paymentId: string; invoice: InvoiceView }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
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

  // Who may collect, BEFORE the invoice is locked (an invoice's branch never changes): a member
  // without the right is refused at once and never waits behind other work on the invoice.
  const head = await tx.query<{ branch_id: string }>("SELECT branch_id FROM invoices WHERE id = $1", [d.invoiceId]);
  if (!head.rows[0]) throw notFound("invoice");
  if (!canOrApproved(ctx.access, "payment.collect", head.rows[0].branch_id, at.grant)) throw forbidden("payment.collect");
  lockOrder(tx, "invoice", d.invoiceId);
  const r = await tx.query<{ branch_id: string; total: string; paid: string; number: string }>(
    "SELECT branch_id, total, paid, number FROM invoices WHERE id = $1 FOR UPDATE",
    [d.invoiceId],
  );
  const inv = r.rows[0]!;
  const due = toMinor(inv.total) - toMinor(inv.paid);
  if (due <= 0) throw new AppError(409, "already_paid", "this invoice is fully paid");
  if (d.amount > due) throw invalid(`amount is more than what is due (${due})`);

  const { timezone } = await orgSettings(tx);
  const p = await tx.query<{ id: string }>(
    `INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, idempotency_key, created_by, request_hash, pos_session_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [ctx.orgId, inv.branch_id, d.invoiceId, d.amount, d.method, d.idempotencyKey ?? null, ctx.userId, d.idempotencyKey ? hash : null, at.posSessionId ?? null],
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
