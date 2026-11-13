// The LAFTA marketplace: a public directory of businesses that choose to be
// listed. Visitors search by category, city and name, see how to reach each
// business (call, WhatsApp, its website and online store when published), and
// can send an inquiry that lands in that business's CRM as a lead.
import { isOffered } from "@/modules/products/activation";
import { notFound as notFoundOffer } from "@/server/kernel/errors";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { requireInAnyBranch } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError } from "@/server/kernel/errors";
import { lockLeadDedupe, normPhone } from "@/modules/crm/service";
import { notify } from "@/modules/notifications/service";

export const CATEGORIES = {
  clinic: "عيادات ومراكز طبية",
  dental: "أسنان",
  beauty: "صالونات وتجميل",
  fitness: "جيم ورياضة",
  food: "مطاعم وكافيهات",
  retail: "محلات ومنتجات",
  education: "تعليم وكورسات",
  home_services: "خدمات منزلية",
  auto: "سيارات",
  other: "خدمات تانية",
} as const;
export type Category = keyof typeof CATEGORIES;
const categoryKeys = Object.keys(CATEGORIES) as [Category, ...Category[]];

export const GOVERNORATES = [
  "القاهرة", "الجيزة", "الإسكندرية", "القليوبية", "الدقهلية", "الشرقية", "الغربية", "المنوفية", "البحيرة", "كفر الشيخ",
  "دمياط", "بورسعيد", "الإسماعيلية", "السويس", "الفيوم", "بني سويف", "المنيا", "أسيوط", "سوهاج", "قنا", "الأقصر", "أسوان",
  "البحر الأحمر", "مطروح", "شمال سيناء", "جنوب سيناء", "الوادي الجديد",
] as const;

const phone = z.string().trim().max(30).transform((v) => normPhone(v) ?? "").refine((v) => v === "" || /^\+?\d{6,15}$/.test(v), "phone");

export const listingSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/),
  category: z.enum(categoryKeys),
  city: z.string().trim().min(2).max(60),
  area: z.string().trim().max(80).default(""),
  tagline: z.string().trim().max(140).default(""),
  description: z.string().trim().max(1500).default(""),
  phone: phone.default(""),
  whatsapp: phone.default("").refine((v) => v === "" || v.replace("+", "").length >= 8, "whatsapp"),
  isListed: z.boolean().default(false),
});

export interface Listing {
  slug: string; name: string; category: Category; city: string; area: string; tagline: string; description: string;
  phone: string; whatsapp: string; isListed: boolean;
}

type ListingRow = {
  slug: string; name: string; category: Category; city: string; area: string; tagline: string; description: string;
  phone: string; whatsapp: string; is_listed: boolean;
};
const toListing = (x: ListingRow): Listing => ({
  slug: x.slug, name: x.name, category: x.category, city: x.city, area: x.area, tagline: x.tagline, description: x.description,
  phone: x.phone, whatsapp: x.whatsapp, isListed: x.is_listed,
});

export async function getListing(tx: Tx, ctx: Ctx): Promise<Listing | null> {
  requireInAnyBranch(ctx.access, "market.manage");
  const r = await tx.query<ListingRow>("SELECT * FROM marketplace_listings WHERE org_id = app_current_org()");
  return r.rows[0] ? toListing(r.rows[0]) : null;
}

/** Creates or updates this organization's listing. Listing it needs a way to reach the business. */
export async function saveListing(tx: Tx, ctx: Ctx, input: z.input<typeof listingSchema>): Promise<void> {
  requireInAnyBranch(ctx.access, "market.manage");
  const d = listingSchema.parse(input);
  if (d.isListed && !d.phone && !d.whatsapp) {
    const links = await tx.query(
      `SELECT 1 FROM site_directory WHERE org_id = app_current_org() AND is_published
        UNION ALL SELECT 1 FROM store_directory WHERE org_id = app_current_org() AND is_published`,
    );
    if (!links.rowCount) throw new AppError(400, "no_contact", "add a phone, WhatsApp, a published website or store before listing");
  }
  try {
    await tx.query(
      `INSERT INTO marketplace_listings (org_id, slug, name, category, city, area, tagline, description, phone, whatsapp, is_listed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (org_id) DO UPDATE SET slug = EXCLUDED.slug, name = EXCLUDED.name, category = EXCLUDED.category, city = EXCLUDED.city,
         area = EXCLUDED.area, tagline = EXCLUDED.tagline, description = EXCLUDED.description, phone = EXCLUDED.phone,
         whatsapp = EXCLUDED.whatsapp, is_listed = EXCLUDED.is_listed, updated_at = now()`,
      [ctx.orgId, d.slug, d.name, d.category, d.city, d.area, d.tagline, d.description, d.phone, d.whatsapp, d.isListed],
    );
  } catch (e) {
    if ((e as { code?: string; constraint?: string }).constraint === "marketplace_listings_slug_key") {
      throw new AppError(409, "slug_taken", "this address is used by another business");
    }
    throw e;
  }
  await audit(tx, ctx, "market.save", "organization", ctx.orgId, { listed: d.isListed, category: d.category });
}

export interface PublicListing {
  slug: string; name: string; category: Category; categoryAr: string; city: string; area: string; tagline: string; description: string;
  phone: string; whatsapp: string; siteSlug: string | null; storeSlug: string | null;
}

