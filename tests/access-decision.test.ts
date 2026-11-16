// ERP phase 2, review of 93c3b1d (BLOCK): the decision moment of an operation and of a change of access.
// Reproductions, written to run unchanged on 93c3b1d:
//   1 (High)   a right or an approval that EXPIRES while the operation waits for the access lock was
//              still honoured: expiry was compared with now(), the time the transaction began.
//   2 (High)   a person changing access (addException and the rest) was checked BEFORE their own
//              exclusive lock: their members.manage could be taken away while they waited, and the
//              change was still written.
//   3 (Medium) the membership service took the access lock then the membership row; a direct write
//              by the app role took the row (PostgreSQL locks it before a row trigger runs) then the
//              access lock in the trigger: 40P01.
// The rule they test (src/server/kernel/authorize.ts, migration 0048): one decision point per
// transaction, the access lock taken FIRST (shared to operate, exclusive to change access, also by a
// statement trigger before any row of an access table is touched), then the decision time is read
// from the clock, and access, expiries and approvals are all read at that time.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem } from "@/modules/inventory/service";
import { listRegisters, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { createCustomer } from "@/modules/catalog/service";
import { addException, removeException } from "@/modules/orgs/exceptions";
import { addMember, removeRole, setMemberStatus } from "@/modules/orgs/service";
import { setProductEnabled } from "@/modules/products/activation";
import { decideApproval, executeApproved, requestSaleApproval } from "@/modules/approvals/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg } from "./helpers";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const gate = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };
const ACCESS_LOCK = "SELECT pg_advisory_xact_lock(hashtext(app_current_org()::text || 'access'))";

async function shop(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  const base = await as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "كرسي", salePrice: 10000, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 500, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    return { itemId, customerId, registerId, sessionId: await openSession(tx, ctx, registerId, 0) };
  });
  return { org, ...base };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const own = <T,>(s: Shop, fn: Parameters<typeof as<T>>[2]) => as(s.org.owner, s.org.orgId, fn);
const membershipOf = (s: Shop, u: User) => withOrg(s.org.owner.id, s.org.orgId, async (tx) =>
  (await tx.query<{ id: string }>("SELECT id FROM memberships WHERE user_id = $1", [u.id])).rows[0]!.id);
const rows = (s: Shop, sql: string, params: unknown[] = []) => withOrg(s.org.owner.id, s.org.orgId, async (tx) => (await tx.query(sql, params)).rows);
const inSeconds = (n: number) => new Date(Date.now() + n * 1000).toISOString();
/** The owner holds the company's access lock (exclusive, as a change of access does) until released. */
function holdAccess(s: Shop) {
  const g = gate();
  const held = own(s, async (tx) => { await tx.query(ACCESS_LOCK); await g.p; });
  return { release: async () => { g.open(); await held; } };
}
const creditSale = (s: Shop, u: User) => code(as(u, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] })));

describe("1: what expires while an operation waits for its decision point does not count", () => {
  it("a temporary sale.credit that ends while the sale waits for the access lock: refused", async () => {
    const s = await shop("آجل مؤقت انتهى وقت الانتظار");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId);
    await own(s, async (tx, ctx) => addException(tx, ctx, { membershipId: await membershipOf(s, cashier), permission: "sale.credit", effect: "allow", expiresAt: inSeconds(2) }));
    const h = holdAccess(s);
    await sleep(200);
    const sale = creditSale(s, cashier); // begins now, while the right is still valid
    await sleep(2600);                   // the right ends while the sale waits
    await h.release();
    expect(await sale).toBe("credit_not_allowed");
  });

  it("an approval that ends while its execution waits for the access lock: approval_expired, nothing sold", async () => {
    const s = await shop("موافقة انتهت وقت الانتظار");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const { requestId } = await as(cashier, s.org.orgId, (tx, ctx) => requestSaleApproval(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] }));
    await own(s, (tx, ctx) => decideApproval(tx, ctx, requestId, "approve"));
    await rows(s, "UPDATE approval_requests SET expires_at = now() + interval '2 seconds' WHERE id = $1", [requestId]);
    const h = holdAccess(s);
    await sleep(200);
    const run = code(as(cashier, s.org.orgId, (tx, ctx) => executeApproved(tx, ctx, requestId)));
    await sleep(2600);
    await h.release();
    expect(await run).toBe("approval_expired");
    expect(await rows(s, "SELECT count(*)::int AS n FROM pos_sales")).toEqual([{ n: 0 }]);
  });

  it("guard: a right valid at the decision point that ends while the sale waits for the shift AFTER it: the sale stands (decided at that point)", async () => {
    const s = await shop("آجل انتهى بعد نقطة القرار");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId);
    await own(s, async (tx, ctx) => addException(tx, ctx, { membershipId: await membershipOf(s, cashier), permission: "sale.credit", effect: "allow", expiresAt: inSeconds(1.5) }));
    const g = gate();
    const held = own(s, async (tx) => { await tx.query("SELECT 1 FROM pos_sessions WHERE id = $1 FOR UPDATE", [s.sessionId]); await g.p; });
    await sleep(200);
    const sale = creditSale(s, cashier);
    await sleep(2000);
    g.open(); await held;
    expect(await sale).toBe("ok");
    expect(await creditSale(s, cashier)).toBe("credit_not_allowed"); // the next one, decided after the end
  });
});

