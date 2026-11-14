// The first-run guide on the company dashboard and the sign-up hints.
// The guide is a set of links for the company's owner: it never adds access,
// never switches a product, and is built only from what the person may read
// in their own company.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { User } from "@/modules/identity/service";
import type { Permission } from "@/server/kernel/permissions";
import { ACTIVITIES } from "@/modules/orgs/activities";
import { setActivities } from "@/modules/orgs/service";
import { ACTIVITY_PRODUCTS } from "@/modules/dashboard/adaptive";
import { onboardingCookie, planOnboarding, type OnboardingInput } from "@/modules/dashboard/onboarding";
import { SYSTEMS } from "@/modules/products/registry";
import { SYSTEM_NAMES_AR } from "@/modules/products/names";
import { setProductEnabled } from "@/modules/products/activation";
import { createItem } from "@/modules/inventory/service";
import { siteUrl } from "@/app/site-url";
import DashboardPage from "@/app/app/page";
import { addTeamMember, as, newOrg } from "./helpers";

const session = vi.hoisted(() => ({ current: null as null | { user: unknown; org: unknown; orgs: unknown[] }, cookies: {} as Record<string, string> }));
vi.mock("@/app/app/lib", async (original) => ({
  ...(await original<typeof import("@/app/app/lib")>()),
  requireSession: async () => session.current,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name in session.cookies ? { name, value: session.cookies[name] } : undefined) }),
}));
// Background jobs run after the page is sent; there is no request here to run them after.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: () => undefined }));

async function dashboard(user: User, orgId: string, cookies: Record<string, string> = {}): Promise<string> {
  session.current = { user, org: { id: orgId, name: "شركة" }, orgs: [] };
  session.cookies = cookies;
  return renderToStaticMarkup(await DashboardPage({ searchParams: Promise.resolve({}) }));
}

// ------------------------------------------------------------ pure rules
const all = (ps: Permission[]) => ({ has: (p: Permission) => ps.includes(p) });
const OPEN = ["booking", "crm", "erp", "operations", "store", "website", "marketplace", "ai"].map((key) => ({ key, state: "open" as const }));
const OWNER: Permission[] = ["org.manage", "members.manage", "inventory.manage", "catalog.manage"];
const base = (over: Partial<OnboardingInput> = {}): OnboardingInput => ({
  activities: { primary: "retail", secondary: [] }, systems: OPEN, grants: all(OWNER), owner: true, dismissed: false,
  facts: { hasItems: false, bookingReady: false, members: 1, branches: 1 }, ...over,
});

// The guide's own heading: its words follow the number of steps shown (2026-11-14), so the tests look for the block.
const GUIDE = '<h2 id="guide">';

describe("planOnboarding (links only, never access)", () => {
  it("a new shop gets three steps, and the first record is its first item", () => {
    const p = planOnboarding(base())!;
    expect(p.steps.map((s) => s.key)).toEqual(["systems", "first_record", "team"]);
    expect(p.steps[1]!.href).toBe("/app/erp/items");
    expect(p.doneCount).toBe(0);
  });

  it("a new salon is pointed to its first service instead", () => {
    const p = planOnboarding(base({ activities: { primary: "salon", secondary: ["retail"] } }))!;
    expect(p.steps[1]!.href).toBe("/app/setup");
  });

  it("an activity with no product of its own still gets a first record", () => {
    const p = planOnboarding(base({ activities: { primary: "other", secondary: [] } }))!;
    expect(p.steps.find((s) => s.key === "first_record")!.href).toBe("/app/erp/items");
  });

  it("is never shown to someone who does not own the company, whatever else they may do", () => {
    expect(planOnboarding(base({ owner: false }))).toBeNull();
    expect(planOnboarding(base({ owner: false, grants: all(["inventory.manage", "catalog.manage", "members.manage"]) }))).toBeNull();
  });

  it("leaves out a step the person has no permission for", () => {
    const p = planOnboarding(base({ grants: all(["org.manage"]) }))!;
    expect(p.steps.map((s) => s.key)).toEqual(["systems"]);
  });

  it("does not point to a product the company switched off, and never asks to switch it on", () => {
    const off = OPEN.map((s) => (s.key === "erp" ? { key: "erp", state: "off" as const } : s));
    const p = planOnboarding(base({ systems: off }))!;
    expect(p.steps.find((s) => s.key === "first_record")!.href).toBe("/app/setup"); // booking is still on
    const none = OPEN.map((s) => (s.key === "erp" || s.key === "booking" ? { key: s.key, state: "off" as const } : s));
    expect(planOnboarding(base({ systems: none }))!.steps.map((s) => s.key)).toEqual(["systems", "team"]);
  });

  it("stays closed once the person closed it, and goes away by itself when the first day is done", () => {
    expect(planOnboarding(base({ dismissed: true }))).toBeNull();
    const half = planOnboarding(base({ facts: { hasItems: true, bookingReady: false, members: 1, branches: 1 } }))!;
    expect(half.doneCount).toBe(1);
    expect(planOnboarding(base({ facts: { hasItems: true, bookingReady: false, members: 2, branches: 1 } }))).toBeNull();
  });

  it("an unknown fact leaves its step out instead of guessing", () => {
    const p = planOnboarding(base({ facts: { hasItems: false } }))!;
    expect(p.steps.map((s) => s.key)).toEqual(["systems", "first_record"]);
  });

  it("the cookie name carries only the company's id", () => {
    expect(onboardingCookie("11111111-2222-3333-4444-555555555555")).toBe("lafta_guide_11111111222233334444555555555555");
  });
});