const PUBLIC_SELECT = `SELECT m.slug, m.name, m.category, m.city, m.area, m.tagline, m.description, m.phone, m.whatsapp,
                              sd.slug AS site_slug, st.slug AS store_slug
                         FROM marketplace_listings m
                         LEFT JOIN site_directory sd ON sd.org_id = m.org_id AND sd.is_published
                         LEFT JOIN store_directory st ON st.org_id = m.org_id AND st.is_published
                        WHERE m.is_listed AND app_product_enabled(m.org_id, 'marketplace')`;
type PublicRow = ListingRow & { site_slug: string | null; store_slug: string | null };
const toPublic = (x: PublicRow): PublicListing => ({
  ...toListing(x), categoryAr: CATEGORIES[x.category], siteSlug: x.site_slug, storeSlug: x.store_slug,
});

export const searchSchema = z.object({
  q: z.string().trim().max(80).default(""),
  category: z.enum(categoryKeys).optional().catch(undefined),
  city: z.string().trim().max(60).default(""),
});

/** Public search. Runs without an organization: only listed businesses are visible. */
export async function searchListings(tx: Tx, input: z.input<typeof searchSchema>): Promise<PublicListing[]> {
  if (!isOffered("marketplace")) return []; // deferred on the platform
  const d = searchSchema.parse(input);
  const like = d.q ? `%${d.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const r = await tx.query<PublicRow>(
    `${PUBLIC_SELECT}
       AND ($1::text IS NULL OR m.category = $1)
       AND ($2::text = '' OR m.city = $2)
       AND ($3::text IS NULL OR m.name ILIKE $3 OR m.tagline ILIKE $3 OR m.area ILIKE $3 OR m.description ILIKE $3)
     ORDER BY m.updated_at DESC LIMIT 60`,
    [d.category ?? null, d.city, like],
  );
  return r.rows.map(toPublic);
}

export async function publicListing(tx: Tx, slug: string): Promise<PublicListing | null> {
  if (!isOffered("marketplace")) return null;
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) return null;
  const r = await tx.query<PublicRow>(`${PUBLIC_SELECT} AND m.slug = $1`, [slug]);
  return r.rows[0] ? toPublic(r.rows[0]) : null;
}

/** Cities that have at least one listed business, for the search filter. */
export async function listedCities(tx: Tx): Promise<string[]> {
  if (!isOffered("marketplace")) return [];
  const r = await tx.query<{ city: string }>("SELECT DISTINCT city FROM marketplace_listings WHERE is_listed AND app_product_enabled(org_id, 'marketplace') ORDER BY city");
  return r.rows.map((x) => x.city);
}

export const inquirySchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(30).transform((v) => normPhone(v)).refine((v) => !!v && /^\+?\d{8,15}$/.test(v), "phone"),
  message: z.string().trim().min(2).max(2000),
});

/**
 * A visitor asks a listed business something. Enters that business's
 * organization and adds a CRM lead (source "marketplace"). The same phone with
 * an open lead adds nothing, so repeated sends are harmless.
 */
export async function sendInquiry(
  tx: Tx, enterOrg: (orgId: string) => Promise<void>, slug: string, input: z.input<typeof inquirySchema>,
): Promise<{ sent: boolean; duplicate: boolean }> {
  if (!isOffered("marketplace")) throw notFoundOffer("listing");
  const d = inquirySchema.parse(input);
  const r = await tx.query<{ org_id: string }>(
    "SELECT org_id FROM marketplace_listings WHERE slug = $1 AND is_listed AND app_product_enabled(org_id, 'marketplace')", [slug]);
  if (!r.rows[0]) return { sent: false, duplicate: false };
  await enterOrg(r.rows[0].org_id);
  await lockLeadDedupe(tx);
  const dup = await tx.query("SELECT 1 FROM crm_leads WHERE status IN ('new', 'qualified') AND phone = $1 LIMIT 1", [d.phone]);
  if (dup.rowCount) return { sent: true, duplicate: true };
  await tx.query(
    "INSERT INTO crm_leads (org_id, name, phone, source, interest) VALUES (app_current_org(), $1, $2, 'marketplace', $3)",
    [d.name, d.phone, d.message],
  );
  await notify(tx, { kind: "lead_marketplace", permission: "crm.manage", title: `عميل محتمل من دليل لفتة: ${d.name}`, body: d.message ?? "", href: "/app/crm" });
  return { sent: true, duplicate: false };
}

export interface MarketSummary { hasListing: boolean; listed: boolean; slug: string | null; leads30d: number; openLeads: number }

export async function marketSummary(tx: Tx, ctx: Ctx): Promise<MarketSummary> {
  requireInAnyBranch(ctx.access, "market.manage");
  const r = await tx.query<{ slug: string | null; listed: boolean | null; leads: number; open: number }>(
    `SELECT (SELECT slug FROM marketplace_listings WHERE org_id = app_current_org()) AS slug,
            (SELECT is_listed FROM marketplace_listings WHERE org_id = app_current_org()) AS listed,
            (SELECT count(*)::int FROM crm_leads WHERE source = 'marketplace' AND created_at > now() - interval '30 days') AS leads,
            (SELECT count(*)::int FROM crm_leads WHERE source = 'marketplace' AND status = 'new') AS open`,
  );
  const x = r.rows[0]!;
  return { hasListing: x.slug !== null, listed: !!x.listed, slug: x.slug, leads30d: x.leads, openLeads: x.open };
}
