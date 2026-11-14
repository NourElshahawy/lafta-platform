// The settings pages' tabs (design polish of 2026-11-13): the same sections, names and links as the
// old row of links, the current one marked, and the same permissions: a page the member may not use
// still says so in place, under the same tabs.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import AppLayout from "@/app/app/layout";
import { SettingsNav } from "@/app/app/settings/settings-nav";
import AccountPage from "@/app/app/settings/account/page";
import PlanPage from "@/app/app/settings/plan/page";
import TeamPage from "@/app/app/settings/team/page";
import { addTeamMember, newOrg } from "./helpers";

const session = vi.hoisted(() => ({ current: null as null | { user: unknown; org: unknown; orgs: unknown[] }, path: "/app/settings" }));
vi.mock("@/app/app/lib", async (original) => ({
  ...(await original<typeof import("@/app/app/lib")>()),
  requireSession: async () => session.current,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-lafta-path": session.path }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => session.path,
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

const SECTIONS: [string, string][] = [
  ["/app/settings", "الإعدادات"],
  ["/app/settings/company", "بيانات الشركة"],
  ["/app/settings/team", "الفريق والصلاحيات"],
  ["/app/settings/systems", "أنظمة الشركة"],
  ["/app/settings/products", "الفروع في المنتجات"],
  ["/app/settings/integrations", "الربط مع خدمات تانية"],
  ["/app/settings/plan", "باقة لفتة"],
  ["/app/notifications", "الإشعارات"],
  ["/app/settings/account", "حسابي وكلمة السر"],
];
const html = (el: React.ReactElement) => renderToStaticMarkup(el).replace(/<!-- -->/g, "");
const current = (out: string) => [...out.matchAll(/<a [^>]*aria-current="page"[^>]*href="([^"]+)"|<a [^>]*href="([^"]+)"[^>]*aria-current="page"/g)].map((m) => m[1] ?? m[2]);

describe("the settings tabs", () => {
  it("keep every section's name and link, and mark only the page you are on", () => {
    session.path = "/app/settings/team/1234";
    const out = html(<SettingsNav title="محمد" lead="مدير فرع" />);
    expect(out).toContain('aria-label="الإعدادات"');
    for (const [href, label] of SECTIONS) {
      expect(out).toContain(`href="${href}"`);
      expect(out).toContain(`<span>${label}</span>`);
    }
    expect((out.match(/class="tab( here)?"/g) ?? []).length).toBe(SECTIONS.length);
    // A member's page is under «الفريق والصلاحيات»; the overview tab is only itself.
    expect(current(out)).toEqual(["/app/settings/team"]);
    expect(out).toContain("<h1>محمد</h1>");
    expect(out).toContain('<p class="page-lead">مدير فرع</p>');

    session.path = "/app/settings";
    expect(current(html(<SettingsNav />))).toEqual(["/app/settings"]);
    session.path = "/app/notifications";
    expect(current(html(<SettingsNav />))).toEqual(["/app/notifications"]);
  });

  it("change nothing in who may see what: the owner sees the page, a cashier is told in place", async () => {
    const org = await newOrg("محل الإعدادات");
    session.current = { user: org.owner, org: { id: org.orgId, name: "محل الإعدادات" }, orgs: [] };
    session.path = "/app/settings/account";
    const account = html(await AccountPage());
    expect(account).toContain("<h1>حسابي</h1>");
    expect(account).toContain(org.owner.email);
    expect(account).toContain('name="current"');
    session.path = "/app/settings/plan";
    expect(html(await PlanPage())).not.toContain('data-denied="plan"');

    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    session.current = { user: cashier, org: { id: org.orgId, name: "محل الإعدادات" }, orgs: [] };
    const plan = html(await PlanPage());
    expect(plan).toContain('data-denied="plan"');
    expect(plan).toContain('class="tab-row settings-tabs"');
    session.path = "/app/settings/team";
    const team = html(await TeamPage({ searchParams: Promise.resolve({}) }));
    expect(team).toContain("مالكش صلاحية تدير الفريق.");
    expect(team).not.toContain(org.owner.email);

    // The side menu marks one place at a time: on the account page only the account, for the owner too.
    for (const [user, path, expected] of [
      [org.owner, "/app/settings/account", "/app/settings/account"],
      [org.owner, "/app/settings/team", "/app/settings"],
      [org.owner, "/app/settings/systems", "/app/settings"], // the catalog has no menu link of its own any more
      [cashier, "/app/settings/account", "/app/settings/account"],
    ] as const) {
      session.current = { user, org: { id: org.orgId, name: "محل الإعدادات" }, orgs: [] };
      session.path = path;
      const frame = html(await AppLayout({ children: <p>المحتوى</p> }));
      const marked = [...frame.matchAll(/<a [^>]*class="rail-link[^"]* here"[^>]*>/g)].map((m) => /href="([^"]+)"/.exec(m[0])![1]);
      expect(marked, path).toEqual([expected]);
    }
  });
});