describe("2: whoever changes access is decided at the change's own point, under the exclusive lock", () => {
  /** An admin (members.manage, payment.collect) and a provider (neither). */
  async function team(s: Shop) {
    const admin = await addTeamMember(s.org, "admin");
    const provider = await addTeamMember(s.org, "provider", s.org.branchId);
    return { admin, a: await membershipOf(s, admin), provider, p: await membershipOf(s, provider) };
  }
  /** The owner takes `permission` from `membershipId` and holds the change open; `fn` then runs as `user` and waits for it. */
  async function lostWhileWaiting(s: Shop, membershipId: string, permission: "members.manage" | "org.manage", user: User, fn: Parameters<typeof as>[2]) {
    const g = gate();
    const change = own(s, async (tx, ctx) => { await addException(tx, ctx, { membershipId, permission, effect: "deny" }); await g.p; });
    await sleep(300);
    const attempt = code(as(user, s.org.orgId, fn)); // read members.manage at its start
    await sleep(300);
    g.open();
    await change;
    return attempt;
  }

  it("addException: the admin's members.manage taken away while their grant of payment.collect waits: refused, not written", async () => {
    const s = await shop("مسؤول فقد الإدارة وقت المنح");
    const t = await team(s);
    expect(await lostWhileWaiting(s, t.a, "members.manage", t.admin, (tx, ctx) => addException(tx, ctx, { membershipId: t.p, permission: "payment.collect", effect: "allow" }))).toBe("forbidden");
    expect(await rows(s, "SELECT count(*)::int AS n FROM permission_exceptions WHERE membership_id = $1", [t.p])).toEqual([{ n: 0 }]);
  });

  it("every other change of access the same: removing an exception, suspending, adding a member, removing a role", async () => {
    const s = await shop("كل مسارات تعديل الحقوق");
    const t = await team(s);
    const x = await own(s, (tx, ctx) => addException(tx, ctx, { membershipId: t.p, permission: "booking.view", effect: "deny" }));
    const runs = {
      removeException: await lostWhileWaiting(s, t.a, "members.manage", t.admin, (tx, ctx) => removeException(tx, ctx, x)),
    };
    // each attempt needs the right back first; the owner gives it back between them (and takes it again in the helper)
    const back = async () => { const ex = (await rows(s, "SELECT id FROM permission_exceptions WHERE membership_id = $1 AND permission = 'members.manage'", [t.a]))[0] as { id: string } | undefined; if (ex) await own(s, (tx, ctx) => removeException(tx, ctx, ex.id)); };
    await back();
    const suspend = await lostWhileWaiting(s, t.a, "members.manage", t.admin, (tx, ctx) => setMemberStatus(tx, ctx, t.p, "suspended"));
    await back();
    const add = await lostWhileWaiting(s, t.a, "members.manage", t.admin, (tx, ctx) => addMember(tx, ctx, { email: `new-${Date.now()}@example.test`, name: "جديد", roleKey: "provider", branchId: s.org.branchId }));
    await back();
    const remove = await lostWhileWaiting(s, t.a, "members.manage", t.admin, (tx, ctx) => removeRole(tx, ctx, { membershipId: t.p, roleKey: "provider", branchId: s.org.branchId }));
    expect({ ...runs, suspend, add, remove }).toEqual({ removeException: "forbidden", suspend: "forbidden", add: "forbidden", remove: "forbidden" });
    expect(await rows(s, "SELECT status FROM memberships WHERE id = $1", [t.p])).toEqual([{ status: "active" }]);
    expect(await rows(s, "SELECT count(*)::int AS n FROM role_assignments WHERE membership_id = $1", [t.p])).toEqual([{ n: 1 }]);
    expect(await rows(s, "SELECT count(*)::int AS n FROM permission_exceptions WHERE id = $1", [x])).toEqual([{ n: 1 }]);
  });

  it("switching a product off: a second owner's org.manage taken away while the switch waits: refused", async () => {
    const s = await shop("مالك فقد الإدارة وقت إيقاف نظام");
    // Another company has switched booking off: the directory is readable across companies (its read
    // policy is USING (true), by design), so every check below is limited to THIS company's rows.
    const other = await newOrg("شركة تانية قفلت الحجز");
    await as(other.owner, other.orgId, (tx, ctx) => setProductEnabled(tx, ctx, { product: "booking", enabled: false }));
    // This company records booking as switched ON (a row to compare; with no row a product is on by default).
    await own(s, (tx, ctx) => setProductEnabled(tx, ctx, { product: "booking", enabled: true }));
    const owner2 = await addTeamMember(s.org, "owner");
    const m2 = await membershipOf(s, owner2);
    const mine = () => rows(s, "SELECT product, enabled, changed_by, changed_at FROM product_directory WHERE org_id = $1 ORDER BY product", [s.org.orgId]);
    const before = await mine();
    expect(before.length).toBeGreaterThan(0); // the company's own rows are there to compare
    expect(await lostWhileWaiting(s, m2, "org.manage", owner2, (tx, ctx) => setProductEnabled(tx, ctx, { product: "booking", enabled: false }))).toBe("forbidden");
    // The refused switch changed none of this company's rows, and booking is not switched off here;
    // the other company's own switch stays as it was.
    expect(await mine()).toEqual(before);
    expect(await rows(s, "SELECT count(*)::int AS n FROM product_directory WHERE org_id = $1 AND product = 'booking' AND NOT enabled", [s.org.orgId])).toEqual([{ n: 0 }]);
    expect(await rows(s, "SELECT count(*)::int AS n FROM product_directory WHERE org_id = $1 AND product = 'booking' AND NOT enabled", [other.orgId])).toEqual([{ n: 1 }]);
  });
});

