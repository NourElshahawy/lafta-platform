// Track 2 (UX) guards on the server: a product that is off is closed for
// everyone whatever the URL (screens, API, public pages), its data is kept,
// other companies are not affected; branch context never shows another
// branch's numbers; search finds only what the member may read.
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { AppError } from "@/server/kernel/errors";
import { withUser, withVisitor } from "@/server/kernel/db";
import { createSession, type User } from "@/modules/identity/service";
import { createBranch } from "@/modules/orgs/service";
import { createProvider } from "@/modules/catalog/service";
import { createBooking, setBookingStatus } from "@/modules/booking/service";
import { issueInvoiceForBooking } from "@/modules/billing/service";
import { todaySummary } from "@/modules/dashboard/service";
import { createLead, listLeads } from "@/modules/crm/service";
import { createItem, listWarehouses } from "@/modules/inventory/service";
import { openPublicStore, saveStore } from "@/modules/store/service";
import { saveListing, searchListings } from "@/modules/marketplace/service";
import { disabledProducts, setProductEnabled } from "@/modules/products/activation";
import { search } from "@/modules/search/service";
import { SYSTEMS, workspaceState } from "@/modules/products/registry";
import { loadAccess } from "@/server/kernel/access";
import * as products from "@/app/api/orgs/[orgId]/products/route";
import * as crmLeads from "@/app/api/orgs/[orgId]/crm/leads/route";
import * as searchRoute from "@/app/api/orgs/[orgId]/search/route";
import { addTeamMember, as, futureSlot, newOrg, seedCatalog } from "./helpers";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `error:${(e as Error).message}`));
let n = 0;
const slug = (p: string) => `${p}-${Date.now().toString(36)}-${n++}`;

