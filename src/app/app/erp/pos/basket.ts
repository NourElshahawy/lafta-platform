// The cashier's basket goes back to the page in the address when a sale fails or a customer is added
// on the way, so nothing the seller chose is lost (Phase 4, 2026-11-13: «الفورم بيتمسح بعد الخطأ» and
// «عميل جديد بيمسح السلة»). Only the sale form's own fields travel: item ids, quantities, discounts,
// the chosen customer and the payment method, each cut to a short length. Nothing is trusted: the sale
// checks everything again, and an item or customer the person may not use is simply not offered.

/** The most lines one cashier sale can carry (the form starts with one and adds on request). */
export const BASKET_ROWS = 12;

export interface BasketLine { item: string; qty: string; disc: string }
export interface Basket {
  session: string; lines: BasketLine[]; customer: string; method: "cash" | "card" | "credit";
  /** A sale on credit: what is paid now, how, and the due date, as typed. */
  paidNow: string; paidMethod: "cash" | "card"; dueDate: string;
  /** The part of the customer's purchase credit asked for, as typed. */
  useCredit: string;
  /** The saved draft this form is continuing, and the revision it started from (pos/drafts.ts). Empty for a new sale. */
  draft: string; rev: string;
}

const cut = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const ID = 64; // a uuid is 36 characters
const NUM = 20;

/** The address part that brings the basket of this sale form back, plus a flash message. */
export function basketQuery(f: FormData, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  const session = cut(f.get("sessionId"), ID);
  if (session) q.set("session", session);
  for (let i = 0; i < BASKET_ROWS; i++) {
    const item = cut(f.get(`item_${i}`), ID);
    if (!item) continue;
    q.set(`item_${i}`, item);
    const qty = cut(f.get(`qty_${i}`), NUM);
    if (qty) q.set(`qty_${i}`, qty);
    const disc = cut(f.get(`disc_${i}`), NUM);
    if (disc) q.set(`disc_${i}`, disc);
  }
  const customer = cut(f.get("customerId"), ID);
  if (customer) q.set("customer", customer);
  const method = cut(f.get("method"), 8);
  if (method === "card" || method === "credit") q.set("method", method);
  if (method === "credit") {
    const paid = cut(f.get("paidNow"), NUM);
    if (paid) q.set("paid", paid);
    if (cut(f.get("paidMethod"), 8) === "card") q.set("paidMethod", "card");
    const due = cut(f.get("dueDate"), 10);
    if (due) q.set("due", due);
  }
  const useCredit = cut(f.get("useCredit"), NUM);
  if (useCredit) q.set("credit", useCredit);
  const draft = cut(f.get("draftId"), ID);
  if (draft) { q.set("draft", draft); q.set("rev", cut(f.get("draftRevision"), 8)); }
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  return q.toString();
}

/** The basket as the page reads it back from its address. */
export function basketFrom(sp: Record<string, string | string[] | undefined>): Basket {
  const one = (k: string, max: number) => cut(Array.isArray(sp[k]) ? sp[k]![0] : sp[k], max);
  return {
    session: one("session", ID),
    lines: Array.from({ length: BASKET_ROWS }, (_, i) => ({ item: one(`item_${i}`, ID), qty: one(`qty_${i}`, NUM), disc: one(`disc_${i}`, NUM) })),
    customer: one("customer", ID),
    method: one("method", 8) === "card" ? "card" : one("method", 8) === "credit" ? "credit" : "cash",
    paidNow: one("paid", NUM), paidMethod: one("paidMethod", 8) === "card" ? "card" : "cash", dueDate: one("due", 10),
    useCredit: one("credit", NUM),
    draft: one("draft", ID), rev: one("rev", 8),
  };
}

/** The address part that fills the sale form again from a saved draft (the sale exactly as it was prepared). */
export function basketQueryFromSale(sale: {
  sessionId?: string; method?: string; customerId?: string | null; paidNow?: number; paidMethod?: string; dueDate?: string | null; useCredit?: number;
  lines?: { itemId: string; qty: number; discount?: number }[];
}, extra: Record<string, string> = {}): string {
  const f = new FormData();
  const pounds = (p?: number) => (p && p > 0 ? (p % 100 === 0 ? String(p / 100) : (p / 100).toFixed(2)) : "");
  if (sale.sessionId) f.set("sessionId", sale.sessionId);
  (sale.lines ?? []).slice(0, BASKET_ROWS).forEach((l, i) => { f.set(`item_${i}`, l.itemId); f.set(`qty_${i}`, String(l.qty)); if (l.discount) f.set(`disc_${i}`, pounds(l.discount)); });
  if (sale.customerId) f.set("customerId", sale.customerId);
  f.set("method", sale.method ?? "cash");
  f.set("paidNow", pounds(sale.paidNow)); f.set("paidMethod", sale.paidMethod ?? "cash"); f.set("dueDate", sale.dueDate ?? ""); f.set("useCredit", pounds(sale.useCredit));
  return basketQuery(f, extra);
}
