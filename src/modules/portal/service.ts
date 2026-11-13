// Customer portal. Staff create a private link for one customer; the link
// carries a random secret and only its SHA-256 is stored. With the link the
// customer sees their own bookings, invoices, online orders and support
// tickets, and can open a new ticket. Every query here is filtered by the
// link's customer, on top of row level security for the organization.
import { isOffered } from "@/modules/products/activation";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { requireInAnyBranch } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, notFound } from "@/server/kernel/errors";
import { toMinor } from "@/server/kernel/money";
import { notify } from "@/modules/notifications/service";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Makes a new link (valid for `days`). The secret is returned once and never stored. */
export async function createPortalLink(tx: Tx, ctx: Ctx, customerId: string, days = 30): Promise<{ token: string; expiresAt: string }> {
  requireInAnyBranch(ctx.access, "crm.manage");
  const c = await tx.query("SELECT 1 FROM customers WHERE id = $1", [customerId]);
  if (!c.rowCount) throw notFound("customer");
  const token = randomBytes(32).toString("base64url");
  const h = hash(token);
  const r = await tx.query<{ expires_at: Date }>(
    `INSERT INTO portal_links (org_id, customer_id, token_hash, expires_at, created_by)
     VALUES ($1, $2, $3, now() + make_interval(days => $4), $5) RETURNING expires_at`,
    [ctx.orgId, customerId, h, Math.min(90, Math.max(1, days)), ctx.userId],
  );
  await tx.query("INSERT INTO portal_directory (token_hash, org_id) VALUES ($1, $2)", [h, ctx.orgId]);
  await audit(tx, ctx, "portal.link", "customer", customerId, { days });
  return { token, expiresAt: r.rows[0]!.expires_at.toISOString() };
}

/** Stops every link of this customer. */
export async function revokePortalLinks(tx: Tx, ctx: Ctx, customerId: string): Promise<number> {
  requireInAnyBranch(ctx.access, "crm.manage");
  const r = await tx.query<{ token_hash: string }>(
    "UPDATE portal_links SET revoked_at = now() WHERE customer_id = $1 AND revoked_at IS NULL RETURNING token_hash", [customerId],
  );
  if (r.rows.length) await tx.query("DELETE FROM portal_directory WHERE token_hash = ANY($1)", [r.rows.map((x) => x.token_hash)]);
  await audit(tx, ctx, "portal.revoke", "customer", customerId, { links: r.rows.length });
  return r.rows.length;
}

export async function activePortalLinks(tx: Tx, ctx: Ctx, customerId: string): Promise<{ count: number; expiresAt: string | null }> {
  requireInAnyBranch(ctx.access, "crm.view");
  const r = await tx.query<{ n: number; last: Date | null }>(
    "SELECT count(*)::int AS n, max(expires_at) AS last FROM portal_links WHERE customer_id = $1 AND revoked_at IS NULL AND expires_at > now()",
    [customerId],
  );
  return { count: r.rows[0]!.n, expiresAt: r.rows[0]!.last?.toISOString() ?? null };
}

export interface PortalSession { customerId: string; customerName: string; orgName: string }

/** Opens the portal for a link: enters its organization and returns the customer, or null when the link is not valid. */
export async function openPortal(tx: Tx, enterOrg: (orgId: string) => Promise<void>, token: string): Promise<PortalSession | null> {
  if (!TOKEN.test(token)) return null;
  const h = hash(token);
  const dir = await tx.query<{ org_id: string }>("SELECT org_id FROM portal_directory WHERE token_hash = $1", [h]);
  if (!dir.rows[0]) return null;
  await enterOrg(dir.rows[0].org_id);
  // The customer portal is part of the website product.
  if (!isOffered("website")) return null; // the website and portal are deferred on the platform
  if (!(await tx.query<{ on: boolean }>("SELECT app_product_enabled(app_current_org(), 'website') AS on")).rows[0]!.on) return null;
  const l = await tx.query<{ customer_id: string; name: string; org: string }>(
    `SELECT l.customer_id, c.name, o.name AS org FROM portal_links l JOIN customers c ON c.id = l.customer_id
       JOIN organizations o ON o.id = l.org_id
      WHERE l.token_hash = $1 AND l.revoked_at IS NULL AND l.expires_at > now()`,
    [h],
  );
  const row = l.rows[0];
  if (!row) return null;
  await tx.query("UPDATE portal_links SET last_used_at = now() WHERE token_hash = $1", [h]);
  return { customerId: row.customer_id, customerName: row.name, orgName: row.org };
}

