// CRM: leads, the opportunity pipeline, activities, support tickets, and the
// customer timeline. Customers themselves live in the catalog module's
// `customers` table, so a person is one record across booking, billing and CRM.
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchFilterAnyOf, branchesFor, requireInAnyBranch } from "@/server/kernel/access";
import { INVOICE_READ_PERMISSIONS } from "@/modules/billing/service";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { toMinor } from "@/server/kernel/money";

const view = (ctx: Ctx) => requireInAnyBranch(ctx.access, "crm.view");
const manage = (ctx: Ctx) => requireInAnyBranch(ctx.access, "crm.manage");

export const normPhone = (p: string | null | undefined) => (p ? p.replace(/[^\d+]/g, "") : null) || null;

// -------------------------------------------------------------------- leads

export const LEAD_SOURCES = ["walk_in", "phone", "whatsapp", "website", "marketplace", "social", "referral", "other"] as const;

export const leadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(30).nullable().default(null),
  email: z.email().nullable().default(null),
  source: z.enum(LEAD_SOURCES).default("other"),
  interest: z.string().trim().max(500).default(""),
});

/**
 * Records a lead. If an open lead with the same phone or email already
 * exists, returns that one instead of creating a second (CRM-02: a repeated
 * form must not silently create several leads).
 */
/**
 * Lead de-duplication (same phone or email while a lead is open) runs one at a
 * time per company, so two identical requests at the same moment (a double
 * click, a retried form, two channels) cannot both insert. Leads are few, so
 * one lock per company is enough.
 */
export async function lockLeadDedupe(tx: Tx): Promise<void> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtext(app_current_org()::text || ':lead-dedupe'))");
}

