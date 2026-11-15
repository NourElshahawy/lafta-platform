// The lock-order contract (src/server/kernel/lock-order.ts) is executable: it throws on a lock taken
// out of order, it forgets nothing between two transactions of one pooled connection, and the
// opt-out for setup transactions is never used by application code.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createdHere, lockOrder, LockOrderError, resetLockOrder, setupTransaction } from "@/server/kernel/lock-order";
import { lockKey } from "@/server/kernel/idempotency";
import { withOrg, type Tx } from "@/server/kernel/db";
import { as, newOrg } from "./helpers";

const tx = () => ({}) as Tx; // the checker only keys on the transaction object
const thrown = (fn: () => void) => { try { fn(); return "ok"; } catch (e) { return e instanceof LockOrderError ? "lock_order" : String(e); } };

describe("the lock-order contract", () => {
  it("takes levels upward and keys of a level ascending; anything else throws, naming both locks", () => {
    const t = tx();
    expect(thrown(() => { lockOrder(t, "invoice", "a"); lockOrder(t, "shift", "s"); lockOrder(t, "credit", "c"); lockOrder(t, "funds", "1101"); lockOrder(t, "funds", "1102"); lockOrder(t, "stock", "x:w"); lockOrder(t, "number", "POS:2026"); })).toBe("ok");
    // the deadlock of the review of 8b4d83d: the bank, then the customer's credit
    const u = tx();
    lockOrder(u, "funds", "1102");
    expect(thrown(() => lockOrder(u, "credit", "c"))).toBe("lock_order");
    try { const w = tx(); lockOrder(w, "funds", "1102"); lockOrder(w, "credit", "c"); } catch (e) { expect(String((e as Error).message)).toMatch(/credit c taken after funds 1102/); }
    // keys of one level: ascending only; a held key may be taken again
    const v = tx();
    lockOrder(v, "stock", "b:w");
    expect(thrown(() => lockOrder(v, "stock", "a:w"))).toBe("lock_order");
    expect(thrown(() => lockOrder(v, "stock", "b:w"))).toBe("ok");
    // request keys and document numbers are not ordered within their level; a request key may come at any time
    const r = tx();
    lockOrder(r, "number", "POS:2026"); lockOrder(r, "number", "INV:2026");
    expect(thrown(() => lockOrder(r, "request", "payment:k1"))).toBe("ok");
    // a row this transaction created is not contended
    const n = tx();
    lockOrder(n, "number", "INV:2026"); createdHere(n, "invoice", "new-1");
    expect(thrown(() => lockOrder(n, "invoice", "new-1"))).toBe("ok");
    expect(thrown(() => lockOrder(n, "invoice", "old-1"))).toBe("lock_order");
    // a setup transaction is not checked; a reset forgets everything
    const s = tx();
    setupTransaction(s); lockOrder(s, "number", "PO:2026");
    expect(thrown(() => lockOrder(s, "stock", "x:w"))).toBe("ok");
    resetLockOrder(u);
    expect(thrown(() => lockOrder(u, "credit", "c"))).toBe("ok");
  });

  it("is checked for real transactions: lockKey reports its level, and a pooled connection starts each transaction holding nothing", async () => {
    const org = await newOrg("محل عقد الأقفال");
    expect(await as(org.owner, org.orgId, async (t) => { await lockKey(t, "funds", "1102"); return thrown(() => lockOrder(t, "credit", "x")); })).toBe("lock_order");
    // the same pooled connection, the next transaction: nothing is held
    for (let i = 0; i < 6; i++) {
      expect(await withOrg(org.owner.id, org.orgId, async (t) => { await lockKey(t, "customer_credit", "x"); await lockKey(t, "funds", "1102"); return "ok"; })).toBe("ok");
    }
  });

  it("the opt-out for setup transactions is used by tests and the demo seeder only, never by application code", () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = path.join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(f)) files.push(p); } };
    walk(path.resolve(__dirname, "../src"));
    const using = files.filter((f) => !f.endsWith(path.join("kernel", "lock-order.ts")) && /setupTransaction\(/.test(readFileSync(f, "utf8")));
    expect(using).toEqual([]);
  });
});
