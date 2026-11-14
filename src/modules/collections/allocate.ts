// How a customer's payment is SUGGESTED across what they owe (ERP phase 2, slice B). Pure: no
// database and no server code, so the screen and the server compute the same suggestion.
//
// CONFIRMED order (PH2-COL-ALLOC-02, PH2-COL-DUE-FALLBACK-03): the invoice due first; an invoice
// with no due date counts as due on its issue date; equal due dates go by the earlier issue date.
// The last tie-break, the invoice number then its id, is a technical detail (PROPOSED) that only
// makes the order the same every time. It is a suggestion: a person may change it before
// confirming, and the server judges what was confirmed, not what was suggested.

export interface OpenInvoice {
  id: string;
  number: string;
  /** YYYY-MM-DD */
  issueDate: string;
  /** YYYY-MM-DD, or null when no date was agreed. */
  dueDate: string | null;
  total: number;
  paid: number;
  /** total − paid, in piasters; always above zero for an open invoice. */
  due: number;
}

/** The day an invoice counts as due when ordering: its own due date, or its issue date when it has none. */
export const effectiveDue = (i: Pick<OpenInvoice, "issueDate" | "dueDate">): string => i.dueDate ?? i.issueDate;

/** Due first, then issued first, then a fixed order. Returns a new list. */
export function collectionOrder<T extends OpenInvoice>(invoices: readonly T[]): T[] {
  // Plain character order, not the reader's language: the same list gives the same order on every machine.
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  return [...invoices].sort((a, b) =>
    cmp(effectiveDue(a), effectiveDue(b)) || cmp(a.issueDate, b.issueDate) || cmp(a.number, b.number) || cmp(a.id, b.id));
}

export interface Allocation { invoiceId: string; amount: number }

/**
 * The suggested split of `amount` (piasters): each invoice in order takes what it is owed until
 * the amount runs out. `excess` is what is left when the amount is more than everything owed;
 * it is never put on an invoice.
 */
export function suggestAllocation(invoices: readonly OpenInvoice[], amount: number): { allocations: Allocation[]; excess: number } {
  let left = Number.isSafeInteger(amount) && amount > 0 ? amount : 0;
  const allocations: Allocation[] = [];
  for (const i of collectionOrder(invoices)) {
    if (left <= 0) break;
    const take = Math.min(left, i.due);
    if (take > 0) { allocations.push({ invoiceId: i.id, amount: take }); left -= take; }
  }
  return { allocations, excess: left };
}