export interface PortalView {
  bookings: { id: string; serviceName: string; branchName: string; startsAt: string; status: string }[];
  invoices: { number: string; issueDate: string; total: number; paid: number; status: string }[];
  orders: { number: string; status: string; total: number; createdAt: string; storeSlug: string; token: string }[];
  tickets: { subject: string; status: string; resolution: string | null; createdAt: string }[];
}

export async function portalView(tx: Tx, s: PortalSession): Promise<PortalView> {
  const b = await tx.query<{ id: string; service: string; branch: string; starts_at: Date; status: string }>(
    `SELECT bk.id, sv.name AS service, br.name AS branch, bk.starts_at, bk.status FROM bookings bk
       JOIN services sv ON sv.id = bk.service_id JOIN branches br ON br.id = bk.branch_id
      WHERE bk.customer_id = $1 ORDER BY bk.starts_at DESC LIMIT 30`,
    [s.customerId],
  );
  const i = await tx.query<{ number: string; issue_date: string; total: string; paid: string; status: string }>(
    `SELECT number, to_char(issue_date, 'YYYY-MM-DD') AS issue_date, total, paid, status FROM invoices
      WHERE customer_id = $1 AND status <> 'draft' ORDER BY issue_date DESC, number DESC LIMIT 30`,
    [s.customerId],
  );
  const o = await tx.query<{ number: string; status: string; total: string; created_at: Date; slug: string; public_token: string }>(
    `SELECT o.number, o.status, o.total, o.created_at, st.slug, o.public_token FROM store_orders o JOIN stores st ON st.id = o.store_id
      WHERE o.customer_id = $1 ORDER BY o.created_at DESC LIMIT 30`,
    [s.customerId],
  );
  const t = await tx.query<{ subject: string; status: string; resolution: string | null; created_at: Date }>(
    "SELECT subject, status, resolution, created_at FROM crm_tickets WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 30",
    [s.customerId],
  );
  return {
    bookings: b.rows.map((x) => ({ id: x.id, serviceName: x.service, branchName: x.branch, startsAt: x.starts_at.toISOString(), status: x.status })),
    invoices: i.rows.map((x) => ({ number: x.number, issueDate: x.issue_date, total: toMinor(x.total), paid: toMinor(x.paid), status: x.status })),
    orders: o.rows.map((x) => ({ number: x.number, status: x.status, total: toMinor(x.total), createdAt: x.created_at.toISOString(), storeSlug: x.slug, token: x.public_token })),
    tickets: t.rows.map((x) => ({ subject: x.subject, status: x.status, resolution: x.resolution, createdAt: x.created_at.toISOString() })),
  };
}

export const portalTicketSchema = z.object({ subject: z.string().trim().min(2).max(200), body: z.string().trim().max(4000).default("") });

/** The customer asks for help from the portal; staff see it in CRM support. At most 5 open portal tickets per customer. */
export async function openPortalTicket(tx: Tx, s: PortalSession, input: z.input<typeof portalTicketSchema>): Promise<void> {
  const d = portalTicketSchema.parse(input);
  const open = await tx.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM crm_tickets WHERE customer_id = $1 AND channel = 'website' AND status IN ('open', 'in_progress')",
    [s.customerId],
  );
  if (open.rows[0]!.n >= 5) throw new AppError(429, "too_many", "too many open requests");
  await tx.query(
    "INSERT INTO crm_tickets (org_id, customer_id, subject, body, channel, priority) VALUES (app_current_org(), $1, $2, $3, 'website', 'normal')",
    [s.customerId, d.subject, d.body],
  );
  await notify(tx, { kind: "portal_ticket", permission: "crm.manage", title: `طلب جديد من بوابة العملاء: ${d.subject}`, href: "/app/crm/tickets" });
}