async function cookieFor(user: User): Promise<string> {
  return `lafta_session=${await withUser(null, (tx) => createSession(tx, user.id))}`;
}
function req(method: string, url: string, cookie: string, body?: unknown) {
  const headers: Record<string, string> = { host: "app.lafta.test", cookie };
  if (body !== undefined) { headers["content-type"] = "application/json"; headers.origin = "http://app.lafta.test"; }
  return new NextRequest(`http://app.lafta.test${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
const params = <P extends Record<string, string>>(p: P) => ({ params: Promise.resolve(p) });

describe("Product activation", () => {
  it("closes a product everywhere, keeps its data, and leaves other companies alone", async () => {
    const org = await newOrg("شركة منتجات");
    const other = await newOrg("شركة تانية منتجات");
    const manager = await addTeamMember(org, "admin");
    const { id: leadId } = await as(org.owner, org.orgId, (tx, ctx) => createLead(tx, ctx, { name: "عميل قبل القفل", phone: "01001234567" }));
    await as(other.owner, other.orgId, (tx, ctx) => createLead(tx, ctx, { name: "عميل الشركة التانية", phone: "01007654321" }));
    const c = { owner: await cookieFor(org.owner), manager: await cookieFor(manager) };
    const base = `/api/orgs/${org.orgId}`;

    // Only the owner (org.manage) may switch products; an admin cannot.
    expect(await code(as(manager, org.orgId, (tx, ctx) => setProductEnabled(tx, ctx, { product: "crm", enabled: false })))).toBe("forbidden");
    expect((await products.POST(req("POST", `${base}/products`, c.manager, { product: "crm", enabled: false }), params({ orgId: org.orgId }))).status).toBe(403);
    expect((await products.POST(req("POST", `${base}/products`, c.owner, { product: "crm", enabled: false }), params({ orgId: org.orgId }))).status).toBe(200);
    expect(await as(org.owner, org.orgId, (tx) => disabledProducts(tx))).toEqual(new Set(["crm"]));

    // Closed for everyone, the owner included, from the service and the API.
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => listLeads(tx, ctx)))).toBe("forbidden");
    expect(await code(as(manager, org.orgId, (tx, ctx) => createLead(tx, ctx, { name: "بعد القفل" })))).toBe("forbidden");
    expect((await crmLeads.GET(req("GET", `${base}/crm/leads`, c.owner), params({ orgId: org.orgId }))).status).toBe(403);
    const access = await as(org.owner, org.orgId, async (tx) => loadAccess(tx, org.owner.id));
    expect(workspaceState(SYSTEMS.find((s) => s.key === "crm")!, access!)).toBe("off");
    // Search does not reach into it either.
    expect(await as(org.owner, org.orgId, (tx, ctx) => search(tx, ctx, { q: "عميل قبل" }))).toEqual([]);

    // Other company: untouched.
    expect((await as(other.owner, other.orgId, (tx, ctx) => listLeads(tx, ctx))).map((l) => l.name)).toEqual(["عميل الشركة التانية"]);

    // Data kept: on again, the lead is there; the switch is audited.
    await as(org.owner, org.orgId, (tx, ctx) => setProductEnabled(tx, ctx, { product: "crm", enabled: true }));
    expect((await as(org.owner, org.orgId, (tx, ctx) => listLeads(tx, ctx))).map((l) => l.id)).toEqual([leadId]);
    const audits = await as(org.owner, org.orgId, (tx) => tx.query<{ action: string }>("SELECT action FROM audit_log WHERE action IN ('product.enable', 'product.disable') ORDER BY id"));
    expect(audits.rows.map((r) => r.action)).toEqual(["product.disable", "product.enable"]);
    // Bad input is refused.
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => setProductEnabled(tx, ctx, { product: "nope" as never, enabled: false })))).not.toBe("ok");
  });

  it("stops the public store and the directory listing of a company that switched them off", async () => {
    const org = await newOrg("محل عام");
    const shop = slug("shop");
    const list = slug("list");
    await as(org.owner, org.orgId, async (tx, ctx) => {
      await saveStore(tx, ctx, { name: "محل عام", slug: shop, warehouseId: (await listWarehouses(tx, ctx))[0]!.id, isPublished: true });
      await saveListing(tx, ctx, { name: "محل عام للتجربة", slug: list, category: "dental", city: "المنصورة", isListed: true });
    });
    const storeOpen = () => withVisitor(async (tx, enter) => (await openPublicStore(tx, enter, shop)) !== null);
    const listed = async () => (await withVisitor((tx) => searchListings(tx, { city: "المنصورة" }))).some((l) => l.slug === list);
    expect(await storeOpen()).toBe(true);
    expect(await listed()).toBe(true);

    await as(org.owner, org.orgId, async (tx, ctx) => {
      await setProductEnabled(tx, ctx, { product: "store", enabled: false });
      await setProductEnabled(tx, ctx, { product: "marketplace", enabled: false });
    });
    expect(await storeOpen()).toBe(false);
    expect(await listed()).toBe(false);

    await as(org.owner, org.orgId, (tx, ctx) => setProductEnabled(tx, ctx, { product: "store", enabled: true }));
    expect(await storeOpen()).toBe(true);
    expect(await listed()).toBe(false);
  });
});

describe("Branch context", () => {
  it("shows a branch's numbers only to someone who may see that branch", async () => {
    const org = await newOrg("شركة فرعين لوحة");
    const cat = await seedCatalog(org);
    const branchB = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع ب" }));
    const providerB = await as(org.owner, org.orgId, (tx, ctx) => createProvider(tx, ctx, { name: "د. ب", branchId: branchB }));
    const managerA = await addTeamMember(org, "branch_manager", org.branchId);
    const cashier = await addTeamMember(org, "receptionist", org.branchId);

    // One completed booking in branch B, invoiced today (revenue is posted on the invoice date).
    const now = new Date();
    const bookingB = await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: branchB, customerId: cat.customerId, serviceId: cat.serviceId, providerId: providerB, startsAt: futureSlot(2, 10) }));
    await as(org.owner, org.orgId, async (tx, ctx) => {
      await setBookingStatus(tx, ctx, bookingB, "completed");
      await issueInvoiceForBooking(tx, ctx, bookingB);
    });

    const all = await as(org.owner, org.orgId, (tx, ctx) => todaySummary(tx, ctx, now));
    const onlyB = await as(org.owner, org.orgId, (tx, ctx) => todaySummary(tx, ctx, now, { branchId: branchB }));
    const onlyA = await as(org.owner, org.orgId, (tx, ctx) => todaySummary(tx, ctx, now, { branchId: org.branchId }));
    expect(onlyB.revenue).toBe(100000);
    expect(onlyA.revenue).toBe(0);
    expect(all.revenue).toBe(100000);

    // A branch manager of A asking for B is refused; their own view never includes B.
    expect(await code(as(managerA, org.orgId, (tx, ctx) => todaySummary(tx, ctx, now, { branchId: branchB })))).toBe("forbidden");
    const mine = await as(managerA, org.orgId, (tx, ctx) => todaySummary(tx, ctx, now));
    expect(mine.revenue).toBe(onlyA.revenue);
    // A cashier has no company numbers at all.
    expect(await code(as(cashier, org.orgId, (tx, ctx) => todaySummary(tx, ctx, now)))).toBe("forbidden");
  });
});

describe("Search", () => {
  it("finds only what the member may read, in their branches, inside their company", async () => {
    const org = await newOrg("شركة بحث");
    const cat = await seedCatalog(org);
    const branchB = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع ب بحث" }));
    const providerB = await as(org.owner, org.orgId, (tx, ctx) => createProvider(tx, ctx, { name: "د. بحث", branchId: branchB }));
    const managerA = await addTeamMember(org, "branch_manager", org.branchId);
    const provider = await addTeamMember(org, "provider", org.branchId);
    const other = await newOrg("شركة بحث تانية");
    await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "مفك زرقاوي", sku: "SRCH-1" }));
    await as(other.owner, other.orgId, (tx, ctx) => createItem(tx, ctx, { name: "مفك زرقاوي برّه", sku: "SRCH-1" }));
    await as(org.owner, org.orgId, (tx, ctx) => createLead(tx, ctx, { name: "زرقاوي محتمل" }));

    // An invoice in branch B.
    const b = await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: branchB, customerId: cat.customerId, serviceId: cat.serviceId, providerId: providerB, startsAt: futureSlot(3, 11) }));
    const inv = await as(org.owner, org.orgId, async (tx, ctx) => {
      await setBookingStatus(tx, ctx, b, "completed");
      return issueInvoiceForBooking(tx, ctx, b);
    });
    const number = await as(org.owner, org.orgId, async (tx) => (await tx.query<{ number: string }>("SELECT number FROM invoices WHERE id = $1", [inv.id])).rows[0]!.number);

    const owner = await as(org.owner, org.orgId, (tx, ctx) => search(tx, ctx, { q: "زرقاوي" }));
    expect(owner.map((h) => h.kind).sort()).toEqual(["item", "lead"]);
    expect(owner.find((h) => h.kind === "item")!.title).toBe("مفك زرقاوي"); // not the other company's item

    expect((await as(org.owner, org.orgId, (tx, ctx) => search(tx, ctx, { q: number }))).map((h) => h.id)).toEqual([inv.id]);
    // The owner looking at branch A only: the B invoice is out of view.
    expect(await as(org.owner, org.orgId, (tx, ctx) => search(tx, ctx, { q: number, branchId: org.branchId }))).toEqual([]);
    // A branch manager of A never finds B's invoice, even when asking for branch B.
    expect(await as(managerA, org.orgId, (tx, ctx) => search(tx, ctx, { q: number }))).toEqual([]);
    expect(await as(managerA, org.orgId, (tx, ctx) => search(tx, ctx, { q: number, branchId: branchB }))).toEqual([]);
    // A service provider has no customers, items or invoices to search.
    expect(await as(provider, org.orgId, (tx, ctx) => search(tx, ctx, { q: "زرقاوي" }))).toEqual([]);
    // A wildcard is text; one letter is refused.
    expect(await as(org.owner, org.orgId, (tx, ctx) => search(tx, ctx, { q: "%%" }))).toEqual([]);
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => search(tx, ctx, { q: "ز" })))).toBe("invalid");

    // The API answers the same, and a stranger gets nothing from this company.
    const p = { orgId: org.orgId };
    const owned = await (await searchRoute.GET(req("GET", `/api/orgs/${org.orgId}/search?q=${encodeURIComponent("زرقاوي")}`, await cookieFor(org.owner)), params(p))).json();
    expect(owned.hits).toHaveLength(2);
    const stranger = await searchRoute.GET(req("GET", `/api/orgs/${org.orgId}/search?q=${encodeURIComponent("زرقاوي")}`, await cookieFor(other.owner)), params(p));
    expect(stranger.status).toBe(403);
  });
});
