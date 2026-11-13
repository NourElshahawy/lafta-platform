// The design system of 2026-11-13 (D-REORG-003) changed how screens are laid out, not who may see
// what. These tests check the new pieces against permissions: the ERP section pills, the side menu's
// sections, and the low-stock card on the dashboard. Everything stays on the server's rules.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SYSTEMS, systemByKey, visibleLinks } from "@/modules/products/registry";
import { countStock, createItem, listWarehouses } from "@/modules/inventory/service";
import { iconFor } from "@/app/app/shell/icons";
import { Workspace } from "@/app/app/shell/workspace";
import DashboardPage from "@/app/app/page";
import { setActivities } from "@/modules/orgs/service";
import { addTeamMember, as, newOrg } from "./helpers";

const session = vi.hoisted(() => ({ current: null as null | { user: unknown; org: unknown; orgs: unknown[] }, path: "/app" }));
vi.mock("@/app/app/lib", async (original) => ({
  ...(await original<typeof import("@/app/app/lib")>()),
  requireSession: async () => session.current,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-lafta-path": session.path }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => session.path }));

const page = (html: string) => html.replace(/<!-- -->/g, "");

describe("icons", () => {
  it("every page of Booking and the ERP has a drawn icon of its own kind", () => {
    for (const key of ["booking", "erp"]) {
      for (const l of systemByKey(key)!.links) expect(iconFor(l.href), l.href).not.toBe("file");
    }
    expect(SYSTEMS.length).toBeGreaterThan(2);
  });
});

describe("the ERP section on a page", () => {
  it("shows the section's pages the member may open, and only those", async () => {
    const org = await newOrg("محل التصميم");
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    const render = async (user: typeof org.owner, path: string) => {
      session.current = { user, org: { id: org.orgId, name: "محل التصميم" }, orgs: [] };
      session.path = path;
      return page(renderToStaticMarkup(await Workspace({ systemKey: "erp", children: <p>المحتوى</p> })));
    };
    const owner = await render(org.owner, "/app/erp/pos");
    expect(owner).toContain('id="ws-title">البيع والكاشير</h1>');
    for (const label of ["الكاشير", "المبيعات", "المرتجعات"]) expect(owner).toContain(`${label}</a>`);
    expect(owner).toContain("المحتوى");

    const desk = await render(cashier, "/app/erp/pos");
    expect(desk).toContain('id="ws-title">البيع والكاشير</h1>');
    expect(desk).not.toContain("المبيعات</a>"); // sales.manage is not theirs
    expect(desk).not.toMatch(/الخزنة|التقارير المالية|المرتبات/);
    // A page of the section they may not open explains instead of showing it.
    const closed = await render(cashier, "/app/erp/treasury");
    expect(closed).toContain("محتاجة صلاحية مش عندك");
    expect(closed).not.toContain("المحتوى");
    // The menu's sections come from the same rule (visibleLinks), so a cashier gets one section.
    const sections = new Set(visibleLinks(systemByKey("erp")!, (await as(cashier, org.orgId, async (_tx, ctx) => ctx.access))).map((l) => l.groupAr).filter(Boolean));
    expect([...sections]).toEqual(["البيع والكاشير"]);
  });
});

describe("the dashboard's low-stock card", () => {
  it("lists items at or below their reorder level for whoever may see stock, and nobody else", async () => {
    const org = await newOrg("محل المخزون");
    // The card shows where stock matters to the company's activity (D-UX-ADAPT-001), as the count does.
    await as(org.owner, org.orgId, (tx, ctx) => setActivities(tx, ctx, { primary: "retail", secondary: [] }));
    await as(org.owner, org.orgId, async (tx, ctx) => {
      const wh = (await listWarehouses(tx, ctx))[0]!.id;
      const low = await createItem(tx, ctx, { name: "مفتاح كهربائي مفرد", salePrice: 2500, reorderLevel: 10 });
      const fine = await createItem(tx, ctx, { name: "لمبة كتير", salePrice: 1000, reorderLevel: 2 });
      await countStock(tx, ctx, { warehouseId: wh, reason: "رصيد أول المدة", lines: [{ itemId: low, counted: 3, unitCost: 1500 }, { itemId: fine, counted: 50, unitCost: 500 }] });
    });
    const provider = await addTeamMember(org, "provider", org.branchId);
    const render = async (user: typeof org.owner) => {
      session.current = { user, org: { id: org.orgId, name: "محل المخزون" }, orgs: [] };
      session.path = "/app";
      return page(renderToStaticMarkup(await DashboardPage({ searchParams: Promise.resolve({}) })));
    };
    const owner = await render(org.owner);
    expect(owner).toContain("مفتاح كهربائي مفرد");
    expect(owner).not.toContain("لمبة كتير");
    const other = await render(provider);
    expect(other).not.toContain("مفتاح كهربائي مفرد");
  });
});
