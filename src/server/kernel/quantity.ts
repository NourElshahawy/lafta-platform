// Quantities. Stock, purchase, sale and invoice quantities are numeric(14,3)
// in Postgres (pg returns them as numbers here, see db.ts), so 2.5 m of cable
// is stored exactly. An item allows as many decimals as its qty_decimals
// (0 = whole units only, the default; at most 3). The 3-decimal limit is a
// temporary technical value until the decimals per unit are decided.
//
// Money never goes through floating point: a quantity is turned into whole
// thousandths ("milli") first and the amount is computed with BigInt, then
// rounded half up to the piaster.
import { AppError } from "./errors";

export const QTY_DECIMALS_MAX = 3;
const SCALE = 1000;

/** The quantity in whole thousandths. Refuses more than 3 decimals or a non-number. */
export function toMilli(qty: number): number {
  if (typeof qty !== "number" || !Number.isFinite(qty)) throw badQty("the quantity is not a number");
  const m = Math.round(qty * SCALE);
  if (Math.abs(m - qty * SCALE) > 1e-6 * Math.max(1, Math.abs(qty))) throw badQty("a quantity can have at most 3 decimals");
  if (!Number.isSafeInteger(m)) throw badQty("the quantity is too large");
  return m;
}

export const fromMilli = (m: number): number => m / SCALE;

/** a + b and a − b without floating point drift (0.1 + 0.2 is 0.3). */
export const qtyAdd = (a: number, b: number): number => fromMilli(toMilli(a) + toMilli(b));
export const qtySub = (a: number, b: number): number => fromMilli(toMilli(a) - toMilli(b));
/** −1, 0 or 1. */
export const qtyCmp = (a: number, b: number): number => Math.sign(toMilli(a) - toMilli(b));

function badQty(message: string) {
  return new AppError(400, "bad_quantity", message);
}

/** Refuses a quantity that is not positive or has more decimals than the item allows. */
export function assertQty(qty: number, decimals: number, opts: { allowZero?: boolean } = {}): void {
  const m = toMilli(qty);
  if (m < 0 || (m === 0 && !opts.allowZero)) throw badQty("the quantity must be more than zero");
  const step = 10 ** (QTY_DECIMALS_MAX - Math.min(Math.max(decimals, 0), QTY_DECIMALS_MAX));
  if (m % step !== 0) {
    throw badQty(decimals === 0 ? "this item is sold in whole units only" : `this item allows at most ${decimals} decimals`);
  }
}

const roundDiv = (n: bigint, d: bigint): bigint => {
  // Half up, for n >= 0 and d > 0.
  return (2n * n + d) / (2n * d);
};

/** qty × unit price in piasters, rounded half up. 2.5 m at 1,250 piasters is 3,125. */
export function lineAmount(qty: number, unitPrice: number): number {
  const m = toMilli(qty);
  if (m < 0 || unitPrice < 0) throw new Error("lineAmount takes a quantity and a price of zero or more");
  return Number(roundDiv(BigInt(m) * BigInt(unitPrice), BigInt(SCALE)));
}

/** value × part / whole, rounded half up: the cost of taking `part` out of `whole` worth `value`. */
export function shareOf(value: number, part: number, whole: number): number {
  const p = toMilli(part);
  const w = toMilli(whole);
  if (w <= 0 || p < 0 || value < 0) throw new Error("shareOf takes a positive whole");
  if (p === w) return value;
  return Number(roundDiv(BigInt(value) * BigInt(p), BigInt(w)));
}
