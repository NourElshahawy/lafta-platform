// Operations: day-to-day work in each branch.
// - Tasks with a history (created, assigned, status changes, comments).
//   A task can only be assigned to someone who may work in its branch, and a
//   "sensitive" task cannot be closed without a note of what was done.
// - Recurring rules create tasks; a date gets at most one task per rule, so
//   running generation again never duplicates.
// - Inspection checklists are versioned; an inspection fails when any item
//   fails or a number is outside its limits, and a failed one opens a
//   follow-up task. Closing an incomplete inspection needs ops.manage and a reason.
// - Incidents are always classified (operational, safety or security).
// - Maintenance work orders request spare parts; parts leave stock only when
//   someone with inventory.manage issues them (Dr maintenance / Cr inventory).
import { authorize } from "@/server/kernel/authorize";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { accessForMembership, branchesFor, can, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { toMinor } from "@/server/kernel/money";
import { nextNumber, orgToday } from "@/server/kernel/numbers";
import { ACCOUNT, postSystemEntry } from "@/modules/ledger/service";
import { stockOut, warehouseBranch } from "@/modules/inventory/service";
import { notify } from "@/modules/notifications/service";

const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
type Priority = (typeof PRIORITIES)[number];

function scope(ctx: Ctx): string[] | null {
  const s = branchesFor(ctx.access, "ops.view");
  if (s !== "*" && s.length === 0) requirePermission(ctx.access, "ops.view");
  return s === "*" ? null : s;
}

/**
 * True when the member is active and may work (ops.work) in this branch by
 * their effective access: an individual deny in the branch counts, and so
 * does an individual allow (D-ORG-016/017).
 */
async function memberMayWork(tx: Tx, membershipId: string, branchId: string): Promise<boolean> {
  const m = await tx.query("SELECT 1 FROM memberships WHERE id = $1 AND status = 'active'", [membershipId]);
  if (!m.rowCount) return false;
  return can(await accessForMembership(tx, membershipId), "ops.work", branchId);
}

export interface Worker { membershipId: string; name: string; branchIds: string[] | null }

/** Members who can be given tasks, with the branches they may work in (null = all), by their effective access. */
export async function listWorkers(tx: Tx, ctx: Ctx): Promise<Worker[]> {
  scope(ctx);
  const r = await tx.query<{ id: string; name: string }>(
    "SELECT m.id, u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = app_current_org() AND m.status = 'active' ORDER BY u.name",
  );
  const out: Worker[] = [];
  for (const w of r.rows) {
    const g = (await accessForMembership(tx, w.id)).grants.get("ops.work");
    if (g) out.push({ membershipId: w.id, name: w.name, branchIds: g === "*" ? null : [...g] });
  }
  return out;
}

async function logEvent(tx: Tx, ctx: Ctx, taskId: string, e: { kind: "created" | "status" | "comment" | "assigned"; from?: string; to?: string; body?: string }) {
  await tx.query(
    `INSERT INTO ops_task_events (org_id, task_id, kind, from_status, to_status, body, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [ctx.orgId, taskId, e.kind, e.from ?? null, e.to ?? null, e.body ?? "", ctx.userId],
  );
}

// ------------------------------------------------------------------ tasks --

export const taskSchema = z.object({
  branchId: z.uuid(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).default(""),
  assigneeMembershipId: z.uuid().nullable().default(null),
  dueOn: z.iso.date().nullable().default(null),
  priority: z.enum(PRIORITIES).default("normal"),
  sensitive: z.boolean().default(false),
  assetId: z.uuid().nullable().default(null),
  incidentId: z.uuid().nullable().default(null),
});

export async function createTask(tx: Tx, ctx: Ctx, input: z.input<typeof taskSchema>): Promise<string> {
  const d = taskSchema.parse(input);
  requirePermission(ctx.access, "ops.manage", d.branchId);
  if (d.assigneeMembershipId && !(await memberMayWork(tx, d.assigneeMembershipId, d.branchId))) {
    throw new AppError(400, "assignee_branch", "this person cannot work in this branch");
  }
  const r = await tx.query<{ id: string }>(
    `INSERT INTO ops_tasks (org_id, branch_id, title, description, assignee_membership_id, due_on, priority, sensitive, asset_id, incident_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [ctx.orgId, d.branchId, d.title, d.description, d.assigneeMembershipId, d.dueOn, d.priority, d.sensitive, d.assetId, d.incidentId, ctx.userId],
  );
  const id = r.rows[0]!.id;
  await logEvent(tx, ctx, id, { kind: "created", to: "todo" });
  return id;
}

type TaskStatus = "todo" | "in_progress" | "done" | "cancelled";
const NEXT: Record<TaskStatus, TaskStatus[]> = {
  todo: ["in_progress", "done", "cancelled"],
  in_progress: ["todo", "done", "cancelled"],
  done: [],
  cancelled: [],
};

async function lockTask(tx: Tx, id: string) {
  const r = await tx.query<{ status: TaskStatus; branch_id: string; sensitive: boolean; assignee_membership_id: string | null }>(
    "SELECT status, branch_id, sensitive, assignee_membership_id FROM ops_tasks WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (!r.rows[0]) throw notFound("task");
  return r.rows[0];
}

/** The assignee or a manager may move a task; done and cancelled are final. */
export async function setTaskStatus(tx: Tx, ctx: Ctx, id: string, next: TaskStatus, note?: string): Promise<void> {
  const t = await lockTask(tx, id);
  const isAssignee = t.assignee_membership_id === ctx.access.membershipId;
  if (!can(ctx.access, "ops.manage", t.branch_id)) {
    if (!(isAssignee && can(ctx.access, "ops.work", t.branch_id))) requirePermission(ctx.access, "ops.manage", t.branch_id);
    if (next === "cancelled") requirePermission(ctx.access, "ops.manage", t.branch_id);
  }
  if (!NEXT[t.status].includes(next)) throw new AppError(409, "bad_transition", `a ${t.status} task cannot become ${next}`);
  const clean = note?.trim() ?? "";
  if (next === "done" && t.sensitive && !clean) throw new AppError(400, "note_required", "say what was done before closing this task");
  await tx.query(
    `UPDATE ops_tasks SET status = $2,
            done_at = CASE WHEN $2 = 'done' THEN now() END,
            done_by = CASE WHEN $2 = 'done' THEN $3::uuid END,
            completion_note = CASE WHEN $2 = 'done' THEN NULLIF($4, '') ELSE completion_note END
      WHERE id = $1`,
    [id, next, ctx.userId, clean],
  );
  await logEvent(tx, ctx, id, { kind: "status", from: t.status, to: next, body: clean });
}

export async function commentOnTask(tx: Tx, ctx: Ctx, id: string, body: string): Promise<void> {
  const t = await lockTask(tx, id);
  requirePermission(ctx.access, "ops.work", t.branch_id);
  if (!body.trim()) throw invalid("write a comment");
  await logEvent(tx, ctx, id, { kind: "comment", body: body.trim().slice(0, 2000) });
}

export async function assignTask(tx: Tx, ctx: Ctx, id: string, membershipId: string | null): Promise<void> {
  const t = await lockTask(tx, id);
  requirePermission(ctx.access, "ops.manage", t.branch_id);
  if (membershipId && !(await memberMayWork(tx, membershipId, t.branch_id))) {
    throw new AppError(400, "assignee_branch", "this person cannot work in this branch");
  }
  await tx.query("UPDATE ops_tasks SET assignee_membership_id = $2 WHERE id = $1", [id, membershipId]);
  await logEvent(tx, ctx, id, { kind: "assigned", body: membershipId ?? "" });
}

export interface TaskView {
  id: string; branchId: string; branchName: string; title: string; description: string; priority: Priority; status: TaskStatus;
  dueOn: string | null; overdue: boolean; assigneeMembershipId: string | null; assigneeName: string | null; sensitive: boolean;
  completionNote: string | null; assetName: string | null; mine: boolean;
  /** The person it was given to can no longer work in this branch: someone who manages tasks should give it to another person. */
  needsReassign: boolean;
}

export async function listTasks(tx: Tx, ctx: Ctx, opts: { open?: boolean; taskId?: string } = {}): Promise<TaskView[]> {
  const s = scope(ctx);
  const today = await orgToday(tx);
  const r = await tx.query<{ id: string; branch_id: string; branch: string; title: string; description: string; priority: Priority; status: TaskStatus; due_on: string | null; assignee_membership_id: string | null; assignee: string | null; sensitive: boolean; completion_note: string | null; asset: string | null }>(
    `SELECT t.id, t.branch_id, b.name AS branch, t.title, t.description, t.priority, t.status,
            to_char(t.due_on, 'YYYY-MM-DD') AS due_on, t.assignee_membership_id, u.name AS assignee, t.sensitive, t.completion_note, a.name AS asset
       FROM ops_tasks t JOIN branches b ON b.id = t.branch_id
       LEFT JOIN memberships m ON m.id = t.assignee_membership_id LEFT JOIN users u ON u.id = m.user_id
       LEFT JOIN ops_assets a ON a.id = t.asset_id
      WHERE ($1::uuid[] IS NULL OR t.branch_id = ANY($1))
        AND (NOT $2 OR t.status IN ('todo', 'in_progress') OR (t.status = 'done' AND t.done_at > now() - interval '1 day'))
        AND ($3::uuid IS NULL OR t.id = $3)
      ORDER BY t.status = 'done', t.due_on NULLS LAST,
               array_position(ARRAY['urgent','high','normal','low'], t.priority), t.created_at
      LIMIT 200`,
    [s, opts.open ?? false, opts.taskId ?? null],
  );
  // Open tasks whose assignee lost the right to work in the branch (suspended, role removed, denied there).
  const able = new Map<string, boolean>();
  for (const t of r.rows) {
    const k = `${t.assignee_membership_id}:${t.branch_id}`;
    if (t.assignee_membership_id && (t.status === "todo" || t.status === "in_progress") && !able.has(k)) {
      able.set(k, await memberMayWork(tx, t.assignee_membership_id, t.branch_id));
    }
  }
  return r.rows.map((t) => ({
    needsReassign: able.get(`${t.assignee_membership_id}:${t.branch_id}`) === false,
    id: t.id, branchId: t.branch_id, branchName: t.branch, title: t.title, description: t.description, priority: t.priority,
    status: t.status, dueOn: t.due_on, overdue: !!t.due_on && t.due_on < today && (t.status === "todo" || t.status === "in_progress"),
    assigneeMembershipId: t.assignee_membership_id, assigneeName: t.assignee, sensitive: t.sensitive, completionNote: t.completion_note,
    assetName: t.asset, mine: t.assignee_membership_id === ctx.access.membershipId,
  }));
}

export async function taskHistory(tx: Tx, ctx: Ctx, taskId: string) {
  scope(ctx);
  const t = await tx.query<{ branch_id: string }>("SELECT branch_id FROM ops_tasks WHERE id = $1", [taskId]);
  if (!t.rows[0]) throw notFound("task");
  requirePermission(ctx.access, "ops.view", t.rows[0].branch_id);
  const r = await tx.query<{ kind: string; from_status: string | null; to_status: string | null; body: string; by: string | null; created_at: Date }>(
    `SELECT e.kind, e.from_status, e.to_status, e.body, u.name AS by, e.created_at
       FROM ops_task_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.task_id = $1 ORDER BY e.created_at`,
    [taskId],
  );
  return r.rows.map((e) => ({ kind: e.kind, from: e.from_status, to: e.to_status, body: e.body, by: e.by, at: e.created_at.toISOString() }));
}

// -------------------------------------------------------- recurring tasks --

export const ruleSchema = z.object({
  branchId: z.uuid(),
  title: z.string().trim().min(1).max(200),
  frequency: z.enum(["daily", "weekly", "monthly"]),
  weekday: z.number().int().min(0).max(6).nullable().default(null),
  dayOfMonth: z.number().int().min(1).max(28).nullable().default(null),
  startsOn: z.iso.date(),
  skipDates: z.array(z.iso.date()).default([]),
  assigneeMembershipId: z.uuid().nullable().default(null),
  priority: z.enum(PRIORITIES).default("normal"),
});

export async function createRecurringRule(tx: Tx, ctx: Ctx, input: z.input<typeof ruleSchema>): Promise<string> {
  const d = ruleSchema.parse(input);
  requirePermission(ctx.access, "ops.manage", d.branchId);
  if (d.frequency === "weekly" && d.weekday === null) throw invalid("pick the day of the week");
  if (d.frequency === "monthly" && d.dayOfMonth === null) throw invalid("pick the day of the month");
  if (d.assigneeMembershipId && !(await memberMayWork(tx, d.assigneeMembershipId, d.branchId))) {
    throw new AppError(400, "assignee_branch", "this person cannot work in this branch");
  }
  const r = await tx.query<{ id: string }>(
    `INSERT INTO ops_recurring_rules (org_id, branch_id, title, frequency, weekday, day_of_month, starts_on, skip_dates, assignee_membership_id, priority, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [ctx.orgId, d.branchId, d.title, d.frequency, d.weekday, d.dayOfMonth, d.startsOn, d.skipDates, d.assigneeMembershipId, d.priority, ctx.userId],
  );
  return r.rows[0]!.id;
}

/**
 * Creates the tasks every active rule calls for from its start up to `until`
 * (inclusive). Safe to run any number of times: an existing (rule, date)
 * task is left alone. Runs as part of loading the operations screens.
 */
export async function generateRecurringTasks(tx: Tx, ctx: Ctx, until: string): Promise<number> {
  const r = await tx.query<{ n: number }>(
    `WITH due AS (
       SELECT r.*, d::date AS on_date
         FROM ops_recurring_rules r,
              generate_series(GREATEST(r.starts_on, $1::date - 31), $1::date, interval '1 day') d
        WHERE r.is_active
          AND NOT (d::date = ANY(r.skip_dates))
          AND (r.frequency = 'daily'
               OR (r.frequency = 'weekly' AND extract(dow FROM d) = r.weekday)
               OR (r.frequency = 'monthly' AND extract(day FROM d) = r.day_of_month))
     ), ins AS (
       INSERT INTO ops_tasks (org_id, branch_id, title, assignee_membership_id, due_on, priority, rule_id, occurrence_on)
       SELECT org_id, branch_id, title, assignee_membership_id, on_date, priority, id, on_date FROM due
       ON CONFLICT (org_id, rule_id, occurrence_on) DO NOTHING
       RETURNING id
     ), ev AS (
       INSERT INTO ops_task_events (org_id, task_id, kind, to_status, body)
       SELECT $2, id, 'created', 'todo', 'مهمة متكررة' FROM ins
     )
     SELECT count(*)::int AS n FROM ins`,
    [until, ctx.orgId],
  );
  return r.rows[0]!.n;
}

export async function listRecurringRules(tx: Tx, ctx: Ctx) {
  const s = scope(ctx);
  const r = await tx.query<{ id: string; title: string; frequency: string; weekday: number | null; day_of_month: number | null; branch: string; assignee: string | null; is_active: boolean }>(
    `SELECT r.id, r.title, r.frequency, r.weekday, r.day_of_month, b.name AS branch, u.name AS assignee, r.is_active
       FROM ops_recurring_rules r JOIN branches b ON b.id = r.branch_id
       LEFT JOIN memberships m ON m.id = r.assignee_membership_id LEFT JOIN users u ON u.id = m.user_id
      WHERE $1::uuid[] IS NULL OR r.branch_id = ANY($1) ORDER BY r.created_at`,
    [s],
  );
  return r.rows.map((x) => ({ id: x.id, title: x.title, frequency: x.frequency, weekday: x.weekday, dayOfMonth: x.day_of_month, branchName: x.branch, assigneeName: x.assignee, active: x.is_active }));
}

export async function stopRecurringRule(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  const r = await tx.query<{ branch_id: string }>("SELECT branch_id FROM ops_recurring_rules WHERE id = $1", [id]);
  if (!r.rows[0]) throw notFound("rule");
  requirePermission(ctx.access, "ops.manage", r.rows[0].branch_id);
  await tx.query("UPDATE ops_recurring_rules SET is_active = false WHERE id = $1", [id]);
}

// ------------------------------------------------------------ inspections --

export const templateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  items: z.array(z.object({
    question: z.string().trim().min(1).max(300),
    kind: z.enum(["pass_fail", "number"]),
    min: z.number().nullable().default(null),
    max: z.number().nullable().default(null),
  })).min(1),
});

/** Saves a checklist; the same name again makes a new version and archives the old one. */
export async function createTemplate(tx: Tx, ctx: Ctx, input: z.input<typeof templateSchema>): Promise<{ id: string; version: number }> {
  if (!ctx.access.grants.has("ops.manage")) requirePermission(ctx.access, "ops.manage");
  const d = templateSchema.parse(input);
  const v = await tx.query<{ v: number }>("SELECT COALESCE(max(version), 0)::int + 1 AS v FROM inspection_templates WHERE name = $1", [d.name]);
  const version = v.rows[0]!.v;
  await tx.query("UPDATE inspection_templates SET status = 'archived' WHERE name = $1 AND status = 'active'", [d.name]);
  const r = await tx.query<{ id: string }>(
    "INSERT INTO inspection_templates (org_id, name, version, created_by) VALUES ($1, $2, $3, $4) RETURNING id",
    [ctx.orgId, d.name, version, ctx.userId],
  );
  const id = r.rows[0]!.id;
  let pos = 1;
  for (const it of d.items) {
    if (it.kind === "number" && it.min !== null && it.max !== null && it.min > it.max) throw invalid("the minimum is above the maximum");
    await tx.query(
      `INSERT INTO inspection_template_items (org_id, template_id, position, question, kind, min_value, max_value)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [ctx.orgId, id, pos++, it.question, it.kind, it.kind === "number" ? it.min : null, it.kind === "number" ? it.max : null],
    );
  }
  return { id, version };
}

export interface TemplateView { id: string; name: string; version: number; items: { id: string; question: string; kind: "pass_fail" | "number"; min: number | null; max: number | null }[] }

export async function listTemplates(tx: Tx, ctx: Ctx, opts: { templateId?: string } = {}): Promise<TemplateView[]> {
  scope(ctx);
  const t = await tx.query<{ id: string; name: string; version: number }>(
    "SELECT id, name, version FROM inspection_templates WHERE ($1::uuid IS NULL AND status = 'active') OR id = $1 ORDER BY name",
    [opts.templateId ?? null],
  );
  const i = await tx.query<{ id: string; template_id: string; question: string; kind: "pass_fail" | "number"; min_value: string | null; max_value: string | null }>(
    "SELECT id, template_id, question, kind, min_value, max_value FROM inspection_template_items WHERE template_id = ANY($1) ORDER BY position",
    [t.rows.map((x) => x.id)],
  );
  return t.rows.map((x) => ({
    ...x,
    items: i.rows.filter((y) => y.template_id === x.id).map((y) => ({
      id: y.id, question: y.question, kind: y.kind,
      min: y.min_value === null ? null : Number(y.min_value), max: y.max_value === null ? null : Number(y.max_value),
    })),
  }));
}

export const startInspectionSchema = z.object({
  templateId: z.uuid(), branchId: z.uuid(), assetId: z.uuid().nullable().default(null), location: z.string().max(200).default(""),
});

export async function startInspection(tx: Tx, ctx: Ctx, input: z.input<typeof startInspectionSchema>): Promise<string> {
  const d = startInspectionSchema.parse(input);
  requirePermission(ctx.access, "ops.work", d.branchId);
  const t = await tx.query<{ status: string }>("SELECT status FROM inspection_templates WHERE id = $1", [d.templateId]);
  if (!t.rows[0]) throw notFound("checklist");
  if (t.rows[0].status !== "active") throw invalid("use the current checklist version");
  const r = await tx.query<{ id: string }>(
    "INSERT INTO inspections (org_id, branch_id, template_id, asset_id, location, started_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    [ctx.orgId, d.branchId, d.templateId, d.assetId, d.location, ctx.userId],
  );
  return r.rows[0]!.id;
}

export const answersSchema = z.array(z.object({
  itemId: z.uuid(),
  passed: z.boolean().optional(),
  value: z.number().optional(),
  note: z.string().max(500).default(""),
}));

/** Saves answers (again and again while in progress). A number outside its limits fails. */
export async function answerInspection(tx: Tx, ctx: Ctx, inspectionId: string, input: z.input<typeof answersSchema>): Promise<void> {
  const answers = answersSchema.parse(input);
  const r = await tx.query<{ status: string; branch_id: string; template_id: string }>(
    "SELECT status, branch_id, template_id FROM inspections WHERE id = $1 FOR UPDATE", [inspectionId],
  );
  const ins = r.rows[0];
  if (!ins) throw notFound("inspection");
  requirePermission(ctx.access, "ops.work", ins.branch_id);
  if (ins.status !== "in_progress") throw new AppError(409, "closed", "this inspection is completed");
  const items = (await listTemplates(tx, ctx, { templateId: ins.template_id }))[0]!.items;
  for (const a of answers) {
    const item = items.find((i) => i.id === a.itemId);
    if (!item) throw invalid("this question is not on the checklist");
    let passed: boolean;
    if (item.kind === "number") {
      if (a.value === undefined) continue;
      passed = (item.min === null || a.value >= item.min) && (item.max === null || a.value <= item.max);
    } else {
      if (a.passed === undefined) continue;
      passed = a.passed;
    }
    await tx.query(
      `INSERT INTO inspection_answers (org_id, inspection_id, item_id, passed, value, note) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (org_id, inspection_id, item_id) DO UPDATE SET passed = EXCLUDED.passed, value = EXCLUDED.value, note = EXCLUDED.note`,
      [ctx.orgId, inspectionId, a.itemId, passed, a.value ?? null, a.note],
    );
  }
}

/**
 * Completes the inspection. Every item must be answered, unless a manager
 * gives a reason. A failure opens a high-priority follow-up task.
 */
export async function completeInspection(
  tx: Tx, ctx: Ctx, inspectionId: string, opts: { incompleteReason?: string } = {},
): Promise<{ result: "pass" | "fail"; followUpTaskId: string | null }> {
  const r = await tx.query<{ status: string; branch_id: string; template_id: string; asset_id: string | null; name: string }>(
    `SELECT i.status, i.branch_id, i.template_id, i.asset_id, t.name FROM inspections i JOIN inspection_templates t ON t.id = i.template_id
      WHERE i.id = $1 FOR UPDATE OF i`,
    [inspectionId],
  );
  const ins = r.rows[0];
  if (!ins) throw notFound("inspection");
  requirePermission(ctx.access, "ops.work", ins.branch_id);
  if (ins.status !== "in_progress") throw new AppError(409, "closed", "this inspection is already completed");
  const counts = await tx.query<{ items: number; answered: number; failed: number }>(
    `SELECT (SELECT count(*)::int FROM inspection_template_items WHERE template_id = $2) AS items,
            (SELECT count(*)::int FROM inspection_answers WHERE inspection_id = $1) AS answered,
            (SELECT count(*)::int FROM inspection_answers WHERE inspection_id = $1 AND NOT passed) AS failed`,
    [inspectionId, ins.template_id],
  );
  const c = counts.rows[0]!;
  const reason = opts.incompleteReason?.trim() ?? "";
  if (c.answered < c.items) {
    if (!can(ctx.access, "ops.manage", ins.branch_id) || !reason) {
      throw new AppError(409, "incomplete", `${c.items - c.answered} items are not answered`);
    }
  }
  const result = c.failed > 0 ? "fail" : "pass";
  let followUpTaskId: string | null = null;
  if (result === "fail") {
    const t = await tx.query<{ id: string }>(
      `INSERT INTO ops_tasks (org_id, branch_id, title, description, priority, asset_id, created_by)
       VALUES ($1, $2, $3, $4, 'high', $5, $6) RETURNING id`,
      [ctx.orgId, ins.branch_id, `متابعة فحص: ${ins.name}`, `${c.failed} بند ماعداش في الفحص.`, ins.asset_id, ctx.userId],
    );
    followUpTaskId = t.rows[0]!.id;
    await logEvent(tx, ctx, followUpTaskId, { kind: "created", to: "todo", body: "من فحص ماعداش" });
  }
  await tx.query(
    `UPDATE inspections SET status = 'completed', result = $2, incomplete_reason = NULLIF($3, ''), follow_up_task_id = $4,
            completed_by = $5, completed_at = now() WHERE id = $1`,
    [inspectionId, result, reason, followUpTaskId, ctx.userId],
  );
  await audit(tx, ctx, "inspection.complete", "inspection", inspectionId, { result, unanswered: c.items - c.answered, reason });
  return { result, followUpTaskId };
}

export interface InspectionView {
  id: string; templateId: string; templateName: string; version: number; branchName: string; assetName: string | null; location: string;
  status: "in_progress" | "completed"; result: "pass" | "fail" | null; createdAt: string; answers: Record<string, { passed: boolean; value: number | null; note: string }>;
}

export async function listInspections(tx: Tx, ctx: Ctx, opts: { id?: string } = {}): Promise<InspectionView[]> {
  const s = scope(ctx);
  const r = await tx.query<{ id: string; template_id: string; name: string; version: number; branch: string; asset: string | null; location: string; status: "in_progress" | "completed"; result: "pass" | "fail" | null; created_at: Date }>(
    `SELECT i.id, i.template_id, t.name, t.version, b.name AS branch, a.name AS asset, i.location, i.status, i.result, i.created_at
       FROM inspections i JOIN inspection_templates t ON t.id = i.template_id JOIN branches b ON b.id = i.branch_id
       LEFT JOIN ops_assets a ON a.id = i.asset_id
      WHERE ($1::uuid[] IS NULL OR i.branch_id = ANY($1)) AND ($2::uuid IS NULL OR i.id = $2)
      ORDER BY i.created_at DESC LIMIT 50`,
    [s, opts.id ?? null],
  );
  const a = await tx.query<{ inspection_id: string; item_id: string; passed: boolean; value: string | null; note: string }>(
    "SELECT inspection_id, item_id, passed, value, note FROM inspection_answers WHERE inspection_id = ANY($1)",
    [r.rows.map((x) => x.id)],
  );
  return r.rows.map((x) => ({
    id: x.id, templateId: x.template_id, templateName: x.name, version: x.version, branchName: x.branch, assetName: x.asset,
    location: x.location, status: x.status, result: x.result, createdAt: x.created_at.toISOString(),
    answers: Object.fromEntries(a.rows.filter((y) => y.inspection_id === x.id).map((y) => [y.item_id, { passed: y.passed, value: y.value === null ? null : Number(y.value), note: y.note }])),
  }));
}

// -------------------------------------------------------------- incidents --

export const incidentSchema = z.object({
  branchId: z.uuid(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(4000).default(""),
  category: z.enum(["operational", "safety", "security"]),
  severity: z.enum(["low", "medium", "high", "critical"]),
  assetId: z.uuid().nullable().default(null),
});

export async function reportIncident(tx: Tx, ctx: Ctx, input: z.input<typeof incidentSchema>): Promise<string> {
  const d = incidentSchema.parse(input);
  requirePermission(ctx.access, "ops.work", d.branchId);
  const r = await tx.query<{ id: string }>(
    `INSERT INTO ops_incidents (org_id, branch_id, title, description, category, severity, asset_id, reported_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ctx.orgId, d.branchId, d.title, d.description, d.category, d.severity, d.assetId, ctx.userId],
  );
  await audit(tx, ctx, "incident.report", "incident", r.rows[0]!.id, { category: d.category, severity: d.severity });
  if (d.severity === "high" || d.severity === "critical") {
    await notify(tx, {
      kind: "incident_serious", permission: "ops.manage", branchId: d.branchId,
      title: `${d.severity === "critical" ? "حادثة حرجة" : "حادثة خطيرة"}: ${d.title}`, body: d.description ?? "", href: "/app/ops/incidents",
    });
  }
  return r.rows[0]!.id;
}

export async function setIncidentStatus(tx: Tx, ctx: Ctx, id: string, status: "investigating" | "resolved", resolution?: string): Promise<void> {
  const r = await tx.query<{ status: string; branch_id: string }>("SELECT status, branch_id FROM ops_incidents WHERE id = $1 FOR UPDATE", [id]);
  const inc = r.rows[0];
  if (!inc) throw notFound("incident");
  requirePermission(ctx.access, "ops.manage", inc.branch_id);
  if (inc.status === "resolved") throw new AppError(409, "closed", "this incident is resolved");
  if (status === "resolved" && !resolution?.trim()) throw new AppError(400, "resolution_required", "say how it was resolved");
  await tx.query(
    `UPDATE ops_incidents SET status = $2, owner_membership_id = COALESCE(owner_membership_id, $3),
            resolution = CASE WHEN $2 = 'resolved' THEN $4 ELSE resolution END,
            resolved_at = CASE WHEN $2 = 'resolved' THEN now() END
      WHERE id = $1`,
    [id, status, ctx.access.membershipId, resolution?.trim() ?? null],
  );
  await audit(tx, ctx, `incident.${status}`, "incident", id);
}

export async function listIncidents(tx: Tx, ctx: Ctx, opts: { open?: boolean } = {}) {
  const s = scope(ctx);
  const r = await tx.query<{ id: string; title: string; description: string; category: string; severity: string; status: string; branch: string; asset: string | null; resolution: string | null; created_at: Date }>(
    `SELECT i.id, i.title, i.description, i.category, i.severity, i.status, b.name AS branch, a.name AS asset, i.resolution, i.created_at
       FROM ops_incidents i JOIN branches b ON b.id = i.branch_id LEFT JOIN ops_assets a ON a.id = i.asset_id
      WHERE ($1::uuid[] IS NULL OR i.branch_id = ANY($1)) AND (NOT $2 OR i.status <> 'resolved')
      ORDER BY i.status = 'resolved', array_position(ARRAY['critical','high','medium','low'], i.severity), i.created_at DESC
      LIMIT 100`,
    [s, opts.open ?? false],
  );
  return r.rows.map((x) => ({ ...x, branchName: x.branch, assetName: x.asset, createdAt: x.created_at.toISOString() }));
}

// ---------------------------------------------------------- asset register --

export const opsAssetSchema = z.object({
  branchId: z.uuid(),
  name: z.string().trim().min(1).max(160),
  location: z.string().max(160).default(""),
  serial: z.string().max(80).optional().transform((v) => v || null),
  serviceEveryDays: z.number().int().positive().nullable().default(null),
  fixedAssetId: z.uuid().nullable().default(null),
});

export async function registerAsset(tx: Tx, ctx: Ctx, input: z.input<typeof opsAssetSchema>): Promise<string> {
  const d = opsAssetSchema.parse(input);
  requirePermission(ctx.access, "ops.manage", d.branchId);
  const r = await tx.query<{ id: string }>(
    `INSERT INTO ops_assets (org_id, branch_id, name, location, serial, service_every_days, fixed_asset_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [ctx.orgId, d.branchId, d.name, d.location, d.serial, d.serviceEveryDays, d.fixedAssetId],
  );
  return r.rows[0]!.id;
}

export async function listOpsAssets(tx: Tx, ctx: Ctx) {
  const s = scope(ctx);
  const today = await orgToday(tx);
  const r = await tx.query<{ id: string; branch_id: string; name: string; location: string; serial: string | null; status: string; branch: string; last_service_on: string | null; next_service_on: string | null; open_orders: number; last_result: string | null }>(
    `SELECT a.id, a.branch_id, a.name, a.location, a.serial, a.status, b.name AS branch,
            to_char(a.last_service_on, 'YYYY-MM-DD') AS last_service_on,
            to_char(a.last_service_on + a.service_every_days, 'YYYY-MM-DD') AS next_service_on,
            (SELECT count(*)::int FROM work_orders w WHERE w.asset_id = a.id AND w.status IN ('open', 'in_progress')) AS open_orders,
            (SELECT i.result FROM inspections i WHERE i.asset_id = a.id AND i.status = 'completed' ORDER BY i.completed_at DESC LIMIT 1) AS last_result
       FROM ops_assets a JOIN branches b ON b.id = a.branch_id
      WHERE $1::uuid[] IS NULL OR a.branch_id = ANY($1) ORDER BY a.name`,
    [s],
  );
  return r.rows.map((a) => ({
    id: a.id, branchId: a.branch_id, name: a.name, location: a.location, serial: a.serial, status: a.status, branchName: a.branch,
    lastServiceOn: a.last_service_on, nextServiceOn: a.next_service_on, serviceDue: !!a.next_service_on && a.next_service_on <= today,
    openOrders: a.open_orders, lastInspection: a.last_result,
  }));
}

// ------------------------------------------------------------ work orders --

export const workOrderSchema = z.object({
  assetId: z.uuid(),
  problem: z.string().trim().min(1).max(2000),
  incidentId: z.uuid().nullable().default(null),
});

export async function createWorkOrder(tx: Tx, ctx: Ctx, input: z.input<typeof workOrderSchema>): Promise<{ id: string; number: string }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = workOrderSchema.parse(input);
  const a = await tx.query<{ branch_id: string }>("SELECT branch_id FROM ops_assets WHERE id = $1", [d.assetId]);
  if (!a.rows[0]) throw notFound("asset");
  requirePermission(ctx.access, "ops.work", a.rows[0].branch_id);
  const number = await nextNumber(tx, ctx.orgId, "WO", await orgToday(tx));
  const r = await tx.query<{ id: string }>(
    `INSERT INTO work_orders (org_id, branch_id, number, asset_id, problem, incident_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [ctx.orgId, a.rows[0].branch_id, number, d.assetId, d.problem, d.incidentId, ctx.userId],
  );
  await tx.query("UPDATE ops_assets SET status = 'out_of_service' WHERE id = $1 AND status = 'active'", [d.assetId]);
  await audit(tx, ctx, "wo.create", "work_order", r.rows[0]!.id, { number });
  return { id: r.rows[0]!.id, number };
}

async function lockWorkOrder(tx: Tx, id: string) {
  const r = await tx.query<{ status: string; branch_id: string; asset_id: string; number: string }>(
    "SELECT status, branch_id, asset_id, number FROM work_orders WHERE id = $1 FOR UPDATE", [id],
  );
  if (!r.rows[0]) throw notFound("work order");
  return r.rows[0];
}

/** The technician asks for a part. Nothing leaves stock yet. */
export async function requestPart(tx: Tx, ctx: Ctx, workOrderId: string, input: { itemId: string; warehouseId: string; qty: number }): Promise<string> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const wo = await lockWorkOrder(tx, workOrderId);
  requirePermission(ctx.access, "ops.work", wo.branch_id);
  if (wo.status === "done" || wo.status === "cancelled") throw new AppError(409, "closed", "this work order is closed");
  if (!Number.isInteger(input.qty) || input.qty <= 0) throw invalid("bad quantity");
  await warehouseBranch(tx, input.warehouseId);
  const r = await tx.query<{ id: string }>(
    "INSERT INTO work_order_parts (org_id, work_order_id, item_id, warehouse_id, qty) VALUES ($1, $2, $3, $4, $5) RETURNING id",
    [ctx.orgId, workOrderId, input.itemId, input.warehouseId, input.qty],
  );
  return r.rows[0]!.id;
}

/** Store keeper issues the part: stock out at average cost, Dr maintenance / Cr inventory. Once only. */
export async function issuePart(tx: Tx, ctx: Ctx, partId: string): Promise<{ cost: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const r = await tx.query<{ status: string; work_order_id: string; item_id: string; warehouse_id: string; qty: number }>(
    "SELECT status, work_order_id, item_id, warehouse_id, qty FROM work_order_parts WHERE id = $1 FOR UPDATE", [partId],
  );
  const p = r.rows[0];
  if (!p) throw notFound("part");
  requirePermission(ctx.access, "inventory.manage", await warehouseBranch(tx, p.warehouse_id));
  if (p.status !== "requested") throw new AppError(409, "bad_transition", "this part is not waiting to be issued");
  const wo = await lockWorkOrder(tx, p.work_order_id);
  const cost = await stockOut(tx, ctx, p.item_id, p.warehouse_id, p.qty, { kind: "maintenance", refType: "work_order", refId: p.work_order_id });
  let entryId: string | null = null;
  if (cost > 0) {
    entryId = await postSystemEntry(tx, ctx, {
      date: await orgToday(tx), branchId: wo.branch_id, memo: `قطع غيار ${wo.number}`, sourceType: "maintenance_part", sourceId: partId,
      lines: [{ accountCode: ACCOUNT.maintenance, debit: cost }, { accountCode: ACCOUNT.inventory, credit: cost }],
    });
  }
  await tx.query(
    "UPDATE work_order_parts SET status = 'issued', cost = $2, issued_by = $3, issued_at = now(), journal_entry_id = $4 WHERE id = $1",
    [partId, cost, ctx.userId, entryId],
  );
  return { cost };
}

export async function setWorkOrderStatus(
  tx: Tx, ctx: Ctx, id: string, status: "in_progress" | "done" | "cancelled", opts: { laborMinutes?: number; notes?: string } = {},
): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const wo = await lockWorkOrder(tx, id);
  requirePermission(ctx.access, status === "cancelled" ? "ops.manage" : "ops.work", wo.branch_id);
  if (wo.status === "done" || wo.status === "cancelled") throw new AppError(409, "closed", "this work order is closed");
  if (status === "done") {
    const waiting = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM work_order_parts WHERE work_order_id = $1 AND status = 'requested'", [id]);
    if (waiting.rows[0]!.n > 0) throw new AppError(409, "parts_waiting", "some requested parts were not issued yet");
  }
  if (status === "cancelled") await tx.query("UPDATE work_order_parts SET status = 'cancelled' WHERE work_order_id = $1 AND status = 'requested'", [id]);
  await tx.query(
    `UPDATE work_orders SET status = $2, labor_minutes = labor_minutes + $3, notes = CASE WHEN $4 = '' THEN notes ELSE $4 END,
            completed_at = CASE WHEN $2 = 'done' THEN now() END WHERE id = $1`,
    [id, status, Math.max(0, Math.round(opts.laborMinutes ?? 0)), opts.notes?.trim() ?? ""],
  );
  if (status === "done" || status === "cancelled") {
    const others = await tx.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM work_orders WHERE asset_id = $1 AND id <> $2 AND status IN ('open', 'in_progress')", [wo.asset_id, id],
    );
    if (others.rows[0]!.n === 0) {
      await tx.query(
        `UPDATE ops_assets SET status = 'active', last_service_on = CASE WHEN $2 THEN (SELECT (now() AT TIME ZONE timezone)::date FROM organizations WHERE id = app_current_org()) ELSE last_service_on END
          WHERE id = $1 AND status = 'out_of_service'`,
        [wo.asset_id, status === "done"],
      );
    }
  }
  await audit(tx, ctx, `wo.${status}`, "work_order", id);
}

export async function listWorkOrders(tx: Tx, ctx: Ctx) {
  const s = scope(ctx);
  const r = await tx.query<{ id: string; number: string; status: string; problem: string; asset: string; branch: string; labor_minutes: number; created_at: Date }>(
    `SELECT w.id, w.number, w.status, w.problem, a.name AS asset, b.name AS branch, w.labor_minutes, w.created_at
       FROM work_orders w JOIN ops_assets a ON a.id = w.asset_id JOIN branches b ON b.id = w.branch_id
      WHERE $1::uuid[] IS NULL OR w.branch_id = ANY($1)
      ORDER BY w.status IN ('done', 'cancelled'), w.created_at DESC LIMIT 100`,
    [s],
  );
  const p = await tx.query<{ id: string; work_order_id: string; item: string; qty: number; status: string; cost: string | null }>(
    `SELECT p.id, p.work_order_id, i.name AS item, p.qty, p.status, p.cost FROM work_order_parts p JOIN items i ON i.id = p.item_id
      WHERE p.work_order_id = ANY($1) ORDER BY i.name`,
    [r.rows.map((w) => w.id)],
  );
  return r.rows.map((w) => ({
    id: w.id, number: w.number, status: w.status, problem: w.problem, assetName: w.asset, branchName: w.branch, laborMinutes: w.labor_minutes,
    createdAt: w.created_at.toISOString(),
    parts: p.rows.filter((x) => x.work_order_id === w.id).map((x) => ({ id: x.id, itemName: x.item, qty: x.qty, status: x.status, cost: x.cost === null ? null : toMinor(x.cost) })),
  }));
}

// ---------------------------------------------------------------- reports --

export interface OpsBranchReport {
  branchId: string; name: string; tasksDone: number; tasksOverdue: number; onTimeRate: number | null;
  inspections: number; inspectionPassRate: number | null; openIncidents: number; openWorkOrders: number;
}

/** Last 30 days per branch. Cancelled tasks never count as done. */
export async function opsReport(tx: Tx, ctx: Ctx): Promise<OpsBranchReport[]> {
  const s = scope(ctx);
  const today = await orgToday(tx);
  const r = await tx.query<{ id: string; name: string; done: number; done_on_time: number; overdue: number; inspections: number; passed: number; incidents: number; orders: number }>(
    `SELECT b.id, b.name,
            (SELECT count(*)::int FROM ops_tasks t WHERE t.branch_id = b.id AND t.status = 'done' AND t.done_at > now() - interval '30 days') AS done,
            (SELECT count(*)::int FROM ops_tasks t WHERE t.branch_id = b.id AND t.status = 'done' AND t.done_at > now() - interval '30 days'
                AND (t.due_on IS NULL OR (t.done_at AT TIME ZONE 'UTC')::date <= t.due_on)) AS done_on_time,
            (SELECT count(*)::int FROM ops_tasks t WHERE t.branch_id = b.id AND t.status IN ('todo', 'in_progress') AND t.due_on < $2::date) AS overdue,
            (SELECT count(*)::int FROM inspections i WHERE i.branch_id = b.id AND i.status = 'completed' AND i.completed_at > now() - interval '30 days') AS inspections,
            (SELECT count(*)::int FROM inspections i WHERE i.branch_id = b.id AND i.result = 'pass' AND i.completed_at > now() - interval '30 days') AS passed,
            (SELECT count(*)::int FROM ops_incidents x WHERE x.branch_id = b.id AND x.status <> 'resolved') AS incidents,
            (SELECT count(*)::int FROM work_orders w WHERE w.branch_id = b.id AND w.status IN ('open', 'in_progress')) AS orders
       FROM branches b WHERE $1::uuid[] IS NULL OR b.id = ANY($1) ORDER BY b.created_at`,
    [s, today],
  );
  return r.rows.map((b) => ({
    branchId: b.id, name: b.name, tasksDone: b.done, tasksOverdue: b.overdue,
    onTimeRate: b.done ? Math.round((b.done_on_time / b.done) * 100) : null,
    inspections: b.inspections, inspectionPassRate: b.inspections ? Math.round((b.passed / b.inspections) * 100) : null,
    openIncidents: b.incidents, openWorkOrders: b.orders,
  }));
}

/** Stock items and warehouses a technician can ask parts from (names only, no costs). */
export async function partOptions(tx: Tx, ctx: Ctx) {
  const s = branchesFor(ctx.access, "ops.work");
  if (s !== "*" && s.length === 0) requirePermission(ctx.access, "ops.work");
  const items = await tx.query<{ id: string; name: string }>("SELECT id, name FROM items WHERE kind = 'stock' AND is_active ORDER BY name");
  const wh = await tx.query<{ id: string; name: string }>(
    "SELECT id, name FROM warehouses WHERE is_active AND ($1::uuid[] IS NULL OR branch_id = ANY($1)) ORDER BY name",
    [s === "*" ? null : s],
  );
  return { items: items.rows, warehouses: wh.rows };
}

export interface OpsSummary { openTasks: number; overdueTasks: number; seriousIncidents: number; failedInspections: number; partsWaiting: number }

/** Counts for the company dashboard, limited to the branches the member may see. */
export async function opsSummary(tx: Tx, ctx: Ctx): Promise<OpsSummary> {
  const s = scope(ctx);
  const today = await orgToday(tx);
  const r = await tx.query<{ open: number; overdue: number; incidents: number; failed: number; parts: number }>(
    `SELECT (SELECT count(*)::int FROM ops_tasks WHERE status IN ('todo', 'in_progress') AND ($1::uuid[] IS NULL OR branch_id = ANY($1))) AS open,
            (SELECT count(*)::int FROM ops_tasks WHERE status IN ('todo', 'in_progress') AND due_on < $2::date AND ($1::uuid[] IS NULL OR branch_id = ANY($1))) AS overdue,
            (SELECT count(*)::int FROM ops_incidents WHERE status <> 'resolved' AND severity IN ('high', 'critical') AND ($1::uuid[] IS NULL OR branch_id = ANY($1))) AS incidents,
            (SELECT count(*)::int FROM inspections WHERE result = 'fail' AND completed_at > now() - interval '7 days' AND ($1::uuid[] IS NULL OR branch_id = ANY($1))) AS failed,
            (SELECT count(*)::int FROM work_order_parts p JOIN work_orders w ON w.id = p.work_order_id
              WHERE p.status = 'requested' AND ($1::uuid[] IS NULL OR w.branch_id = ANY($1))) AS parts`,
    [s, today],
  );
  const x = r.rows[0]!;
  return { openTasks: x.open, overdueTasks: x.overdue, seriousIncidents: x.incidents, failedInspections: x.failed, partsWaiting: x.parts };
}