export async function createLead(
  tx: Tx,
  ctx: Ctx,
  input: z.input<typeof leadSchema>,
): Promise<{ id: string; duplicate: boolean }> {
  manage(ctx);
  const d = leadSchema.parse(input);
  const phone = normPhone(d.phone);
  const email = d.email?.toLowerCase() ?? null;
  if (phone || email) {
    await lockLeadDedupe(tx);
    const dup = await tx.query<{ id: string }>(
      `SELECT id FROM crm_leads
        WHERE status IN ('new', 'qualified')
          AND (($1::text IS NOT NULL AND phone = $1) OR ($2::text IS NOT NULL AND email = $2))
        LIMIT 1`,
      [phone, email],
    );
    if (dup.rows[0]) return { id: dup.rows[0].id, duplicate: true };
  }
  const r = await tx.query<{ id: string }>(
    `INSERT INTO crm_leads (org_id, name, phone, email, source, interest, owner_membership_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ctx.orgId, d.name, phone, email, d.source, d.interest, ctx.access.membershipId, ctx.userId],
  );
  const id = r.rows[0]!.id;
  await audit(tx, ctx, "lead.create", "lead", id, { source: d.source });
  return { id, duplicate: false };
}

async function lockLead(tx: Tx, id: string) {
  const r = await tx.query<{ status: string; name: string; phone: string | null; email: string | null; source: string; interest: string }>(
    "SELECT status, name, phone, email, source, interest FROM crm_leads WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (!r.rows[0]) throw notFound("lead");
  return r.rows[0];
}

export async function qualifyLead(tx: Tx, ctx: Ctx, leadId: string): Promise<void> {
  manage(ctx);
  const lead = await lockLead(tx, leadId);
  if (lead.status !== "new") throw new AppError(409, "bad_transition", `a ${lead.status} lead cannot be qualified`);
  await tx.query("UPDATE crm_leads SET status = 'qualified' WHERE id = $1", [leadId]);
  await audit(tx, ctx, "lead.qualify", "lead", leadId);
}

export async function loseLead(tx: Tx, ctx: Ctx, leadId: string, reason: string): Promise<void> {
  manage(ctx);
  if (!reason.trim()) throw invalid("a reason is required");
  const lead = await lockLead(tx, leadId);
  if (lead.status === "converted" || lead.status === "lost") {
    throw new AppError(409, "bad_transition", `a ${lead.status} lead is already closed`);
  }
  await tx.query("UPDATE crm_leads SET status = 'lost', lost_reason = $2 WHERE id = $1", [leadId, reason.trim()]);
  await audit(tx, ctx, "lead.lose", "lead", leadId, { reason });
}

/**
 * Turns a lead into a customer (reusing an existing customer with the same
 * phone, so one person is not split in two) and, if a title is given, opens
 * an opportunity for them.
 */
export async function convertLead(
  tx: Tx,
  ctx: Ctx,
  leadId: string,
  opportunity?: { title: string; value: number },
): Promise<{ customerId: string; opportunityId: string | null }> {
  manage(ctx);
  const lead = await lockLead(tx, leadId);
  if (lead.status === "converted" || lead.status === "lost") {
    throw new AppError(409, "bad_transition", `a ${lead.status} lead cannot be converted`);
  }
  let customerId: string | null = null;
  if (lead.phone) {
    const existing = await tx.query<{ id: string }>(
      "SELECT id FROM customers WHERE regexp_replace(coalesce(phone, ''), '[^0-9+]', '', 'g') = $1 LIMIT 1",
      [lead.phone],
    );
    customerId = existing.rows[0]?.id ?? null;
  }
  if (!customerId) {
    const c = await tx.query<{ id: string }>(
      "INSERT INTO customers (org_id, name, phone, email, source) VALUES ($1, $2, $3, $4, $5) RETURNING id",
      [ctx.orgId, lead.name, lead.phone, lead.email, lead.source],
    );
    customerId = c.rows[0]!.id;
  }
  await tx.query("UPDATE crm_leads SET status = 'converted', customer_id = $2 WHERE id = $1", [leadId, customerId]);

  let opportunityId: string | null = null;
  if (opportunity?.title) {
    opportunityId = await insertOpportunity(tx, ctx, {
      customerId,
      leadId,
      title: opportunity.title,
      value: opportunity.value,
      stage: "qualified",
    });
  }
  await audit(tx, ctx, "lead.convert", "lead", leadId, { customerId, opportunityId });
  return { customerId, opportunityId };
}

export interface LeadView {
  id: string;
  name: string;
  phone: string | null;
  source: string;
  interest: string;
  status: string;
  lostReason: string | null;
  createdAt: string;
}

export async function listLeads(tx: Tx, ctx: Ctx, status?: "open" | "all"): Promise<LeadView[]> {
  view(ctx);
  const r = await tx.query<{ id: string; name: string; phone: string | null; source: string; interest: string; status: string; lost_reason: string | null; created_at: Date }>(
    `SELECT id, name, phone, source, interest, status, lost_reason, created_at FROM crm_leads
      WHERE ($1::text = 'all' OR status IN ('new', 'qualified'))
      ORDER BY created_at DESC LIMIT 200`,
    [status ?? "open"],
  );
  return r.rows.map((l) => ({
    id: l.id, name: l.name, phone: l.phone, source: l.source, interest: l.interest,
    status: l.status, lostReason: l.lost_reason, createdAt: l.created_at.toISOString(),
  }));
}

// ------------------------------------------------------------ opportunities

export const STAGES = ["new", "qualified", "quoted", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];
const DEFAULT_PROBABILITY: Record<Stage, number> = { new: 10, qualified: 30, quoted: 60, won: 100, lost: 0 };

async function insertOpportunity(
  tx: Tx,
  ctx: Ctx,
  o: { customerId: string; leadId?: string | null; title: string; value: number; stage?: Stage; expectedClose?: string | null },
): Promise<string> {
  const stage = o.stage ?? "new";
  const r = await tx.query<{ id: string }>(
    `INSERT INTO crm_opportunities (org_id, customer_id, lead_id, title, value, stage, probability, expected_close, owner_membership_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [ctx.orgId, o.customerId, o.leadId ?? null, o.title, o.value, stage, DEFAULT_PROBABILITY[stage], o.expectedClose ?? null, ctx.access.membershipId, ctx.userId],
  );
  return r.rows[0]!.id;
}

export const opportunitySchema = z.object({
  customerId: z.uuid(),
  title: z.string().trim().min(1).max(200),
  value: z.number().int().nonnegative(),
  expectedClose: z.iso.date().nullable().default(null),
});

export async function createOpportunity(tx: Tx, ctx: Ctx, input: z.input<typeof opportunitySchema>): Promise<string> {
  manage(ctx);
  const d = opportunitySchema.parse(input);
  const id = await insertOpportunity(tx, ctx, d);
  await audit(tx, ctx, "opportunity.create", "opportunity", id, { value: d.value });
  return id;
}

/**
 * Moves a deal to another stage. Won and lost need a reason and are final.
 * Winning a deal does not create an invoice (CRM-03); billing stays a
 * separate, deliberate step.
 */
export async function moveOpportunity(tx: Tx, ctx: Ctx, id: string, stage: Stage, reason?: string): Promise<void> {
  manage(ctx);
  const r = await tx.query<{ stage: Stage }>("SELECT stage FROM crm_opportunities WHERE id = $1 FOR UPDATE", [id]);
  const cur = r.rows[0];
  if (!cur) throw notFound("opportunity");
  if (cur.stage === "won" || cur.stage === "lost") throw new AppError(409, "closed", "this deal is already closed");
  if (cur.stage === stage) return;
  const closing = stage === "won" || stage === "lost";
  if (closing && !reason?.trim()) throw invalid("a reason is required to close a deal");
  await tx.query(
    `UPDATE crm_opportunities
        SET stage = $2, probability = $3, close_reason = $4, closed_at = CASE WHEN $5 THEN now() END
      WHERE id = $1`,
    [id, stage, DEFAULT_PROBABILITY[stage], closing ? reason!.trim() : null, closing],
  );
  await audit(tx, ctx, "opportunity.move", "opportunity", id, { from: cur.stage, to: stage, reason });
}

export interface OpportunityView {
  id: string;
  title: string;
  customerId: string;
  customerName: string;
  value: number;
  stage: Stage;
  probability: number;
  expectedClose: string | null;
  closeReason: string | null;
}

export async function listOpportunities(tx: Tx, ctx: Ctx, opts: { customerId?: string } = {}): Promise<OpportunityView[]> {
  view(ctx);
  const r = await tx.query<{ id: string; title: string; customer_id: string; customer: string; value: string; stage: Stage; probability: number; expected_close: string | null; close_reason: string | null }>(
    `SELECT o.id, o.title, o.customer_id, c.name AS customer, o.value, o.stage, o.probability,
            to_char(o.expected_close, 'YYYY-MM-DD') AS expected_close, o.close_reason
       FROM crm_opportunities o JOIN customers c ON c.id = o.customer_id
      WHERE ($1::uuid IS NULL OR o.customer_id = $1)
        AND (o.stage NOT IN ('won', 'lost') OR o.closed_at > now() - interval '30 days')
      ORDER BY o.created_at DESC`,
    [opts.customerId ?? null],
  );
  return r.rows.map((o) => ({
    id: o.id, title: o.title, customerId: o.customer_id, customerName: o.customer, value: toMinor(o.value),
    stage: o.stage, probability: o.probability, expectedClose: o.expected_close, closeReason: o.close_reason,
  }));
}

// --------------------------------------------------------------- activities

export const activitySchema = z.object({
  customerId: z.uuid(),
  opportunityId: z.uuid().nullable().default(null),
  kind: z.enum(["call", "meeting", "follow_up", "note"]),
  subject: z.string().trim().min(1).max(300),
  dueAt: z.iso.datetime({ offset: true }).nullable().default(null),
});

export async function addActivity(tx: Tx, ctx: Ctx, input: z.input<typeof activitySchema>): Promise<string> {
  manage(ctx);
  const d = activitySchema.parse(input);
  const r = await tx.query<{ id: string }>(
    `INSERT INTO crm_activities (org_id, customer_id, opportunity_id, kind, subject, due_at, done_at, assignee_membership_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $4 = 'note' THEN now() END, $7, $8) RETURNING id`,
    [ctx.orgId, d.customerId, d.opportunityId, d.kind, d.subject, d.dueAt, ctx.access.membershipId, ctx.userId],
  );
  const id = r.rows[0]!.id;
  await audit(tx, ctx, "activity.create", "activity", id, { kind: d.kind });
  return id;
}

export async function completeActivity(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  manage(ctx);
  const r = await tx.query("UPDATE crm_activities SET done_at = now() WHERE id = $1 AND done_at IS NULL", [id]);
  if (!r.rowCount) throw notFound("open activity");
  await audit(tx, ctx, "activity.done", "activity", id);
}

export async function listOpenActivities(tx: Tx, ctx: Ctx) {
  view(ctx);
  const r = await tx.query<{ id: string; kind: string; subject: string; due_at: Date | null; customer_id: string; customer: string }>(
    `SELECT a.id, a.kind, a.subject, a.due_at, a.customer_id, c.name AS customer
       FROM crm_activities a JOIN customers c ON c.id = a.customer_id
      WHERE a.done_at IS NULL
      ORDER BY a.due_at NULLS LAST LIMIT 100`,
  );
  return r.rows.map((a) => ({
    id: a.id, kind: a.kind, subject: a.subject, dueAt: a.due_at?.toISOString() ?? null,
    customerId: a.customer_id, customerName: a.customer,
  }));
}

// ------------------------------------------------------------------ tickets

export const ticketSchema = z.object({
  customerId: z.uuid(),
  subject: z.string().trim().min(1).max(200),
  body: z.string().max(5000).default(""),
  channel: z.enum(["phone", "whatsapp", "email", "walk_in", "website"]).default("phone"),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
});

export async function openTicket(tx: Tx, ctx: Ctx, input: z.input<typeof ticketSchema>): Promise<string> {
  manage(ctx);
  const d = ticketSchema.parse(input);
  const r = await tx.query<{ id: string }>(
    `INSERT INTO crm_tickets (org_id, customer_id, subject, body, channel, priority, owner_membership_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ctx.orgId, d.customerId, d.subject, d.body, d.channel, d.priority, ctx.access.membershipId, ctx.userId],
  );
  const id = r.rows[0]!.id;
  await audit(tx, ctx, "ticket.open", "ticket", id, { priority: d.priority });
  return id;
}

const TICKET_NEXT: Record<string, string[]> = {
  open: ["in_progress", "resolved"],
  in_progress: ["resolved"],
  resolved: ["closed", "in_progress"],
  closed: [],
};

export async function setTicketStatus(
  tx: Tx,
  ctx: Ctx,
  id: string,
  status: "in_progress" | "resolved" | "closed",
  resolution?: string,
): Promise<void> {
  manage(ctx);
  const r = await tx.query<{ status: string; resolution: string | null }>(
    "SELECT status, resolution FROM crm_tickets WHERE id = $1 FOR UPDATE",
    [id],
  );
  const t = r.rows[0];
  if (!t) throw notFound("ticket");
  if (!TICKET_NEXT[t.status]!.includes(status)) {
    throw new AppError(409, "bad_transition", `a ${t.status} ticket cannot become ${status}`);
  }
  const res = resolution?.trim() || t.resolution;
  if ((status === "resolved" || status === "closed") && !res) throw invalid("write how the ticket was resolved");
  await tx.query(
    `UPDATE crm_tickets SET status = $2, resolution = $3,
            resolved_at = CASE WHEN $2 IN ('resolved', 'closed') THEN coalesce(resolved_at, now()) END
      WHERE id = $1`,
    [id, status, status === "in_progress" ? t.resolution : res],
  );
  await audit(tx, ctx, `ticket.${status}`, "ticket", id);
}

export async function listTickets(tx: Tx, ctx: Ctx, opts: { open?: boolean; customerId?: string } = {}) {
  view(ctx);
  const r = await tx.query<{ id: string; subject: string; channel: string; priority: string; status: string; resolution: string | null; customer_id: string; customer: string; created_at: Date }>(
    `SELECT t.id, t.subject, t.channel, t.priority, t.status, t.resolution, t.customer_id, c.name AS customer, t.created_at
       FROM crm_tickets t JOIN customers c ON c.id = t.customer_id
      WHERE ($1::boolean IS NOT TRUE OR t.status IN ('open', 'in_progress'))
        AND ($2::uuid IS NULL OR t.customer_id = $2)
      ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, t.created_at DESC
      LIMIT 200`,
    [opts.open ?? null, opts.customerId ?? null],
  );
  return r.rows.map((t) => ({
    id: t.id, subject: t.subject, channel: t.channel, priority: t.priority, status: t.status,
    resolution: t.resolution, customerId: t.customer_id, customerName: t.customer, createdAt: t.created_at.toISOString(),
  }));
}

// ----------------------------------------------------------------- timeline

export interface TimelineEvent {
  at: string;
  kind: "booking" | "invoice" | "payment" | "activity" | "ticket" | "opportunity" | "pos_sale";
  title: string;
  detail: string;
}

/** Everything that happened with one customer, newest first (CRM-05). */
export async function customerTimeline(tx: Tx, ctx: Ctx, customerId: string): Promise<TimelineEvent[]> {
  view(ctx);
  const exists = await tx.query("SELECT 1 FROM customers WHERE id = $1", [customerId]);
  if (!exists.rowCount) throw notFound("customer");
  // Cashier sales show only for the branches where the viewer may see customers.
  const posScope = branchesFor(ctx.access, "crm.view");
  const r = await tx.query<{ at: Date; kind: TimelineEvent["kind"]; title: string; detail: string }>(
    `SELECT b.starts_at AS at, 'booking' AS kind, s.name AS title, b.status AS detail
       FROM bookings b JOIN services s ON s.id = b.service_id
      WHERE b.customer_id = $1 AND ($3::uuid[] IS NULL OR b.branch_id = ANY($3))
     UNION ALL
     SELECT i.created_at, 'invoice', i.number, i.total::text FROM invoices i
      WHERE i.customer_id = $1 AND ($4::uuid[] IS NULL OR i.branch_id = ANY($4))
     UNION ALL
     SELECT p.received_at, 'payment', p.method, p.amount::text
       FROM payments p JOIN invoices i ON i.id = p.invoice_id
      WHERE i.customer_id = $1 AND ($4::uuid[] IS NULL OR i.branch_id = ANY($4))
     UNION ALL
     SELECT coalesce(a.done_at, a.created_at), 'activity', a.subject, a.kind FROM crm_activities a WHERE a.customer_id = $1
     UNION ALL
     SELECT t.created_at, 'ticket', t.subject, t.status FROM crm_tickets t WHERE t.customer_id = $1
     UNION ALL
     SELECT o.created_at, 'opportunity', o.title, o.stage FROM crm_opportunities o WHERE o.customer_id = $1
     UNION ALL
     SELECT p.created_at, 'pos_sale', p.number, p.total::text
       FROM pos_sales p JOIN pos_sessions s ON s.id = p.session_id JOIN pos_registers g ON g.id = s.register_id
      WHERE p.customer_id = $1 AND ($2::uuid[] IS NULL OR g.branch_id = ANY($2))
     ORDER BY at DESC LIMIT 200`,
    // Bookings, invoices and payments carry a branch: each shows only where the viewer may read that kind of record.
    [customerId, posScope === "*" ? null : posScope,
      branchFilterAnyOf(ctx.access, ["booking.view", "crm.view"]),
      branchFilterAnyOf(ctx.access, [...INVOICE_READ_PERMISSIONS, "crm.view"])],
  );
  return r.rows.map((e) => ({ at: e.at.toISOString(), kind: e.kind, title: e.title, detail: e.detail }));
}

// ------------------------------------------------------------------ summary

export interface CrmSummary {
  openLeads: number;
  pipelineValue: number;
  weightedValue: number;
  wonThisMonth: number;
  openTickets: number;
  urgentTickets: number;
  overdueActivities: number;
}

export async function crmSummary(tx: Tx, ctx: Ctx): Promise<CrmSummary> {
  view(ctx);
  const r = await tx.query<{ open_leads: number; pipeline: string; weighted: string; won: string; open_tickets: number; urgent: number; overdue: number }>(
    `SELECT
       (SELECT count(*)::int FROM crm_leads WHERE status IN ('new', 'qualified')) AS open_leads,
       (SELECT coalesce(sum(value), 0) FROM crm_opportunities WHERE stage IN ('new', 'qualified', 'quoted')) AS pipeline,
       (SELECT coalesce(sum(value * probability / 100), 0) FROM crm_opportunities WHERE stage IN ('new', 'qualified', 'quoted')) AS weighted,
       (SELECT coalesce(sum(value), 0) FROM crm_opportunities WHERE stage = 'won' AND closed_at >= date_trunc('month', now())) AS won,
       (SELECT count(*)::int FROM crm_tickets WHERE status IN ('open', 'in_progress')) AS open_tickets,
       (SELECT count(*)::int FROM crm_tickets WHERE status IN ('open', 'in_progress') AND priority IN ('high', 'urgent')) AS urgent,
       (SELECT count(*)::int FROM crm_activities WHERE done_at IS NULL AND due_at < now()) AS overdue`,
  );
  const x = r.rows[0]!;
  return {
    openLeads: x.open_leads,
    pipelineValue: toMinor(x.pipeline),
    weightedValue: toMinor(x.weighted),
    wonThisMonth: toMinor(x.won),
    openTickets: x.open_tickets,
    urgentTickets: x.urgent,
    overdueActivities: x.overdue,
  };
}
