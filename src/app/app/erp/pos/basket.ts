// The cashier's basket goes back to the page in the address when a sale fails or a customer is added
// on the way, so nothing the seller chose is lost (Phase 4, 2026-11-13: «الفورم بيتمسح بعد الخطأ» and
// «عميل جديد بيمسح السلة»). Only the sale form's own fields travel: item ids, quantities, discounts,
// the chosen customer and the payment method, each cut to a short length. Nothing is trusted: the sale
// checks everything again, and an item or customer the person may not use is simply not offered.

/** The most lines one cashier sale can carry (the form starts with one and adds on request). */
export const BASKET_ROWS = 12;

export interface BasketLine { item: string; qty: string; disc: string }
export interface Basket { session: string; lines: BasketLine[]; customer: string; method: "cash" | "card" }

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
  if (cut(f.get("method"), 8) === "card") q.set("method", "card");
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
    method: one("method", 8) === "card" ? "card" : "cash",
  };
}
