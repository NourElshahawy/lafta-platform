import { describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg, seedCatalog } from "./helpers";
import { withVisitor } from "@/server/kernel/db";
import { listLeads, listTickets } from "@/modules/crm/service";
import {
  createPage, editDraft, getPage, listPages, openPublicSite, pageVersions, publishedPage, publishPage, restoreVersion, saveSite, siteData,
  siteSummary, submitContact, type Section,
} from "@/modules/website/service";
import { activePortalLinks, createPortalLink, openPortal, openPortalTicket, portalView, revokePortalLinks } from "@/modules/portal/service";

let n = 0;
const slug = () => `site-${Date.now().toString(36)}-${n++}`;

const visitSite = <T>(s: string, fn: (tx: Parameters<Parameters<typeof withVisitor>[0]>[0]) => Promise<T>) =>
  withVisitor(async (tx, enter) => {
    if (!(await openPublicSite(tx, enter, s))) throw new Error("no site");
    return fn(tx);
  });

describe("website builder", () => {
  it("edits stay in the draft until published, and an earlier version can be brought back", async () => {
    const org = await newOrg("عيادة د. سارة");
    await seedCatalog(org);
    const s = slug();
    await as(org.owner, org.orgId, (tx, ctx) => saveSite(tx, ctx, { name: "عيادة د. سارة", slug: s, phone: "0223456789" }));
    const home = (await as(org.owner, org.orgId, (tx, ctx) => listPages(tx, ctx)))[0]!;
    expect(home.draft.map((x) => x.type)).toEqual(["hero", "services", "contact"]);

    // The site cannot go live before the home page is published.
    await expect(as(org.owner, org.orgId, (tx, ctx) => saveSite(tx, ctx, { name: "x", slug: s, isPublished: true }))).rejects.toMatchObject({ code: "home_unpublished" });
    expect(await as(org.owner, org.orgId, (tx, ctx) => publishPage(tx, ctx, home.id))).toBe(1);
    await as(org.owner, org.orgId, (tx, ctx) => saveSite(tx, ctx, { name: "عيادة د. سارة", slug: s, isPublished: true }));
    expect((await visitSite(s, (tx) => publishedPage(tx, "")))!.sections[0]).toMatchObject({ type: "hero", title: "عيادة د. سارة" });

    const hero = home.draft[0] as Extract<Section, { type: "hero" }>;
    await as(org.owner, org.orgId, (tx, ctx) => editDraft(tx, ctx, home.id, { op: "update", section: { ...hero, title: "ابتسامتك تهمنا" } }));
    // Visitors still see version 1.
    expect((await visitSite(s, (tx) => publishedPage(tx, "")))!.sections[0]).toMatchObject({ title: "عيادة د. سارة" });
    expect((await as(org.owner, org.orgId, (tx, ctx) => getPage(tx, ctx, home.id))).changed).toBe(true);
    await as(org.owner, org.orgId, (tx, ctx) => publishPage(tx, ctx, home.id));
    expect((await visitSite(s, (tx) => publishedPage(tx, "")))!.sections[0]).toMatchObject({ title: "ابتسامتك تهمنا" });

    expect((await as(org.owner, org.orgId, (tx, ctx) => pageVersions(tx, ctx, home.id))).map((v) => v.version)).toEqual([2, 1]);
    expect(await as(org.owner, org.orgId, (tx, ctx) => restoreVersion(tx, ctx, home.id, 1))).toBe(3);
    expect((await visitSite(s, (tx) => publishedPage(tx, "")))!.sections[0]).toMatchObject({ title: "عيادة د. سارة" });
    // History cannot be rewritten.
    await expect(as(org.owner, org.orgId, (tx) => tx.query("UPDATE site_page_versions SET title = 'x'"))).rejects.toThrow();

    // The services section reads the live catalog: 1,000 + 14%.
    expect((await visitSite(s, (tx) => siteData(tx))).services[0]).toMatchObject({ priceWithTax: 114000 });
  });

  it("rejects unsafe links and unknown sections, and keeps unpublished pages hidden", async () => {
    const org = await newOrg();
    const s = slug();
    await as(org.owner, org.orgId, (tx, ctx) => saveSite(tx, ctx, { name: "صالون", slug: s }));
    const home = (await as(org.owner, org.orgId, (tx, ctx) => listPages(tx, ctx)))[0]!;
    const hero = home.draft[0] as Extract<Section, { type: "hero" }>;
    for (const bad of ["javascript:alert(1)", "http://plain.example", "data:text/html,x", "//evil.example"]) {
      await expect(as(org.owner, org.orgId, (tx, ctx) => editDraft(tx, ctx, home.id, { op: "update", section: { ...hero, buttonLink: bad } }))).rejects.toThrow();
    }
    await as(org.owner, org.orgId, (tx, ctx) => editDraft(tx, ctx, home.id, { op: "update", section: { ...hero, buttonLink: "https://wa.me/201001234567" } }));
    await expect(as(org.owner, org.orgId, (tx, ctx) => editDraft(tx, ctx, home.id, { op: "add", type: "script" as never }))).rejects.toThrow();

    await as(org.owner, org.orgId, (tx, ctx) => publishPage(tx, ctx, home.id));
    await as(org.owner, org.orgId, (tx, ctx) => saveSite(tx, ctx, { name: "صالون", slug: s, isPublished: true }));
    const about = await as(org.owner, org.orgId, (tx, ctx) => createPage(tx, ctx, { title: "مين إحنا", path: "about" }));
    expect(await visitSite(s, (tx) => publishedPage(tx, "about"))).toBeNull();
    await as(org.owner, org.orgId, (tx, ctx) => publishPage(tx, ctx, about));
    expect(await visitSite(s, (tx) => publishedPage(tx, "about"))).not.toBeNull();
    const nav = await withVisitor((tx, enter) => openPublicSite(tx, enter, s));
    expect(nav!.nav.map((x) => x.path)).toEqual(["", "about"]);

    await expect(as(org.owner, org.orgId, (tx, ctx) => createPage(tx, ctx, { title: "تاني", path: "about" }))).rejects.toMatchObject({ code: "duplicate" });
    const other = await newOrg();
    await expect(as(other.owner, other.orgId, (tx, ctx) => saveSite(tx, ctx, { name: "y", slug: s }))).rejects.toMatchObject({ code: "slug_taken" });
  });

  it("the contact form becomes a CRM lead, once per person", async () => {
    const org = await newOrg();
    const s = slug();
    await as(org.owner, org.orgId, async (tx, ctx) => {
      await saveSite(tx, ctx, { name: "مركز", slug: s });
      await publishPage(tx, ctx, (await listPages(tx, ctx))[0]!.id);
      await saveSite(tx, ctx, { name: "مركز", slug: s, isPublished: true });
    });
    const msg = { name: "خالد", phone: "0100 555 1234", message: "عايز أحجز كشف الأسبوع الجاي" };
    expect(await visitSite(s, (tx) => submitContact(tx, msg))).toEqual({ duplicate: false });
    expect(await visitSite(s, (tx) => submitContact(tx, msg))).toEqual({ duplicate: true });
    await expect(visitSite(s, (tx) => submitContact(tx, { name: "x y", message: "hi" }))).rejects.toThrow();
    const leads = await as(org.owner, org.orgId, (tx, ctx) => listLeads(tx, ctx));
    expect(leads).toEqual([expect.objectContaining({ name: "خالد", source: "website", phone: "01005551234" })]);
    expect(await as(org.owner, org.orgId, (tx, ctx) => siteSummary(tx, ctx))).toMatchObject({ published: true, pages: 1, leads30d: 1 });
  });

  it("only site managers can edit", async () => {
    const org = await newOrg();
    const r = await addTeamMember(org, "receptionist", org.branchId);
    await expect(as(r, org.orgId, (tx, ctx) => saveSite(tx, ctx, { name: "x", slug: slug() }))).rejects.toMatchObject({ status: 403 });
  });
});

