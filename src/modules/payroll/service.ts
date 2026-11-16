// Payroll: employees with a monthly base salary; one payroll run per month.
// A run starts as a draft with a line per active employee (30 days worked),
// lines are adjusted (days, allowances, deductions), then someone with
// payroll.approve approves it, which posts Dr salaries / Cr salaries payable
// and Cr deductions payable. Paying posts Dr salaries payable / Cr cash or
// bank. Income tax and social insurance are not computed yet: enter them as
// deductions until an accountant confirms the rules.
//
// A payroll run covers the whole company (it has no branch and posts one
// entry), so reading, changing and paying a run need payroll.manage for the
// whole company. Someone who holds it in some branches only can add and see
// the employees of those branches, and nothing of a run. Whether payroll
// should be split per branch is an open question (Q-PAY-01).
import { authorize } from "@/server/kernel/authorize";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchFilter, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { toMinor } from "@/server/kernel/money";
import { orgToday } from "@/server/kernel/numbers";
import { ACCOUNT, postSystemEntry, type LineInput } from "@/modules/ledger/service";
import { guardPayout, overdrawReason } from "@/modules/treasury/service";

export const employeeSchema = z.object({
  name: z.string().trim().min(1).max(120),
  branchId: z.uuid(),
  jobTitle: z.string().trim().max(80).default(""),
  baseSalary: z.number().int().nonnegative(),
  hiredOn: z.iso.date().nullable().default(null),
});

export async function createEmployee(tx: Tx, ctx: Ctx, input: z.input<typeof employeeSchema>): Promise<string> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = employeeSchema.parse(input);
  requirePermission(ctx.access, "payroll.manage", d.branchId);
  const r = await tx.query<{ id: string }>(
    "INSERT INTO employees (org_id, branch_id, name, job_title, base_salary, hired_on) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    [ctx.orgId, d.branchId, d.name, d.jobTitle, d.baseSalary, d.hiredOn],
  );
  await audit(tx, ctx, "employee.create", "employee", r.rows[0]!.id, { name: d.name });
  return r.rows[0]!.id;
}

export async function listEmployees(tx: Tx, ctx: Ctx) {
  const scope = branchFilter(ctx.access, "payroll.manage");
  const r = await tx.query<{ id: string; name: string; job_title: string; base_salary: string; branch: string }>(
    `SELECT e.id, e.name, e.job_title, e.base_salary, b.name AS branch
       FROM employees e JOIN branches b ON b.id = e.branch_id
      WHERE e.is_active AND ($1::uuid[] IS NULL OR e.branch_id = ANY ($1)) ORDER BY e.name`,
    [scope],
  );
  return r.rows.map((e) => ({ id: e.id, name: e.name, jobTitle: e.job_title, baseSalary: toMinor(e.base_salary), branchName: e.branch }));
}

/** Gross = base × days / 30 + allowances; net = gross − deductions. */
export function lineAmounts(l: { baseSalary: number; daysWorked: number; allowances: number; deductions: number }) {
  const gross = Math.round((l.baseSalary * l.daysWorked) / 30) + l.allowances;
  return { gross, net: gross - l.deductions };
}

export async function createPayrollRun(tx: Tx, ctx: Ctx, period: string): Promise<string> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "payroll.manage");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw invalid("period must look like 2026-11");
  const exists = await tx.query("SELECT 1 FROM payroll_runs WHERE period = $1", [period]);
  if (exists.rowCount) throw new AppError(409, "payroll_exists", "this month already has a payroll");
  const r = await tx.query<{ id: string }>(
    "INSERT INTO payroll_runs (org_id, period, created_by) VALUES ($1, $2, $3) RETURNING id",
    [ctx.orgId, period, ctx.userId],
  );
  const id = r.rows[0]!.id;
  await tx.query(
    `INSERT INTO payroll_lines (org_id, run_id, employee_id, base_salary)
     SELECT $1, $2, id, base_salary FROM employees WHERE is_active`,
    [ctx.orgId, id],
  );
  await audit(tx, ctx, "payroll.create", "payroll_run", id, { period });
  return id;
}

export const lineUpdateSchema = z.object({
  daysWorked: z.number().int().min(0).max(30),
  allowances: z.number().int().nonnegative(),
  deductions: z.number().int().nonnegative(),
  note: z.string().max(200).default(""),
});

export async function updatePayrollLine(tx: Tx, ctx: Ctx, lineId: string, input: z.input<typeof lineUpdateSchema>): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "payroll.manage");
  const d = lineUpdateSchema.parse(input);
  const r = await tx.query<{ status: string }>(
    "SELECT r.status FROM payroll_lines l JOIN payroll_runs r ON r.id = l.run_id WHERE l.id = $1 FOR UPDATE OF r",
    [lineId],
  );
  if (!r.rows[0]) throw notFound("payroll line");
  if (r.rows[0].status !== "draft") throw new AppError(409, "closed", "an approved payroll cannot change");
  await tx.query(
    "UPDATE payroll_lines SET days_worked = $2, allowances = $3, deductions = $4, note = $5 WHERE id = $1",
    [lineId, d.daysWorked, d.allowances, d.deductions, d.note],
  );
}

