// The lock-order contract (src/server/kernel/lock-order.ts) is executable: it throws on a lock taken
// out of order, it forgets nothing between two transactions of one pooled connection, and the
// opt-out for setup transactions is never used by application code.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createdHere, lockOrder, LockOrderError, resetLockOrder, setupTransaction } from "@/server/kernel/lock-order";
import { lockKey } from "@/server/kernel/idempotency";
import { withOrg, withUser, type Tx } from "@/server/kernel/db";
import { requirePermission } from "@/server/kernel/access";
import { authorize } from "@/server/kernel/authorize";
import { addTeamMember, as, newOrg } from "./helpers";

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
    expect(await as(org.owner, org.orgId, async (t, ctx) => { await authorize(t, ctx); requirePermission(ctx.access, "payment.collect"); await lockKey(t, "funds", "1102"); return thrown(() => lockOrder(t, "credit", "x")); })).toBe("lock_order");
    // the same pooled connection, the next transaction: nothing is held
    for (let i = 0; i < 6; i++) {
      expect(await withOrg(org.owner.id, org.orgId, async (t, ctx) => { await authorize(t, ctx); requirePermission(ctx.access, "payment.collect"); await lockKey(t, "customer_credit", "x"); await lockKey(t, "funds", "1102"); return "ok"; })).toBe("ok");
    }
  });

  it("in a member's transaction, the authorization point comes before every lock, and a check counts only after it", async () => {
    const org = await newOrg("محل نقطة الاعتماد");
    // no lock at all, not even a request key or a document, before authorize()
    for (const level of ["request", "document", "invoice", "stock"] as const) {
      expect(await as(org.owner, org.orgId, async (t) => thrown(() => lockOrder(t, level, "k")))).toBe("lock_order");
    }
    // a check made on the access read at the start of the transaction, before the point, does not count
    expect(await as(org.owner, org.orgId, async (t, ctx) => { requirePermission(ctx.access, "inventory.manage"); await authorize(t, ctx); return thrown(() => lockOrder(t, "stock", "i:w")); })).toBe("lock_order");
    // the access lock itself after another lock: refused (it must be the first)
    expect(await as(org.owner, org.orgId, async (t, ctx) => { await authorize(t, ctx); await authorize(t, ctx); return "ok"; })).toBe("ok"); // once per transaction
    expect(await withUser(null, async (t) => { lockOrder(t, "request", "k"); return thrown(() => lockOrder(t, "access", "o")); })).toBe("lock_order");
  });

  it("in a member's transaction, a shared lock (invoice level and above) comes only after a permission check has passed", async () => {
    const org = await newOrg("محل الصلاحية قبل القفل");
    const provider = await addTeamMember(org, "provider", org.branchId); // no payment.collect
    const at = <T,>(u: typeof provider, fn: (t: Parameters<Parameters<typeof as>[2]>[0], ctx: Parameters<Parameters<typeof as>[2]>[1]) => T) =>
      as(u, org.orgId, async (t, ctx) => { await authorize(t, ctx); return fn(t, ctx); });
    // after the point but before any check: refused, naming the lock
    expect(await at(org.owner, (t) => thrown(() => lockOrder(t, "invoice", "a")))).toBe("lock_order");
    expect(await at(org.owner, (t) => thrown(() => lockOrder(t, "stock", "i:w")))).toBe("lock_order");
    // the document and request levels may come before a check (a document row is read to learn its branch)
    expect(await at(org.owner, (t) => thrown(() => { lockOrder(t, "request", "k"); lockOrder(t, "document", "d"); }))).toBe("ok");
    // after a check that passed: allowed
    expect(await at(org.owner, (t, ctx) => thrown(() => { requirePermission(ctx.access, "inventory.manage"); lockOrder(t, "stock", "i:w"); }))).toBe("ok");
    // a check that FAILED does not count
    expect(await at(provider, (t, ctx) => thrown(() => { try { requirePermission(ctx.access, "payment.collect"); } catch { /* refused */ } lockOrder(t, "invoice", "a"); }))).toBe("lock_order");
    // work that is not a member's (sign in, the online store's visitor) is outside this rule
    expect(await withUser(null, async (t) => thrown(() => lockOrder(t, "stock", "i:w")))).toBe("ok");
  });

  it("the limit of that rule: any passed check counts, unless the lock names the operation's own right (the till shift names pos.sell)", async () => {
    const org = await newOrg("محل حد المدقق");
    const cashier = await addTeamMember(org, "receptionist", org.branchId); // pos.sell and payment.collect
    const at = (fn: (t: Parameters<Parameters<typeof as>[2]>[0], ctx: Parameters<Parameters<typeof as>[2]>[1]) => string) =>
      as(cashier, org.orgId, async (t, ctx) => { await authorize(t, ctx); return fn(t, ctx); });
    // Without `after`, a check of ANOTHER permission is enough for the checker: it cannot tell it is the wrong one.
    expect(await at((t, ctx) => thrown(() => { requirePermission(ctx.access, "payment.collect", org.branchId); lockOrder(t, "shift", "s"); }))).toBe("ok");
    // With `after`, only the named right opens the lock: payment.collect does not stand in for pos.sell.
    expect(await at((t, ctx) => thrown(() => { requirePermission(ctx.access, "payment.collect", org.branchId); lockOrder(t, "shift", "s", { after: ["pos.sell"] }); }))).toBe("lock_order");
    expect(await at((t, ctx) => thrown(() => { requirePermission(ctx.access, "pos.sell", org.branchId); lockOrder(t, "shift", "s", { after: ["pos.sell"] }); }))).toBe("ok");
    // It still does not know the branch: pos.sell passed for one branch opens the lock of a shift in any other.
    // The guard is the service's own check in the shift's branch (tests/pos-permission-lock.test.ts), not this checker.
  });

  it("the opt-out for setup transactions is used by tests and the demo seeder only, never by application code", () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = path.join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(f)) files.push(p); } };
    walk(path.resolve(__dirname, "../src"));
    const using = files.filter((f) => !f.endsWith(path.join("kernel", "lock-order.ts")) && /setupTransaction\(/.test(readFileSync(f, "utf8")));
    expect(using).toEqual([]);
  });
});
