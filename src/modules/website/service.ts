// Website builder. One site per organization, pages made of sections.
// Editing touches the draft only. Publishing copies the draft to what visitors
// see and keeps a numbered copy, so an earlier version can be restored.
// Sections are checked against a fixed schema; everything is rendered as
// text (no HTML from the editor), and links are limited to safe kinds.
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { requireInAnyBranch } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { taxOf } from "@/server/kernel/money";
import { listServices } from "@/modules/catalog/service";
import { lockLeadDedupe, normPhone } from "@/modules/crm/service";
import { productEnabled } from "@/modules/products/activation";
import { notify } from "@/modules/notifications/service";

// --------------------------------------------------------------- sections --

/** https links, phone calls, WhatsApp, an anchor on the page, or a path inside the site. */
const link = z.string().trim().max(300).refine(
  (v) => v === "" || /^(https:\/\/[^\s<>"]+|tel:\+?\d{6,15}|#[a-z0-9-]{1,40}|\/[a-z0-9/-]{0,80})$/.test(v),
  "link",
);
const short = (max: number) => z.string().trim().max(max).default("");

export const sectionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hero"), id: z.string(), title: z.string().trim().min(1).max(120), subtitle: short(300), buttonText: short(40), buttonLink: link.default("") }),
  z.object({ type: z.literal("text"), id: z.string(), heading: short(120), body: z.string().trim().max(5000).default("") }),
  z.object({ type: z.literal("services"), id: z.string(), heading: short(120) }),
  z.object({ type: z.literal("products"), id: z.string(), heading: short(120), limit: z.number().int().min(1).max(24).default(8) }),
  z.object({ type: z.literal("contact"), id: z.string(), heading: short(120), showForm: z.boolean().default(true) }),
  z.object({
    type: z.literal("faq"), id: z.string(), heading: short(120),
    items: z.array(z.object({ q: z.string().trim().min(1).max(200), a: z.string().trim().min(1).max(1000) })).max(20).default([]),
  }),
]);
export type Section = z.infer<typeof sectionSchema>;
export type SectionType = Section["type"];
export const SECTION_TYPES: SectionType[] = ["hero", "text", "services", "products", "contact", "faq"];

function blankSection(type: SectionType): Section {
  const id = randomBytes(5).toString("hex");
  switch (type) {
    case "hero": return { type, id, title: "عنوان كبير عن نشاطك", subtitle: "", buttonText: "", buttonLink: "" };
    case "text": return { type, id, heading: "", body: "" };
    case "services": return { type, id, heading: "خدماتنا" };
    case "products": return { type, id, heading: "منتجاتنا", limit: 8 };
    case "contact": return { type, id, heading: "كلمنا", showForm: true };
    case "faq": return { type, id, heading: "أسئلة بتتكرر", items: [] };
  }
}

const parseSections = (v: unknown): Section[] => z.array(sectionSchema).max(40).parse(v);

// ------------------------------------------------------------------ site --

export const siteSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/, "slug"),
  accent: z.enum(["lime", "teal", "blue", "rose", "amber"]).default("lime"),
  phone: short(30),
  whatsapp: z.string().trim().transform((v) => v.replace(/[\s-]/g, "")).pipe(z.string().regex(/^(\+?\d{8,15})?$/, "whatsapp")).default(""),
  address: short(300),
  hours: short(200),
  seoDescription: short(300),
  isPublished: z.boolean().default(false),
});

export interface SiteView {
  id: string; name: string; slug: string; accent: string; phone: string; whatsapp: string; address: string; hours: string;
  seoDescription: string; isPublished: boolean;
}

async function readSite(tx: Tx): Promise<SiteView | null> {
  const r = await tx.query<{ id: string; name: string; slug: string; accent: string; phone: string; whatsapp: string; address: string; hours: string; seo_description: string; is_published: boolean }>(
    "SELECT id, name, slug, accent, phone, whatsapp, address, hours, seo_description, is_published FROM sites",
  );
  const s = r.rows[0];
  return s ? { id: s.id, name: s.name, slug: s.slug, accent: s.accent, phone: s.phone, whatsapp: s.whatsapp, address: s.address, hours: s.hours, seoDescription: s.seo_description, isPublished: s.is_published } : null;
}

