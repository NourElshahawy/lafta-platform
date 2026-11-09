// Idempotency keys: the same request sent again (a retry after a timeout, a
// double tap, two at the same moment) is recorded once and every copy gets
// the first result back. The key is locked for the rest of the transaction,
// so a second copy waits for the first one to finish and then finds it.
// A key reused with different content is refused.
import { createHash } from "node:crypto";
import type { Tx } from "./db";
import { AppError } from "./errors";

/** Waits until no other transaction holds this key (scope keeps keys of different documents apart). */
export async function lockKey(tx: Tx, scope: string, key: string): Promise<void> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended(app_current_org()::text || ':' || $1 || ':' || $2, 0))", [scope, key]);
}

/** A fingerprint of what the request asks for, with object keys in a fixed order. */
export function requestHash(payload: unknown): string {
  const stable = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(stable);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined)
        .map((k) => [k, stable((v as Record<string, unknown>)[k])]));
    }
    return v;
  };
  return createHash("sha256").update(JSON.stringify(stable(payload))).digest("hex");
}

/** Refuses a key that was first used for a different request. */
export function assertSameRequest(stored: string | null, hash: string): void {
  if (stored && stored !== hash) {
    throw new AppError(409, "idempotency_conflict", "this key was already used for a different request");
  }
}