// ------------------------------------------------------------ the real dashboard
describe("the dashboard shows the guide to the owner only", () => {
  it("a new company's owner sees it; a manager, a cashier and another company's data do not change that", async () => {
    const shop = await newOrg("محل الخطوات");
    await as(shop.owner, shop.orgId, (tx, ctx) => setActivities(tx, ctx, { primary: "retail", secondary: [] }));

    const first = await dashboard(shop.owner, shop.orgId);
    expect(first).toContain(GUIDE);
    expect(first).toContain('href="/app/erp/items"');
    expect(first).toContain('href="/app/settings/systems"');
    expect(first).toContain('href="/app/settings/team"');

    // Closed in this browser: gone, and the usual setup hint is back.
    const closed = await dashboard(shop.owner, shop.orgId, { [onboardingCookie(shop.orgId)]: "off" });
    expect(closed).not.toContain(GUIDE);
    expect(closed).toContain("المخزن لسه فاضي");
    // Another company's cookie closes nothing here.
    const other = await newOrg("شركة تانية");
    expect(await dashboard(shop.owner, shop.orgId, { [onboardingCookie(other.orgId)]: "off" })).toContain(GUIDE);

    // Another company's items and members are not this company's progress (row-level security).
    await as(other.owner, other.orgId, (tx, ctx) => createItem(tx, ctx, { name: "صنف الشركة التانية", unit: "قطعة", salePrice: 1000 }));
    await addTeamMember(other, "admin");
    expect(await dashboard(shop.owner, shop.orgId)).not.toContain(">تم<");

    // Invited members keep their own dashboard: no guide, even for a manager who may add items.
    const manager = await addTeamMember(shop, "branch_manager", shop.branchId);
    const cashier = await addTeamMember(shop, "receptionist", shop.branchId);
    expect(await dashboard(manager, shop.orgId)).not.toContain(GUIDE);
    expect(await dashboard(cashier, shop.orgId)).not.toContain(GUIDE);

    // The owner now has a team: that step is done, the first item is still waiting.
    const withTeam = await dashboard(shop.owner, shop.orgId);
    expect(withTeam).toContain(GUIDE);
    expect(withTeam).toContain(">تم<");

    // First item added: everything the data can show is done, so the guide leaves by itself.
    await as(shop.owner, shop.orgId, (tx, ctx) => createItem(tx, ctx, { name: "لمبة", unit: "قطعة", salePrice: 4500 }));
    expect(await dashboard(shop.owner, shop.orgId)).not.toContain(GUIDE);
  });

  it("a product that is off is not offered as a first step", async () => {
    const salon = await newOrg("صالون الخطوات", "salon");
    await as(salon.owner, salon.orgId, (tx, ctx) => setProductEnabled(tx, ctx, { product: "booking", enabled: false }));
    const page = await dashboard(salon.owner, salon.orgId);
    expect(page).toContain(GUIDE);
    expect(page).not.toContain("ضيف أول خدمة");
  });
});

// ------------------------------------------------------------ sign up
describe("sign-up hints", () => {
  it("the public names of the systems match the registry", () => {
    for (const s of SYSTEMS) expect(SYSTEM_NAMES_AR[s.key]).toBe(s.nameAr);
    expect(Object.keys(SYSTEM_NAMES_AR).sort()).toEqual(SYSTEMS.map((s) => s.key).sort());
  });

  it("every activity's suggested systems exist", () => {
    for (const a of Object.keys(ACTIVITIES)) for (const k of ACTIVITY_PRODUCTS[a as keyof typeof ACTIVITIES]) expect(SYSTEM_NAMES_AR[k]).toBeTruthy();
  });

  it("the link back to the site is only a plain web address, and absent by default", () => {
    const before = process.env.LAFTA_SITE_URL;
    try {
      delete process.env.LAFTA_SITE_URL;
      expect(siteUrl()).toBeNull();
      process.env.LAFTA_SITE_URL = "javascript:alert(1)";
      expect(siteUrl()).toBeNull();
      process.env.LAFTA_SITE_URL = "not a url";
      expect(siteUrl()).toBeNull();
      process.env.LAFTA_SITE_URL = "http://localhost:3200/";
      expect(siteUrl()).toBe("http://localhost:3200");
    } finally {
      if (before === undefined) delete process.env.LAFTA_SITE_URL; else process.env.LAFTA_SITE_URL = before;
    }
  });
});
