// Money is whole piasters (bigint in Postgres). pg returns bigint as a string,
// so read it with toMinor(). Amounts in this app stay far below 2^53.

export function toMinor(v: string | number | bigint | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error(`amount out of range: ${v}`);
  return n;
}

/** Tax on an amount, rounded half up to the nearest piaster. rateBp: 1400 = 14%. */
export function taxOf(amount: number, rateBp: number): number {
  return Math.floor((amount * rateBp + 5000) / 10000);
}
