// Permissions are enforced by the API itself, not by hidden menus: the same
// route handlers the browser calls, with real session cookies, per role,
// per branch and across companies.
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { withUser } from "@/server/kernel/db";
import { createSession, type User } from "@/modules/identity/service";
import { setMemberStatus } from "@/modules/orgs/service";
import { createItem } from "@/modules/inventory/service";
import * as journal from "@/app/api/orgs/[orgId]/journal/route";
import * as auditRoute from "@/app/api/orgs/[orgId]/audit/route";
import * as dashboard from "@/app/api/orgs/[orgId]/dashboard/route";
import * as returnSettings from "@/app/api/orgs/[orgId]/return-settings/route";
import * as members from "@/app/api/orgs/[orgId]/members/route";
import * as price from "@/app/api/orgs/[orgId]/items/[itemId]/price/route";
import * as bookings from "@/app/api/orgs/[orgId]/bookings/route";
import { addTeamMember, as, futureSlot, newOrg, seedCatalog, uniqueEmail } from "./helpers";

async function cookieFor(user: User): Promise<string> {
  return `lafta_session=${await withUser(null, (tx) => createSession(tx, user.id))}`;
}

function req(method: string, url: string, opts: { cookie?: string; body?: unknown; origin?: string } = {}) {
  const headers: Record<string, string> = { host: "app.lafta.test" };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.origin) headers.origin = opts.origin;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(`http://app.lafta.test${url}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
}
const ctx = <P extends Record<string, string>>(p: P) => ({ params: Promise.resolve(p) });
async function status(res: Response): Promise<string> {
  const body = res.status === 200 || res.status === 201 ? null : await res.json().catch(() => null);
  return body?.error?.code ? `${res.status} ${body.error.code}` : String(res.status);
}

describe("API permissions (route handlers with real sessions)", () => {
  it("answers by role, by branch and by company, whatever the screen shows", async () => {
    const org = await newOrg("صلاحيات API");
    const cat = await seedCatalog(org);
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    const accountant = await addTeamMember(org, "accountant");
    const manager = await addTeamMember(org, "branch_manager", org.branchId);
    const other = await newOrg("شركة تانية API");
    const c = {
      owner: await cookieFor(org.owner), cashier: await cookieFor(cashier), accountant: await cookieFor(accountant),
      manager: await cookieFor(manager), stranger: await cookieFor(other.owner),
    };
    const p = { orgId: org.orgId };
    const base = `/api/orgs/${org.orgId}`;

    // No session at all.
    expect(await status(await journal.GET(req("GET", `${base}/journal`), ctx(p)))).toBe("401 unauthorized");
    // The journal: the accountant yes, the cashier no.
    expect(await status(await journal.GET(req("GET", `${base}/journal`, { cookie: c.accountant }), ctx(p)))).toBe("200");
    expect(await status(await journal.GET(req("GET", `${base}/journal`, { cookie: c.cashier }), ctx(p)))).toBe("403 forbidden");
    // The audit log: owner only among these roles.
    expect(await status(await auditRoute.GET(req("GET", `${base}/audit`, { cookie: c.owner }), ctx(p)))).toBe("200");
    expect(await status(await auditRoute.GET(req("GET", `${base}/audit`, { cookie: c.manager }), ctx(p)))).toBe("403 forbidden");
    // Another company's owner cannot even enter this company.
    expect(await status(await dashboard.GET(req("GET", `${base}/dashboard`, { cookie: c.stranger }), ctx(p)))).toBe("403 not_member");
    // Team: a cashier cannot invite.
    expect(await status(await members.POST(req("POST", `${base}/members`, { cookie: c.cashier, body: { email: uniqueEmail(), name: "x", roleKey: "receptionist" } }), ctx(p))))
      .toBe("403 forbidden");
    // Returns posting: even the owner is refused until the policy approval is recorded.
    expect(await status(await returnSettings.POST(req("POST", `${base}/return-settings`, { cookie: c.owner, body: { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: true } }), ctx(p))))
      .toBe("409 policy_not_approved");
    // Prices: a cashier or branch manager cannot change an item's price.
    const item = await as(org.owner, org.orgId, (tx, cx) => createItem(tx, cx, { name: "فيشة", salePrice: 1500 }));
    for (const who of [c.cashier, c.manager]) {
      expect(await status(await price.POST(req("POST", `${base}/items/${item}/price`, { cookie: who, body: { newPrice: 100, reason: "تخفيض" } }), ctx({ ...p, itemId: item }))))
        .toBe("403 forbidden");
    }
    // A booking in a branch the cashier does not work in is refused by the API.
    const { createBranch } = await import("@/modules/orgs/service");
    const { createProvider } = await import("@/modules/catalog/service");
    const b2 = await as(org.owner, org.orgId, (tx, cx) => createBranch(tx, cx, { name: "فرع API ٢" }));
    const prov2 = await as(org.owner, org.orgId, (tx, cx) => createProvider(tx, cx, { name: "د. ب", branchId: b2 }));
    expect(await status(await bookings.POST(req("POST", `${base}/bookings`, { cookie: c.cashier, body: { branchId: b2, customerId: cat.customerId, serviceId: cat.serviceId, providerId: prov2, startsAt: futureSlot(20, 9) } }), ctx(p))))
      .toBe("403 forbidden");
    expect(await status(await bookings.POST(req("POST", `${base}/bookings`, { cookie: c.cashier, body: { branchId: org.branchId, ...cat, startsAt: futureSlot(20, 9) } }), ctx(p))))
      .toBe("200");
    // A write from another site is refused before anything else.
    expect(await status(await bookings.POST(req("POST", `${base}/bookings`, { cookie: c.owner, origin: "https://evil.example", body: {} }), ctx(p))))
      .toBe("403 cross_site");
    // A form post (not JSON) is refused.
    const form = new NextRequest(`http://app.lafta.test${base}/journal`, { method: "POST", headers: { host: "app.lafta.test", cookie: c.owner, "content-type": "application/x-www-form-urlencoded" }, body: "a=1" });
    expect(await status(await journal.POST(form, ctx(p)))).toBe("415 json_required");
    // A suspended member is locked out of the API at once.
    const m = await as(org.owner, org.orgId, (tx) => tx.query<{ id: string }>("SELECT id FROM memberships WHERE user_id = $1", [accountant.id]));
    await as(org.owner, org.orgId, (tx, cx) => setMemberStatus(tx, cx, m.rows[0]!.id, "suspended"));
    expect(await status(await journal.GET(req("GET", `${base}/journal`, { cookie: c.accountant }), ctx(p)))).toBe("403 not_member");
    // A garbage organization id is not a server error.
    expect(await status(await journal.GET(req("GET", "/api/orgs/not-a-uuid/journal", { cookie: c.owner }), ctx({ orgId: "not-a-uuid" })))).toBe("401 unauthorized");
  });
});
