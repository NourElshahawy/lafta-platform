// The decision point of a transaction (reviews of 6e4ab65 and 93c3b1d, BLOCK: rights taken away,
// rights and approvals expiring, and a manager losing members.manage, while a transaction waited).
//
// THE RULE: one decision point per transaction, for an operation AND for a change of access.
//   authorize(tx, ctx, mode) is the first thing such a transaction does, before any lock and any check:
//     1. LOCK: the company's access lock, SHARED to operate ("operate": anything that moves money or
//        stock, or asks for, decides or runs an approval), EXCLUSIVE to change access ("change":
//        giving or taking a role or a permission, an exception, suspending a member, switching a
//        product). Held until the transaction ends.
//     2. TIME: then the decision time is read from the clock (clock_timestamp(), not now(), which is
//        when the transaction began) and kept in the transaction (app.decision_at).
//     3. ACCESS: then the member's access is read at that time (an exception whose expires_at has
//        passed counts as gone; a suspended membership is refused) into ctx.access.
//   Every check after it reads ctx.access, and every expiry that decides access or an approval is
//   compared with app_decision_time() (approvals, held drafts; migration 0048).
//
// WHAT IT GUARANTEES, in PostgreSQL, in production:
//   - shared and exclusive exclude each other, so a change of access and an operation past its point
//     never overlap: the change waits for the operations already decided (they are ordered before
//     it); an operation that arrives while a change waits or runs waits for it and decides on the
//     new access. Likewise two changes of a company are one after the other, and each decides on the
//     grantor's access as the other left it: nobody writes a change after losing the right to.
//   - nothing that expired before the decision point counts, however long the wait for the lock.
//   - one lock order: the access lock is taken before any other lock of the transaction, and before
//     any row of an access table (a direct write takes it in a statement trigger before the
//     statement touches a row; migration 0048). No deadlock goes through it.
//   - a transaction decided to operate never changes access (the trigger refuses it): the shared
//     lock is never upgraded.
//
// THE DECISION TIME IS THE MOMENT OF THE DECISION. A right or an approval valid at the point and
// ending while the operation waits AFTER it (for a till shift, the stock) does not undo the decision,
// as a right taken away after the point is ordered after the operation. What ends before the point
// never counts.
//
// WAITING. The access lock is waited for at most LAFTA_ACCESS_WAIT_MS (default 5000 ms); past it the
// transaction stops with 503 access_busy and nothing written (the person tries again). A change
// waits for the operations decided before it (normally milliseconds; as long as the longest of them
// at worst), and new operations of that company wait behind a waiting change; the limit bounds both.
// Reads and screens do not take the point: what they show is advisory, the operation decides.
import type { Ctx, Tx } from "./db";
import { currentAccess } from "./access";
import { AppError } from "./errors";
import { authorizedHere, lockOrder } from "./lock-order";

export type DecisionMode = "operate" | "change";
const decided = new WeakMap<Ctx, DecisionMode>();

/** How long a transaction waits for the company's access lock, in ms. */
export function accessWaitMs(): number {
  const v = Number(process.env.LAFTA_ACCESS_WAIT_MS);
  return Number.isInteger(v) && v > 0 ? v : 5000;
}

export async function authorize(tx: Tx, ctx: Ctx, mode: DecisionMode = "operate"): Promise<void> {
  const already = decided.get(ctx);
  if (already === "change" || already === mode) return; // once per transaction: the exclusive lock covers operating too
  if (already === "operate") {
    // Shared, then exclusive, in two transactions at once, is a deadlock. Never upgrade.
    throw new AppError(409, "access_mode", "a transaction that operated on access may not change access");
  }
  lockOrder(tx, "access", ctx.orgId);
  const previous = (await tx.query<{ v: string }>("SELECT current_setting('lock_timeout') AS v")).rows[0]!.v;
  await tx.query("SELECT set_config('lock_timeout', $1, true)", [`${accessWaitMs()}ms`]);
  try {
    await tx.query(mode === "change"
      ? "SELECT pg_advisory_xact_lock(app_access_lock_key(app_current_org()))"
      : "SELECT pg_advisory_xact_lock_shared(app_access_lock_key(app_current_org()))");
  } catch (e) {
    if ((e as { code?: string }).code === "55P03") throw new AppError(503, "access_busy", "access is being changed in this company; try again in a moment");
    throw e;
  }
  await tx.query("SELECT set_config('lock_timeout', $1, true)", [previous]);
  // The decision time: the clock now, after the lock; and the mode, for the database's own guard.
  await tx.query("SELECT set_config('app.decision_at', clock_timestamp()::text, true), set_config('app.access_mode', $1, true)", [mode]);
  ctx.access = await currentAccess(tx, ctx.userId);
  decided.set(ctx, mode);
  authorizedHere();
}