export interface PayrollRunView {
  id: string;
  period: string;
  status: "draft" | "approved" | "paid";
  gross: number;
  deductions: number;
  net: number;
  lines: { id: string; employeeName: string; baseSalary: number; daysWorked: number; allowances: number; deductions: number; gross: number; net: number; note: string }[];
}

export async function getPayrollRun(tx: Tx, ctx: Ctx, runId: string): Promise<PayrollRunView> {
  requirePermission(ctx.access, "payroll.manage");
  const r = await tx.query<{ id: string; period: string; status: "draft" | "approved" | "paid" }>(
    "SELECT id, period, status FROM payroll_runs WHERE id = $1",
    [runId],
  );
  const run = r.rows[0];
  if (!run) throw notFound("payroll");
  const l = await tx.query<{ id: string; name: string; base_salary: string; days_worked: number; allowances: string; deductions: string; note: string }>(
    `SELECT l.id, e.name, l.base_salary, l.days_worked, l.allowances, l.deductions, l.note
       FROM payroll_lines l JOIN employees e ON e.id = l.employee_id WHERE l.run_id = $1 ORDER BY e.name`,
    [runId],
  );
  const lines = l.rows.map((x) => {
    const v = { baseSalary: toMinor(x.base_salary), daysWorked: x.days_worked, allowances: toMinor(x.allowances), deductions: toMinor(x.deductions) };
    return { id: x.id, employeeName: x.name, ...v, ...lineAmounts(v), note: x.note };
  });
  return {
    ...run,
    gross: lines.reduce((a, x) => a + x.gross, 0),
    deductions: lines.reduce((a, x) => a + x.deductions, 0),
    net: lines.reduce((a, x) => a + x.net, 0),
    lines,
  };
}

export async function listPayrollRuns(tx: Tx, ctx: Ctx): Promise<PayrollRunView[]> {
  requirePermission(ctx.access, "payroll.manage");
  const r = await tx.query<{ id: string }>("SELECT id FROM payroll_runs ORDER BY period DESC LIMIT 12");
  const out = [];
  for (const x of r.rows) out.push(await getPayrollRun(tx, ctx, x.id));
  return out;
}

async function lockRun(tx: Tx, runId: string) {
  const r = await tx.query<{ status: string; period: string }>("SELECT status, period FROM payroll_runs WHERE id = $1 FOR UPDATE", [runId]);
  if (!r.rows[0]) throw notFound("payroll");
  return r.rows[0];
}

/** Checks the run (no negative pay, someone on it) and posts the salary expense. */
export async function approvePayrollRun(tx: Tx, ctx: Ctx, runId: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "payroll.approve");
  const run = await lockRun(tx, runId);
  if (run.status !== "draft") throw new AppError(409, "bad_transition", `a ${run.status} payroll cannot be approved`);
  const v = await getPayrollRun(tx, ctx, runId);
  if (v.lines.length === 0) throw invalid("the payroll has no employees");
  const negative = v.lines.find((l) => l.net < 0);
  if (negative) throw invalid(`deductions are more than the pay for ${negative.employeeName}`);
  const lines: LineInput[] = [];
  if (v.gross > 0) lines.push({ accountCode: ACCOUNT.salaries, debit: v.gross });
  if (v.net > 0) lines.push({ accountCode: ACCOUNT.salariesPayable, credit: v.net });
  if (v.deductions > 0) lines.push({ accountCode: ACCOUNT.payrollDeductions, credit: v.deductions });
  let entryId: string | null = null;
  if (lines.length >= 2) {
    entryId = await postSystemEntry(tx, ctx, {
      date: await orgToday(tx), branchId: null, memo: `رواتب ${run.period}`, sourceType: "payroll", sourceId: runId, lines,
    });
  }
  await tx.query(
    "UPDATE payroll_runs SET status = 'approved', approved_by = $2, approved_at = now(), journal_entry_id = $3 WHERE id = $1",
    [runId, ctx.userId, entryId],
  );
  await audit(tx, ctx, "payroll.approve", "payroll_run", runId, { gross: v.gross, net: v.net });
}

export async function payPayrollRun(tx: Tx, ctx: Ctx, runId: string, method: "cash" | "transfer", opts: { overdrawReason?: string } = {}): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "payroll.manage");
  const run = await lockRun(tx, runId);
  if (run.status !== "approved") throw new AppError(409, "bad_transition", `a ${run.status} payroll cannot be paid`);
  const v = await getPayrollRun(tx, ctx, runId);
  let entryId: string | null = null;
  if (v.net > 0) {
    await guardPayout(tx, ctx, { method, amount: v.net, branchId: null, sourceType: "payroll_payment", sourceId: runId, overdrawReason: overdrawReason.parse(opts.overdrawReason) });
    entryId = await postSystemEntry(tx, ctx, {
      date: await orgToday(tx), branchId: null, memo: `صرف رواتب ${run.period}`, sourceType: "payroll_payment", sourceId: runId,
      lines: [
        { accountCode: ACCOUNT.salariesPayable, debit: v.net },
        { accountCode: method === "cash" ? ACCOUNT.cash : ACCOUNT.bank, credit: v.net },
      ],
    });
  }
  await tx.query("UPDATE payroll_runs SET status = 'paid', payment_entry_id = $2 WHERE id = $1", [runId, entryId]);
  await audit(tx, ctx, "payroll.pay", "payroll_run", runId, { net: v.net, method });
}
