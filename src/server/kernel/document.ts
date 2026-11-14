// The fixed copy of a receipt or an invoice: what was printed on it when it
// was issued. A later change to an item, a branch or the company name does
// not change an old document. These are internal documents of the company,
// not official tax e-invoices (no claim of ETA compliance is made).
import type { Tx } from "./db";

export interface DocLine {
  description: string;
  sku: string | null;
  unit: string | null;
  qty: number;
  unitPrice: number;
  /** Discount on the whole line, before tax. */
  discount: number;
  taxBp: number;
  tax: number;
  /** qty × unitPrice − discount + tax */
  total: number;
}

export interface DocSnapshot {
  version: 1;
  kind: "pos_receipt" | "invoice" | "credit_note" | "debit_note";
  number: string;
  /** When it was issued (ISO instant) and the company's local date then. */
  issuedAt: string;
  date: string;
  timezone: string;
  currency: string;
  company: { name: string };
  branch: { name: string; address: string | null };
  customer: { name: string; phone: string | null } | null;
  /** Supplier returns (debit notes) only. */
  supplier?: { name: string } | null;
  /** Cashier receipts only. */
  register?: string;
  cashier?: string;
  /** cash, card, transfer; an invoice issued on credit has none; a cashier sale on credit says "credit". */
  method: string | null;
  /**
   * A sale on credit, as it stood when it was issued: what was received with it and when the
   * rest is due (null: no date was agreed). What was paid later is not part of the printed copy.
   */
  credit?: { paidAtIssue: number; paidMethod: string | null; dueAtIssue: number; dueDate: string | null };
  /** The part of the sale settled from the customer's purchase credit (no money changed hands for it). */
  creditApplied?: number;
  /** The customer's fixed discount applied to this sale, in basis points (it is inside each line's discount). */
  customerDiscountBp?: number;
  /** What the document was issued for, e.g. a sales order number. */
  source: string | null;
  /** What `source` is, e.g. "فاتورة" or "إيصال بيع"; defaults to a sales order. */
  sourceLabel?: string;
  /**
   * A credit note that is not a return of goods: `not_delivered` cancels an invoice issued by
   * mistake whose goods never left the shop; `value` reduces an invoice while the goods stay with
   * the customer (modules/billing/adjustments). Absent on a return's note.
   */
  noteKind?: "not_delivered" | "value";
  /** Credit and debit notes: why the goods came back, or why the invoice was corrected. */
  reason?: string;
  lines: DocLine[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
}

/** Company and branch as they are now, for a new snapshot. */
export async function docParties(
  tx: Tx, branchId: string, customerId: string | null,
): Promise<Pick<DocSnapshot, "company" | "branch" | "customer" | "timezone" | "currency">> {
  const o = await tx.query<{ name: string; timezone: string; currency: string }>(
    "SELECT name, timezone, currency FROM organizations WHERE id = app_current_org()",
  );
  const b = await tx.query<{ name: string; address: string | null }>("SELECT name, address FROM branches WHERE id = $1", [branchId]);
  let customer: DocSnapshot["customer"] = null;
  if (customerId) {
    const c = await tx.query<{ name: string; phone: string | null }>("SELECT name, phone FROM customers WHERE id = $1", [customerId]);
    if (c.rows[0]) customer = { name: c.rows[0].name, phone: c.rows[0].phone };
  }
  return {
    company: { name: o.rows[0]!.name },
    branch: { name: b.rows[0]?.name ?? "", address: b.rows[0]?.address ?? null },
    customer,
    timezone: o.rows[0]!.timezone,
    currency: o.rows[0]!.currency,
  };
}

/**
 * The logo at the head of a printed document. A document issued since identities are kept
 * (migration 0036) carries the logo version it was issued with, or none: `asIssued` is true and
 * a later change of the company's logo does not reach it. An older document has no record of
 * what it carried: it shows today's logo and `asIssued` is false, so its page can say so.
 */
export interface DocBrand { logo: string | null; asIssued: boolean }

const BRAND_TABLES = { pos_sale: "pos_sales", invoice: "invoices", return: "return_documents", receipt: "receipts", adjustment: "invoice_adjustments" } as const;

export async function documentBrand(tx: Tx, kind: keyof typeof BRAND_TABLES, id: string): Promise<DocBrand> {
  const r = await tx.query<{ identity_kept: boolean; logo: string | null }>(
    `SELECT d.identity_kept, l.logo FROM ${BRAND_TABLES[kind]} d LEFT JOIN company_logos l ON l.id = d.logo_id WHERE d.id = $1`, [id],
  );
  const d = r.rows[0];
  if (d?.identity_kept) return { logo: d.logo, asIssued: true };
  const now = await tx.query<{ logo: string | null }>("SELECT logo FROM organizations WHERE id = app_current_org()");
  return { logo: now.rows[0]?.logo ?? null, asIssued: false };
}

/** A document as a page shows it: the fixed copy, or (for old documents) one rebuilt from current names. */
export interface DocumentView {
  id: string;
  snapshot: DocSnapshot;
  /** true when the document was issued before fixed copies were kept. */
  rebuilt: boolean;
}
