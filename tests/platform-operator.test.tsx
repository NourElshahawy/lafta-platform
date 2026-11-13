// The LAFTA platform operator's console: its own authorization domain.
// - only the database owner names an operator; the app, the API and sign-up cannot;
// - a company owner is refused (service, API, page, and the database itself);
// - an operator sees counts and company metadata, never a company's customers,
//   invoices or amounts, and has no access to any company through the app;
// - every view is written to the platform audit.
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { withOrg, withUser } from "@/server/kernel/db";
import { createSession, type User } from "@/modules/identity/service";
import { issueInvoiceForBooking } from "@/modules/billing/service";
import { createBooking } from "@/modules/booking/service";
import { createCustomer } from "@/modules/catalog/service";
import { createEmployee } from "@/modules/payroll/service";
import { isPlatformOperator, platformAudit, platformSnapshot, serviceStates } from "@/modules/platform/service";
import { setOperator } from "../scripts/platform-operator";
import * as overviewRoute from "@/app/api/platform/overview/route";
import * as customersRoute from "@/app/api/orgs/[orgId]/customers/route";
import * as signupRoute from "@/app/api/auth/signup/route";
import PlatformPage from "@/app/platform/page";
import { addTeamMember, as, newOrg, newUser, OWNER_URL, ownerPool, seedCatalog, uniqueEmail } from "./helpers";

const session = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/server/kernel/http", async (original) => ({
  ...(await original<typeof import("@/server/kernel/http")>()),
  currentUser: async () => session.current,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push() {}, refresh() {} }),
}));

const cookieFor = async (user: User) => `lafta_session=${await withUser(null, (tx) => createSession(tx, user.id))}`;
const get = (url: string, cookie?: string) => new NextRequest(`http://app.lafta.test${url}`, { method: "GET", headers: { host: "app.lafta.test", ...(cookie ? { cookie } : {}) } });
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? "error");

async function operator(): Promise<User> {
  const user = await newUser("مشغّل المنصة");
  await setOperator(OWNER_URL, "grant", user.email, "test");
  return user;
}