const view = (ctx: Ctx) => requireInAnyBranch(ctx.access, "site.view");
const manage = (ctx: Ctx) => requireInAnyBranch(ctx.access, "site.manage");

export async function getSite(tx: Tx, ctx: Ctx): Promise<SiteView | null> {
  view(ctx);
  return readSite(tx);
}

/** Creates the site the first time (with a starter home page), updates it after. */
export async function saveSite(tx: Tx, ctx: Ctx, input: z.input<typeof siteSchema>): Promise<string> {
  manage(ctx);
  const d = siteSchema.parse(input);
  const taken = await tx.query<{ org_id: string }>("SELECT org_id FROM site_directory WHERE slug = $1", [d.slug]);
  if (taken.rows[0] && taken.rows[0].org_id !== ctx.orgId) throw new AppError(409, "slug_taken", "this site address is taken");
  const existing = await readSite(tx);
  let id: string;
  if (existing) {
    id = existing.id;
    if (d.isPublished) {
      const home = await tx.query("SELECT 1 FROM site_pages WHERE path = '' AND published IS NOT NULL");
      if (!home.rowCount) throw new AppError(409, "home_unpublished", "publish the home page first");
    }
    await tx.query(
      `UPDATE sites SET name = $2, slug = $3, accent = $4, phone = $5, whatsapp = $6, address = $7, hours = $8, seo_description = $9, is_published = $10
        WHERE id = $1`,
      [id, d.name, d.slug, d.accent, d.phone, d.whatsapp, d.address, d.hours, d.seoDescription, d.isPublished],
    );
    await tx.query("UPDATE site_directory SET slug = $1, is_published = $2 WHERE org_id = $3", [d.slug, d.isPublished, ctx.orgId]);
  } else {
    const r = await tx.query<{ id: string }>(
      `INSERT INTO sites (org_id, name, slug, accent, phone, whatsapp, address, hours, seo_description, is_published)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false) RETURNING id`,
      [ctx.orgId, d.name, d.slug, d.accent, d.phone, d.whatsapp, d.address, d.hours, d.seoDescription],
    );
    id = r.rows[0]!.id;
    await tx.query("INSERT INTO site_directory (slug, org_id, is_published) VALUES ($1, $2, false)", [d.slug, ctx.orgId]);
    const starter: Section[] = [
      { ...blankSection("hero"), title: d.name, subtitle: d.seoDescription } as Section,
      blankSection("services"),
      blankSection("contact"),
    ];
    await tx.query(
      "INSERT INTO site_pages (org_id, site_id, path, title, draft) VALUES ($1, $2, '', 'الرئيسية', $3)",
      [ctx.orgId, id, JSON.stringify(starter)],
    );
  }
  await audit(tx, ctx, existing ? "site.update" : "site.create", "site", id, { slug: d.slug, published: d.isPublished });
  return id;
}

// ----------------------------------------------------------------- pages --

export interface PageView {
  id: string; path: string; title: string; draft: Section[]; published: Section[] | null; publishedTitle: string | null;
  publishedVersion: number; publishedAt: string | null; showInNav: boolean; position: number; changed: boolean;
}

const toPage = (p: { id: string; path: string; title: string; draft: unknown; published: unknown; published_title: string | null; published_version: number; published_at: Date | null; show_in_nav: boolean; position: number }): PageView => {
  const draft = parseSections(p.draft);
  const published = p.published === null ? null : parseSections(p.published);
  return {
    id: p.id, path: p.path, title: p.title, draft, published, publishedTitle: p.published_title, publishedVersion: p.published_version,
    publishedAt: p.published_at?.toISOString() ?? null, showInNav: p.show_in_nav, position: p.position,
    changed: published === null || p.title !== p.published_title || JSON.stringify(draft) !== JSON.stringify(published),
  };
};

