// The side menu's new layout (2026-11-13 evening: a scrolling list, a foot with settings and the
// account, collapse on wide screens) and the light/dark switch change how things look, never who may
// see what. These tests render the real frame for an owner and for a branch cashier.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import AppLayout from "@/app/app/layout";
import { ThemeScript } from "@/app/theme";
import { addTeamMember, newOrg } from "./helpers";

const session = vi.hoisted(() => ({ current: null as null | { user: unknown; org: unknown; orgs: unknown[] }, path: "/app" }));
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

const frame = async (user: unknown, orgId: string, name: string) => {
  session.current = { user, org: { id: orgId, name }, orgs: [] };
  return renderToStaticMarkup(await AppLayout({ children: <p>المحتوى</p> })).replace(/<!-- -->/g, "");
};
const part = (html: string, cls: string) => {
  const i = html.indexOf(`class="${cls}"`);
  if (i < 0) return "";
  const end = html.indexOf("</nav>", i) > 0 && cls === "rail-nav" ? html.indexOf("</nav>", i) : html.indexOf("</aside>", i);
  return html.slice(i, end);
};

describe("the side menu", () => {
  it("lists the systems in its scrolling part and settings and the account at its foot, by permission", async () => {
    const org = await newOrg("محل القائمة");
    const owner = await frame(org.owner, org.orgId, "محل القائمة");
    const list = part(owner, "rail-nav");
    const foot = part(owner, "rail-foot");
    for (const label of ["لوحة الشركة", "المخازن والحسابات (ERP)", "البيع والكاشير", "الحسابات والخزنة", "الحجوزات", "العملاء"]) expect(list).toContain(`<span class="label">${label}</span>`);
    // The systems catalog left the daily menu (founder direction of 2026-11-14); it stays a settings tab.
    expect(owner).not.toContain("استكشف الأنظمة");
    expect(foot).toContain("الشركة والفريق");
    expect(foot).toContain("rail-account");
    // Every menu link keeps its words (for screen readers when collapsed) and a tooltip.
    const links = owner.match(/<a [^>]*class="rail-link[^"]*"[^>]*>/g) ?? [];
    expect(links.length).toBeGreaterThan(8);
    for (const a of links) expect(a).toMatch(/title="[^"]+"/);
    // The approved logo (pack V2): the light and dark horizontal files and the mark for the collapsed menu,
    // from public/brand, never a drawn approximation.
    for (const f of ["lafta-horizontal-light.png", "lafta-horizontal-dark.png", "lafta-mark-light.png", "lafta-mark-dark.png"]) expect(owner).toContain(`src="/brand/${f}"`);
    expect(owner).not.toContain("brand-name");
    expect(owner).toContain('class="rail-toggle"');
    expect(owner).toContain("theme-toggle");

    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    const desk = await frame(cashier, org.orgId, "محل القائمة");
    expect(part(desk, "rail-nav")).toContain("البيع والكاشير");
    expect(desk).not.toMatch(/الحسابات والخزنة|التقارير|استكشف الأنظمة/);
    expect(part(desk, "rail-foot")).toContain("rail-account");
  });
});

describe("the light/dark switch", () => {
  it("runs before paint, follows the device until a choice is saved, and keeps companies' public pages light", () => {
    const html = renderToStaticMarkup(<ThemeScript />);
    expect(html).toContain("<script>");
    expect(html).toContain("lafta-theme");
    expect(html).toContain("prefers-color-scheme: dark");
    expect(html).toContain("(s|w|portal|market)");
    expect(html).toContain("lafta-rail");
    expect(html).not.toMatch(/fetch|XMLHttpRequest|document\.cookie/); // a display preference only, never sent anywhere
  });
});
