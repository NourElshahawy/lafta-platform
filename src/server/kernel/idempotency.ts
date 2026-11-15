// Idempotency keys: the same request sent again (a retry after a timeout, a
// double tap, two at the same moment) is recorded once and every copy gets
// the first result back. The key is locked for the rest of the transaction,
// so a second copy waits for the first one to finish and then finds it.
// A key reused with different content is refused.
import { createHash } from "node:crypto";
import { levelOfScope, lockOrder } from "./lock-order";
import type { Tx } from "./db";
import { AppError } from "./errors";

/** Waits until no other transaction holds this key (scope keeps keys of different documents apart). */
export async function lockKey(tx: Tx, scope: string, key: string): Promise<void> {
  const level = levelOfScope(scope);
  if (level) lockOrder(tx, level, key); // the lock-order contract (kernel/lock-order.ts)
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

/**
 * Runs `work` once per key. The same key again (a double click, a retry, two
 * requests at the same moment) waits for the first one and gets its result
 * back; nothing is applied twice. The key and the result are written in the
 * same transaction as the work, so a failed attempt leaves no key behind and
 * can be tried again. Without a key the work simply runs: two requests
 * without a key are two operations, and are never guessed to be one.
 * `result` must be plain JSON.
 */
export async function once<T>(
  tx: Tx, who: { orgId: string; userId: string }, scope: string, key: string | undefined, payload: unknown, work: () => Promise<T>,
): Promise<T> {
  if (!key) return work();
  if (key.length < 8 || key.length > 100) throw new AppError(400, "invalid", "the idempotency key must be 8 to 100 characters");
  const hash = requestHash(payload);
  await lockKey(tx, scope, key);
  const prior = await tx.query<{ request_hash: string; result: T }>(
    "SELECT request_hash, result FROM operation_keys WHERE scope = $1 AND key = $2", [scope, key],
  );
  if (prior.rows[0]) {
    assertSameRequest(prior.rows[0].request_hash, hash);
    return prior.rows[0].result;
  }
  const result = await work();
  await tx.query(
    "INSERT INTO operation_keys (org_id, scope, key, request_hash, result, created_by) VALUES ($1, $2, $3, $4, $5, $6)",
    [who.orgId, scope, key, hash, JSON.stringify(result ?? null), who.userId],
  );
  return result;
}

/** Refuses a key that was first used for a different request. */
export function assertSameRequest(stored: string | null, hash: string): void {
  if (stored && stored !== hash) {
    throw new AppError(409, "idempotency_conflict", "this key was already used for a different request");
  }
}