const PAGE_COLS = "id, path, title, draft, published, published_title, published_version, published_at, show_in_nav, position";

export async function listPages(tx: Tx, ctx: Ctx): Promise<PageView[]> {
  view(ctx);
  const r = await tx.query(`SELECT ${PAGE_COLS} FROM site_pages ORDER BY path <> '', position, created_at`);
  return r.rows.map(toPage);
}

export async function getPage(tx: Tx, ctx: Ctx, id: string): Promise<PageView> {
  view(ctx);
  const r = await tx.query(`SELECT ${PAGE_COLS} FROM site_pages WHERE id = $1`, [id]);
  if (!r.rows[0]) throw notFound("page");
  return toPage(r.rows[0]);
}

export const pageSchema = z.object({
  title: z.string().trim().min(1).max(80),
  path: z.string().trim().toLowerCase().regex(/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/, "path"),
  showInNav: z.boolean().default(true),
  position: z.number().int().min(0).max(1000).default(0),
});

export async function createPage(tx: Tx, ctx: Ctx, input: z.input<typeof pageSchema>): Promise<string> {
  manage(ctx);
  const d = pageSchema.parse(input);
  const site = await readSite(tx);
  if (!site) throw notFound("site");
  const r = await tx.query<{ id: string }>(
    "INSERT INTO site_pages (org_id, site_id, path, title, show_in_nav, position, draft) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
    [ctx.orgId, site.id, d.path, d.title, d.showInNav, d.position, JSON.stringify([blankSection("text")])],
  );
  return r.rows[0]!.id;
}

export async function updatePageInfo(tx: Tx, ctx: Ctx, id: string, input: { title: string; showInNav: boolean; position: number }): Promise<void> {
  manage(ctx);
  const d = pageSchema.omit({ path: true }).parse(input);
  const r = await tx.query("UPDATE site_pages SET title = $2, show_in_nav = $3, position = $4 WHERE id = $1", [id, d.title, d.showInNav, d.position]);
  if (!r.rowCount) throw notFound("page");
}

export async function deletePage(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  manage(ctx);
  const p = await tx.query<{ path: string }>("SELECT path FROM site_pages WHERE id = $1", [id]);
  if (!p.rows[0]) throw notFound("page");
  if (p.rows[0].path === "") throw invalid("the home page cannot be deleted");
  await tx.query("DELETE FROM site_pages WHERE id = $1", [id]);
  await audit(tx, ctx, "site.page_delete", "site_page", id, { path: p.rows[0].path });
}

async function lockDraft(tx: Tx, id: string): Promise<Section[]> {
  const r = await tx.query<{ draft: unknown }>("SELECT draft FROM site_pages WHERE id = $1 FOR UPDATE", [id]);
  if (!r.rows[0]) throw notFound("page");
  return parseSections(r.rows[0].draft);
}

async function saveDraft(tx: Tx, id: string, sections: Section[]) {
  await tx.query("UPDATE site_pages SET draft = $2 WHERE id = $1", [id, JSON.stringify(parseSections(sections))]);
}

export type DraftChange =
  | { op: "add"; type: SectionType }
  | { op: "update"; section: unknown }
  | { op: "move"; sectionId: string; by: -1 | 1 }
  | { op: "remove"; sectionId: string };

/** Changes the draft only; visitors keep seeing the published version. */
export async function editDraft(tx: Tx, ctx: Ctx, pageId: string, change: DraftChange): Promise<void> {
  manage(ctx);
  const sections = await lockDraft(tx, pageId);
  if (change.op === "add") {
    if (!SECTION_TYPES.includes(change.type)) throw invalid("unknown section");
    sections.push(blankSection(change.type));
  } else if (change.op === "update") {
    const s = sectionSchema.parse(change.section);
    const i = sections.findIndex((x) => x.id === s.id);
    if (i < 0 || sections[i]!.type !== s.type) throw notFound("section");
    sections[i] = s;
  } else {
    const i = sections.findIndex((x) => x.id === change.sectionId);
    if (i < 0) throw notFound("section");
    if (change.op === "remove") sections.splice(i, 1);
    else {
      const j = i + change.by;
      if (j >= 0 && j < sections.length) [sections[i], sections[j]] = [sections[j]!, sections[i]!];
    }
  }
  await saveDraft(tx, pageId, sections);
}