describe("3: one lock order for every change of access, the service's and a direct write's", () => {
  it("the service holds the access lock first, a direct UPDATE of the same membership comes in between: no deadlock, both finish", async () => {
    const s = await shop("ترتيب أقفال: الخدمة أولا");
    const provider = await addTeamMember(s.org, "provider", s.org.branchId);
    const m = await membershipOf(s, provider);
    const g = gate();
    const service = code(own(s, async (tx, ctx) => { await tx.query(ACCESS_LOCK); await g.p; await setMemberStatus(tx, ctx, m, "suspended"); }));
    await sleep(300);
    const direct = code(own(s, (tx) => tx.query("UPDATE memberships SET status = 'active' WHERE id = $1", [m])));
    await sleep(300);
    g.open();
    expect(await Promise.all([service, direct])).toEqual(["ok", "ok"]); // 40P01 on 93c3b1d
  });

  it("the direct UPDATE first, the service second: no deadlock, both finish", async () => {
    const s = await shop("ترتيب أقفال: المباشر أولا");
    const provider = await addTeamMember(s.org, "provider", s.org.branchId);
    const m = await membershipOf(s, provider);
    const g = gate();
    const direct = code(own(s, async (tx) => { await tx.query("UPDATE memberships SET status = 'suspended' WHERE id = $1", [m]); await g.p; await tx.query("UPDATE memberships SET status = 'active' WHERE id = $1", [m]); }));
    await sleep(300);
    const service = code(own(s, (tx, ctx) => setMemberStatus(tx, ctx, m, "suspended")));
    await sleep(300);
    g.open();
    expect(await Promise.all([direct, service])).toEqual(["ok", "ok"]);
  });

  it("two companies: a change of access in one never waits for, or holds up, the other", async () => {
    const a = await shop("الشركة الأولى");
    const b = await shop("الشركة التانية");
    const cashierB = await addTeamMember(b.org, "receptionist", b.org.branchId);
    const providerB = await addTeamMember(b.org, "provider", b.org.branchId);
    const mB = await membershipOf(b, providerB);
    const h = holdAccess(a);
    await sleep(200);
    const t0 = Date.now();
    expect(await code(as(cashierB, b.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: b.sessionId, method: "cash", lines: [{ itemId: b.itemId, qty: 1 }] })))).toBe("ok");
    expect(await code(as(b.org.owner, b.org.orgId, (tx, ctx) => setMemberStatus(tx, ctx, mB, "suspended")))).toBe("ok");
    expect(Date.now() - t0).toBeLessThan(1500);
    await h.release();
  });
});