describe("customer portal", () => {
  it("a link shows only its own customer's records and can be revoked", async () => {
    const org = await newOrg();
    const { customerId } = await seedCatalog(org);
    const other = await as(org.owner, org.orgId, async (tx) =>
      (await tx.query<{ id: string }>("INSERT INTO customers (org_id, name, phone) VALUES (app_current_org(), 'غيره', '0111') RETURNING id")).rows[0]!.id);
    await as(org.owner, org.orgId, (tx) => tx.query(
      "INSERT INTO crm_tickets (org_id, customer_id, subject, created_by) VALUES (app_current_org(), $1, 'تذكرة عميل تاني', app_current_user())", [other]));

    const link = await as(org.owner, org.orgId, (tx, ctx) => createPortalLink(tx, ctx, customerId));
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Only the hash is stored.
    const stored = await as(org.owner, org.orgId, (tx) => tx.query<{ token_hash: string }>("SELECT token_hash FROM portal_links"));
    expect(stored.rows[0]!.token_hash).not.toContain(link.token);

    const seen = await withVisitor(async (tx, enter) => {
      const s = await openPortal(tx, enter, link.token);
      if (!s) return null;
      await openPortalTicket(tx, s, { subject: "عايز أغير ميعاد الكشف" });
      return portalView(tx, s);
    });
    expect(seen!.tickets.map((t) => t.subject)).toEqual(["عايز أغير ميعاد الكشف"]);
    const tickets = await as(org.owner, org.orgId, (tx, ctx) => listTickets(tx, ctx, { customerId }));
    expect(tickets[0]).toMatchObject({ subject: "عايز أغير ميعاد الكشف", channel: "website" });

    expect(await as(org.owner, org.orgId, (tx, ctx) => activePortalLinks(tx, ctx, customerId))).toMatchObject({ count: 1 });
    expect(await as(org.owner, org.orgId, (tx, ctx) => revokePortalLinks(tx, ctx, customerId))).toBe(1);
    expect(await withVisitor((tx, enter) => openPortal(tx, enter, link.token))).toBeNull();
    expect(await withVisitor((tx, enter) => openPortal(tx, enter, "x".repeat(43)))).toBeNull();
  });

  it("an expired link does not open, and a receptionist cannot make links without CRM rights", async () => {
    const org = await newOrg();
    const { customerId } = await seedCatalog(org);
    const link = await as(org.owner, org.orgId, (tx, ctx) => createPortalLink(tx, ctx, customerId, 1));
    // Expire it as the database owner would (the app role cannot move expiry).
    const { ownerPool } = await import("./helpers");
    await ownerPool.query("ALTER TABLE portal_links NO FORCE ROW LEVEL SECURITY");
    await ownerPool.query("UPDATE portal_links SET expires_at = now() - interval '1 minute' WHERE customer_id = $1", [customerId]);
    await ownerPool.query("ALTER TABLE portal_links FORCE ROW LEVEL SECURITY");
    expect(await withVisitor((tx, enter) => openPortal(tx, enter, link.token))).toBeNull();

    const provider = await addTeamMember(org, "provider", org.branchId);
    await expect(as(provider, org.orgId, (tx, ctx) => createPortalLink(tx, ctx, customerId))).rejects.toMatchObject({ status: 403 });
  });
});