/** The draft becomes what visitors see, and a numbered copy is kept. */
export async function publishPage(tx: Tx, ctx: Ctx, pageId: string): Promise<number> {
  manage(ctx);
  const r = await tx.query<{ draft: unknown; title: string; published_version: number }>(
    "SELECT draft, title, published_version FROM site_pages WHERE id = $1 FOR UPDATE", [pageId],
  );
  const p = r.rows[0];
  if (!p) throw notFound("page");
  const sections = parseSections(p.draft);
  if (sections.length === 0) throw invalid("add at least one section before publishing");
  const version = p.published_version + 1;
  await tx.query(
    "INSERT INTO site_page_versions (org_id, page_id, version, title, sections, published_by) VALUES ($1, $2, $3, $4, $5, $6)",
    [ctx.orgId, pageId, version, p.title, JSON.stringify(sections), ctx.userId],
  );
  await tx.query(
    "UPDATE site_pages SET published = draft, published_title = title, published_version = $2, published_at = now() WHERE id = $1",
    [pageId, version],
  );
  await audit(tx, ctx, "site.publish", "site_page", pageId, { version });
  return version;
}

export async function pageVersions(tx: Tx, ctx: Ctx, pageId: string) {
  view(ctx);
  const r = await tx.query<{ version: number; title: string; published_at: Date; by: string | null }>(
    `SELECT v.version, v.title, v.published_at, u.name AS by FROM site_page_versions v LEFT JOIN users u ON u.id = v.published_by
      WHERE v.page_id = $1 ORDER BY v.version DESC LIMIT 30`,
    [pageId],
  );
  return r.rows.map((v) => ({ version: v.version, title: v.title, publishedAt: v.published_at.toISOString(), by: v.by }));
}

/** Brings back an earlier version: it is published again as a new version, and the draft matches it. */
export async function restoreVersion(tx: Tx, ctx: Ctx, pageId: string, version: number): Promise<number> {
  manage(ctx);
  const v = await tx.query<{ title: string; sections: unknown }>("SELECT title, sections FROM site_page_versions WHERE page_id = $1 AND version = $2", [pageId, version]);
  if (!v.rows[0]) throw notFound("version");
  await lockDraft(tx, pageId);
  await tx.query("UPDATE site_pages SET draft = $2, title = $3 WHERE id = $1", [pageId, JSON.stringify(parseSections(v.rows[0].sections)), v.rows[0].title]);
  return publishPage(tx, ctx, pageId);
}

// ---------------------------------------------------------- what is shown --

export interface SiteData {
  services: { id: string; name: string; durationMin: number; priceWithTax: number }[];
  products: { itemId: string; name: string; priceWithTax: number; imageUrl: string | null }[];
  storeSlug: string | null;
}

/** Live services and store products that service and product sections show. */
export async function siteData(tx: Tx): Promise<SiteData> {
  const services = (await listServices(tx)).map((s) => ({ id: s.id, name: s.name, durationMin: s.durationMin, priceWithTax: s.price + taxOf(s.price, s.taxBp) }));
  const st = await tx.query<{ slug: string; is_published: boolean }>("SELECT slug, is_published FROM stores");
  const storeSlug = st.rows[0]?.is_published ? st.rows[0].slug : null;
  const products = storeSlug
    ? (await tx.query<{ item_id: string; name: string; sale_price: string; tax_bp: number; image_url: string | null }>(
      `SELECT i.id AS item_id, i.name, i.sale_price, i.tax_bp, p.image_url FROM store_products p JOIN items i ON i.id = p.item_id
        WHERE p.is_published AND i.is_active AND i.sale_price > 0 ORDER BY p.position, i.name LIMIT 24`,
    )).rows.map((p) => {
      const price = Number(p.sale_price);
      return { itemId: p.item_id, name: p.name, priceWithTax: price + taxOf(price, p.tax_bp), imageUrl: p.image_url };
    })
    : [];
  return { services, products, storeSlug };
}