describe("guards of the rule: bounded waits, no upgrade, both orders on every access table, two companies under load", () => {
  it("the wait for the access lock is bounded: past LAFTA_ACCESS_WAIT_MS the sale stops with access_busy and nothing is written", async () => {
    const s = await shop("انتظار محدود");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const was = process.env.LAFTA_ACCESS_WAIT_MS;
    process.env.LAFTA_ACCESS_WAIT_MS = "800";
    try {
      const h = holdAccess(s);
      await sleep(200);
      const t0 = Date.now();
      const r = await code(as(cashier, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }] })));
      const ms = Date.now() - t0;
      await h.release();
      expect(r).toBe("access_busy");
      expect(ms).toBeGreaterThanOrEqual(700);
      expect(ms).toBeLessThan(2500);
      expect(await rows(s, "SELECT count(*)::int AS n FROM pos_sales")).toEqual([{ n: 0 }]);
    } finally {
      if (was === undefined) delete process.env.LAFTA_ACCESS_WAIT_MS; else process.env.LAFTA_ACCESS_WAIT_MS = was;
    }
  });

  it("a transaction decided to operate never changes access: refused by the service (access_mode) and by the database (55000)", async () => {
    const s = await shop("لا ترقية للقفل");
    const provider = await addTeamMember(s.org, "provider", s.org.branchId);
    const m = await membershipOf(s, provider);
    expect(await code(own(s, async (tx, ctx) => { await sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }] }); await setMemberStatus(tx, ctx, m, "suspended"); }))).toBe("access_mode");
    expect(await code(own(s, async (tx, ctx) => { await sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }] }); await tx.query("UPDATE memberships SET status = 'suspended' WHERE id = $1", [m]); }))).toBe("55000");
    expect(await rows(s, "SELECT status FROM memberships WHERE id = $1", [m])).toEqual([{ status: "active" }]);
  });

  it("exceptions and roles, service and direct write, both orders: no deadlock", async () => {
    const s = await shop("ترتيب أقفال الاستثناءات والأدوار");
    const provider = await addTeamMember(s.org, "provider", s.org.branchId);
    const m = await membershipOf(s, provider);
    const x = await own(s, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "booking.view", effect: "deny" }));
    // service first (holding the lock), then a direct DELETE of the same exception row
    let g = gate();
    const service1 = code(own(s, async (tx, ctx) => { await tx.query(ACCESS_LOCK); await g.p; await addException(tx, ctx, { membershipId: m, permission: "booking.view", effect: "deny", reason: "تاني" }); }));
    await sleep(300);
    const direct1 = code(own(s, (tx) => tx.query("UPDATE permission_exceptions SET reason = 'مباشر' WHERE id = $1", [x])));
    await sleep(300);
    g.open();
    expect(await Promise.all([service1, direct1])).toEqual(["ok", "ok"]);
    // direct first (an assignment row of the member), then the service removing that role
    g = gate();
    const direct2 = code(own(s, async (tx) => { await tx.query("UPDATE role_assignments SET branch_id = branch_id WHERE membership_id = $1", [m]); await g.p; }));
    await sleep(300);
    const service2 = code(own(s, (tx, ctx) => removeRole(tx, ctx, { membershipId: m, roleKey: "provider", branchId: s.org.branchId })));
    await sleep(300);
    g.open();
    expect(await Promise.all([direct2, service2])).toEqual(["ok", "ok"]);
  });

  it("two companies under load: sales, approvals of access and suspensions at once in both; no deadlock, every sale either sold or refused by name, books balanced", async () => {
    const shops = [await shop("حمل الشركة الأولى"), await shop("حمل الشركة التانية")];
    const work: Promise<string>[] = [];
    for (const s of shops) {
      const cashiers = [await addTeamMember(s.org, "receptionist", s.org.branchId), await addTeamMember(s.org, "receptionist", s.org.branchId)];
      const ms = await Promise.all(cashiers.map((c) => membershipOf(s, c)));
      for (let i = 0; i < 6; i++) {
        const c = cashiers[i % 2]!;
        work.push(code(as(c, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }] }))));
      }
      work.push(code(own(s, (tx, ctx) => addException(tx, ctx, { membershipId: ms[0]!, permission: "pos.sell", effect: "deny" }))));
      work.push(code(own(s, (tx, ctx) => setMemberStatus(tx, ctx, ms[1]!, "suspended"))));
    }
    const out = await Promise.all(work);
    expect(out.filter((c) => !["ok", "forbidden", "not_member"].includes(c))).toEqual([]);
    for (const s of shops) {
      expect(await rows(s, "SELECT count(*)::int AS n FROM (SELECT entry_id FROM journal_lines GROUP BY entry_id HAVING sum(debit) <> sum(credit)) x")).toEqual([{ n: 0 }]);
    }
  });
});
