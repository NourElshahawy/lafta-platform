// The authorization point of an operation (review of 6e4ab65, BLOCK: a right taken away while an
// operation waited for a lock was still used by it).
//
// THE RULE. An operation that moves money or stock, or decides or runs a manager's approval, calls
// authorize(tx, ctx) BEFORE its first lock and before its first permission check. authorize():
//   1. takes this company's access lock in SHARED mode (pg_advisory_xact_lock_shared), held until
//      the transaction ends;
//   2. then reads the member's access again (and that the membership is still active) and puts it
//      in ctx.access, which every check after it reads.
// Every change of access (a role given or taken, a permission exception, a membership ended, a
// product switched off) takes the same lock in EXCLUSIVE mode: in the database, by a trigger on
// each table access is read from (migration 0047), whoever writes it.
//
// WHAT IT GUARANTEES. Shared and exclusive exclude each other, so a change of access and an
// operation past its authorization point never overlap:
//   - a change waits until every operation already authorized has committed or rolled back; those
//     operations are ordered BEFORE the change and their rights were valid when they were checked;
//   - an operation that reaches its point while a change is waiting or running waits for it, then
//     reads the new access (each statement in READ COMMITTED sees what committed before it), and
//     is refused if the right is gone.
// So whatever an operation waits for after its point (the till shift, the stock, the number counter,
// another approval), no change of access can commit in between: no operation commits on a right
// whose removal committed before it. This is the same for a manager's rights read by an approval:
// they are read after the point too (modules/approvals).
//
// DEADLOCKS. The access lock is the FIRST lock of the transaction (kernel/lock-order.ts checks it),
// and a change of access takes nothing an operation holds, so no cycle goes through it.
//
// LIMITS. A permission exception that expires by time (expires_at) is not a write: it counts as
// gone from the moment of the point that reads it. A change of access waits for the authorized
// operations of its company (normally milliseconds; as long as the longest of them in the worst
// case), and new operations of that company wait behind a waiting change. Reads and screens do not
// call authorize(): what they show is advisory, the operation decides.
import type { Ctx, Tx } from "./db";
import { currentAccess } from "./access";
import { authorizedHere, lockOrder } from "./lock-order";

const done = new WeakSet<Ctx>();

export async function authorize(tx: Tx, ctx: Ctx): Promise<void> {
  if (done.has(ctx)) return; // once per transaction: the lock is held and the access already read under it
  lockOrder(tx, "access", ctx.orgId);
  await tx.query("SELECT pg_advisory_xact_lock_shared(app_access_lock_key(app_current_org()))");
  ctx.access = await currentAccess(tx, ctx.userId);
  done.add(ctx);
  authorizedHere();
}