export interface PublicSite { site: SiteView; nav: { path: string; title: string }[] }

/** Finds a published site by its address and enters its organization. */
export async function openPublicSite(tx: Tx, enterOrg: (orgId: string) => Promise<void>, slug: string): Promise<PublicSite | null> {
  const dir = await tx.query<{ org_id: string }>("SELECT org_id FROM site_directory WHERE slug = $1 AND is_published", [slug.toLowerCase()]);
  if (!dir.rows[0]) return null;
  await enterOrg(dir.rows[0].org_id);
  if (!(await productEnabled(tx, "website"))) return null;
  const site = await readSite(tx);
  if (!site?.isPublished) return null;
  const nav = await tx.query<{ path: string; published_title: string }>(
    "SELECT path, published_title FROM site_pages WHERE published IS NOT NULL AND show_in_nav ORDER BY path <> '', position, created_at",
  );
  return { site, nav: nav.rows.map((p) => ({ path: p.path, title: p.published_title })) };
}

export async function publishedPage(tx: Tx, path: string): Promise<{ title: string; sections: Section[] } | null> {
  const r = await tx.query<{ published_title: string; published: unknown }>(
    "SELECT published_title, published FROM site_pages WHERE path = $1 AND published IS NOT NULL", [path],
  );
  return r.rows[0] ? { title: r.rows[0].published_title, sections: parseSections(r.rows[0].published) } : null;
}

export const contactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(30).optional(),
  email: z.email().max(200).optional().or(z.literal("").transform(() => undefined)),
  message: z.string().trim().min(2).max(2000),
}).refine((d) => normPhone(d.phone) || d.email, "phone or email");

/**
 * The site's contact form: becomes a CRM lead (source "website"). The same
 * phone or email with an open lead adds nothing, so repeated sends are harmless.
 */
export async function submitContact(tx: Tx, input: z.input<typeof contactSchema>): Promise<{ duplicate: boolean }> {
  const d = contactSchema.parse(input);
  const phone = normPhone(d.phone);
  const email = d.email?.toLowerCase() ?? null;
  await lockLeadDedupe(tx);
  const dup = await tx.query(
    `SELECT 1 FROM crm_leads WHERE status IN ('new', 'qualified')
        AND (($1::text IS NOT NULL AND phone = $1) OR ($2::text IS NOT NULL AND email = $2)) LIMIT 1`,
    [phone, email],
  );
  if (dup.rowCount) return { duplicate: true };
  await tx.query(
    `INSERT INTO crm_leads (org_id, name, phone, email, source, interest) VALUES (app_current_org(), $1, $2, $3, 'website', $4)`,
    [d.name, phone, email, d.message],
  );
  await notify(tx, { kind: "lead_website", permission: "crm.manage", title: `رسالة جديدة من الموقع: ${d.name}`, body: d.message ?? "", href: "/app/crm" });
  return { duplicate: false };
}

export interface SiteSummary { hasSite: boolean; published: boolean; pages: number; unpublishedChanges: number; leads30d: number }

export async function siteSummary(tx: Tx, ctx: Ctx): Promise<SiteSummary> {
  view(ctx);
  const site = await readSite(tx);
  const r = await tx.query<{ pages: number; changed: number; leads: number }>(
    `SELECT (SELECT count(*)::int FROM site_pages WHERE published IS NOT NULL) AS pages,
            (SELECT count(*)::int FROM site_pages WHERE published IS NULL OR published <> draft OR published_title <> title) AS changed,
            (SELECT count(*)::int FROM crm_leads WHERE source = 'website' AND created_by IS NULL AND created_at > now() - interval '30 days') AS leads`,
  );
  const x = r.rows[0]!;
  return { hasSite: !!site, published: !!site?.isPublished, pages: x.pages, unpublishedChanges: x.changed, leads30d: x.leads };
}