describe("platform operator console", () => {
  it("shows the platform as counts and company metadata, and nothing of a company's customers, invoices, amounts or staff", async () => {
    const org = await newOrg("شركة ظاهرة في اللوحة");
    const cat = await seedCatalog(org);
    await addTeamMember(org, "accountant");
    await as(org.owner, org.orgId, async (tx, ctx) => {
      await createCustomer(tx, ctx, { name: "عميلة سرية جدا", phone: "01055554444" });
      await createEmployee(tx, ctx, { name: "موظف براتب سري", branchId: org.branchId, baseSalary: 987654 });
      const booking = await createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: new Date(Date.UTC(2033, 0, 5, 9)).toISOString() });
      await issueInvoiceForBooking(tx, ctx, booking);
    });
    const op = await operator();
    const snap = await withUser(op.id, (tx) => platformSnapshot(tx, "api"));
    const mine = snap.companies.find((c) => c.id === org.orgId)!;
    expect(mine).toMatchObject({ name: "شركة ظاهرة في اللوحة", activity: "clinic", plan: "trial", planStatus: "trialing", branches: 1, members: 2, productsOff: [] });
    expect(mine.actions30d).toBeGreaterThan(0);
    expect(snap.totals.companies).toBeGreaterThanOrEqual(1);
    expect(snap.totals.operators).toBeGreaterThanOrEqual(1);
    // Every company on the platform is listed, not only one the operator belongs to (they belong to none).
    const second = await newOrg("شركة تانية ظاهرة");
    const again = await withUser(op.id, (tx) => platformSnapshot(tx, "api"));
    expect(again.companies.map((c) => c.id)).toEqual(expect.arrayContaining([org.orgId, second.orgId]));
    expect(again.totals.companies).toBe(again.companies.length);
    // The wide read is open only inside the function: afterwards, in the same transaction, the operator still sees no company
    // rows, and the table owner sees none either without an organization set.
    expect(await withUser(op.id, async (tx) => { await platformSnapshot(tx, "api"); return (await tx.query("SELECT 1 FROM organizations")).rowCount; })).toBe(0);
    expect((await ownerPool.query<{ n: number }>("SELECT count(*)::int AS n FROM organizations")).rows[0]!.n).toBe(0);
    const forced = await ownerPool.query<{ n: number }>("SELECT count(*)::int AS n FROM customers");
    expect(forced.rows[0]!.n).toBe(0);

    const text = JSON.stringify(snap);
    for (const secret of ["عميلة سرية", "01055554444", "موظف براتب سري", "987654", "INV-", "114000", org.owner.email, "أحمد"]) {
      expect(text, secret).not.toContain(secret);
    }
    // The services list says what is off, from the server's own settings.
    const services = await withUser(op.id, (tx) => serviceStates(tx));
    for (const k of ["ai", "whatsapp", "email", "payments"]) expect(services.find((s) => s.key === k)!.state, k).toBe("off");
    expect(services.find((s) => s.key === "operator_actions")!.state).toBe("not_built");
  });

  it("is refused to a company owner everywhere, and nobody becomes an operator from the app", async () => {
    const org = await newOrg("شركة مالكها مش مشغّل");
    const owner = org.owner;
    expect(await withUser(owner.id, (tx) => isPlatformOperator(tx))).toBe(false);
    expect(await code(withUser(owner.id, (tx) => platformSnapshot(tx, "api")))).toBe("forbidden");
    expect(await code(withUser(owner.id, (tx) => platformAudit(tx)))).toBe("forbidden");
    expect(await code(withUser(owner.id, (tx) => serviceStates(tx)))).toBe("forbidden");
    // Inside a company's own context too.
    expect(await code(withOrg(owner.id, org.orgId, (tx) => platformSnapshot(tx, "api")))).toBe("forbidden");

    // The API: 401 without a session, 403 with a company owner's session.
    expect((await overviewRoute.GET(get("/api/platform/overview"), { params: Promise.resolve({}) })).status).toBe(401);
    const res = await overviewRoute.GET(get("/api/platform/overview", await cookieFor(owner)), { params: Promise.resolve({}) });
    expect(res.status).toBe(403);
    expect(JSON.stringify(await res.json())).not.toContain("companies");

    // The database itself: the app role cannot call past the check, read the tables, or write to them.
    await expect(withUser(owner.id, (tx) => tx.query("SELECT platform_snapshot()"))).rejects.toThrow();
    await expect(withUser(owner.id, (tx) => tx.query("SELECT platform_log('console.view')"))).rejects.toThrow();
    await expect(withUser(owner.id, (tx) => tx.query("SELECT * FROM platform_audit_recent(5)"))).rejects.toThrow();
    await expect(withUser(owner.id, (tx) => tx.query("SELECT 1 FROM platform_operators"))).rejects.toThrow();
    await expect(withUser(owner.id, (tx) => tx.query("INSERT INTO platform_operators (user_id) VALUES ($1)", [owner.id]))).rejects.toThrow();
    await expect(withUser(owner.id, (tx) => tx.query("SELECT 1 FROM platform_audit"))).rejects.toThrow();
    await expect(withUser(owner.id, (tx) => tx.query("INSERT INTO platform_audit (operator_user_id, action) VALUES ($1, 'console.view')", [owner.id]))).rejects.toThrow();
    await expect(withUser(owner.id, (tx) => tx.query("SELECT platform_require_operator()"))).rejects.toThrow();
    expect(await withUser(owner.id, (tx) => isPlatformOperator(tx))).toBe(false);

    // The app role still reads only its own company, with or without the new owner-only policies.
    const other = await newOrg("شركة تانية للمنصة");
    const seen = await as(owner, org.orgId, (tx) => tx.query<{ id: string }>("SELECT id FROM organizations"));
    expect(seen.rows.map((r) => r.id)).toEqual([org.orgId]);
    expect((await as(owner, org.orgId, (tx) => tx.query("SELECT 1 FROM branches WHERE org_id = $1", [other.orgId]))).rowCount).toBe(0);

    // Signing up never makes an operator.
    const email = uniqueEmail("signup");
    const su = await signupRoute.POST(new NextRequest("http://app.lafta.test/api/auth/signup", {
      method: "POST", headers: { host: "app.lafta.test", "content-type": "application/json" },
      body: JSON.stringify({ name: "مالك جديد", email, password: "correct-horse-9", organization: { name: "شركة جديدة", businessType: "retail" }, isPlatformOperator: true, role: "platform_operator" }),
    }));
    expect(su.status).toBeLessThan(300);
    const created = await ownerPool.query<{ id: string }>("SELECT id FROM users WHERE email = $1", [email]);
    expect(await withUser(created.rows[0]!.id, (tx) => isPlatformOperator(tx))).toBe(false);
  });

  it("an operator has no way into a company's data, every view is audited, and a revoked operator is out", async () => {
    const org = await newOrg("شركة مقفولة على المشغّل");
    const op = await operator();
    // Not a member: the company's API and services refuse the operator like any stranger.
    const res = await customersRoute.GET(get(`/api/orgs/${org.orgId}/customers`, await cookieFor(op)), { params: Promise.resolve({ orgId: org.orgId }) });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("not_member");
    expect(await code(withOrg(op.id, org.orgId, (tx) => tx.query("SELECT 1")))).toBe("not_member");
    // Even as the signed-in operator, plain queries see no company rows: the wide policies are for the table owner only.
    expect((await withUser(op.id, (tx) => tx.query("SELECT 1 FROM organizations"))).rowCount).toBe(0);
    expect((await withUser(op.id, (tx) => tx.query("SELECT 1 FROM customers"))).rowCount).toBe(0);
    expect((await withUser(op.id, (tx) => tx.query("SELECT 1 FROM invoices"))).rowCount).toBe(0);

    const before = (await withUser(op.id, (tx) => platformAudit(tx, 200))).filter((a) => a.operator === op.name).length;
    const ok = await overviewRoute.GET(get("/api/platform/overview", await cookieFor(op)), { params: Promise.resolve({}) });
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.snapshot.companies.some((c: { id: string }) => c.id === org.orgId)).toBe(true);
    const after = (await withUser(op.id, (tx) => platformAudit(tx, 200))).filter((a) => a.operator === op.name);
    expect(after.length).toBe(before + 1);
    expect(after[0]).toMatchObject({ action: "console.view", detail: { from: "api" } });

    // The page: the console for the operator, "not found" for a company owner, sign-in for nobody.
    session.current = op;
    const html = renderToStaticMarkup(await PlatformPage());
    expect(html).toContain("data-platform-console");
    expect(html).toContain("شركة مقفولة على المشغّل");
    expect(html).toContain('data-service="payments" data-state="off"');
    // The frame of 2026-11-13: the LAFTA menu with the console's parts, the logo, light/dark and
    // collapse, cards for the counts and the companies' table in its own frame. Still read-only:
    // no form on the page, nothing that acts on a company.
    for (const id of ["overview", "companies", "services", "queues", "policies", "audit"]) {
      expect(html).toContain(`href="#${id}"`);
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('src="/brand/lafta-horizontal-light.png"');
    expect(html).toContain("theme-toggle");
    expect(html).toContain('class="rail-toggle"');
    expect(html).toContain('class="figure"');
    expect(html).toContain('class="table companies-table"');
    expect(html).not.toContain("<form");
    session.current = org.owner;
    await expect(PlatformPage()).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    session.current = null;
    await expect(PlatformPage()).rejects.toMatchObject({ digest: expect.stringContaining("/platform/login") });

    // Revoked: out at once, and the open sign-ins end.
    await setOperator(OWNER_URL, "revoke", op.email);
    expect(await code(withUser(op.id, (tx) => platformSnapshot(tx, "api")))).toBe("forbidden");
    const gone = await overviewRoute.GET(get("/api/platform/overview", await cookieFor(op)), { params: Promise.resolve({}) });
    expect(gone.status).toBe(403);
  });
});
