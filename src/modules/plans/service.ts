// LAFTA plans: the company's subscription to LAFTA itself (decision: LAFTA's
// billing is separate from the company's own sales). Every plan has every
// system; plans differ in how many branches, team members and document
// reading jobs a month they include. Prices are set by LAFTA outside the app.
//
// The numbers below are the code's starting values, NOT approved by the
// founder (the amounts stay an OPEN QUESTION, Q-COST-01). How a reading is
// counted is decided (D-COST-002): one unit per completed reading, even with
// missing fields; nothing for a repeated file, typing by hand, or an engine
// that failed or never ran. Calendar month vs billing month, carry-over, and
// refunds for a completed but useless reading are still open; the code uses
// the calendar month and gives nothing back for a completed reading.
//
// The app creates the 14-day trial. Only LAFTA changes a plan, with
// scripts/set-plan.ts; the app's database role cannot.
import type { Ctx, Tx } from "@/server/kernel/db";
import { requireInAnyBranch } from "@/server/kernel/access";
import { AppError } from "@/server/kernel/errors";

export type PlanKey = "trial" | "starter" | "growth" | "pro";

export interface Plan { key: PlanKey; nameAr: string; summaryAr: string; branches: number | null; members: number | null; aiDocsPerMonth: number }

export const PLANS: Record<PlanKey, Plan> = {
  trial: { key: "trial", nameAr: "تجربة مجانية", summaryAr: "14 يوم بكل الأنظمة", branches: 3, members: 10, aiDocsPerMonth: 30 },
  starter: { key: "starter", nameAr: "البداية", summaryAr: "لنشاط بفرع واحد وفريق صغير", branches: 1, members: 5, aiDocsPerMonth: 50 },
  growth: { key: "growth", nameAr: "النمو", summaryAr: "لكذا فرع وفريق أكبر", branches: 5, members: 25, aiDocsPerMonth: 300 },
  pro: { key: "pro", nameAr: "الاحترافية", summaryAr: "فروع من غير حد وفريق كبير", branches: null, members: 200, aiDocsPerMonth: 2000 },
};

export const TRIAL_DAYS = 14;

/** Starts the trial for a new company and puts it on the scheduler. Called when the company is created. */
export async function startTrial(tx: Tx, orgId: string): Promise<void> {
  await tx.query(
    "INSERT INTO subscriptions (org_id, plan, status, trial_ends_at) VALUES ($1, 'trial', 'trialing', now() + make_interval(days => $2))",
    [orgId, TRIAL_DAYS],
  );
  await tx.query("INSERT INTO scheduler_directory (org_id) VALUES ($1)", [orgId]);
}

export interface Subscription { plan: Plan; status: "trialing" | "active" | "past_due" | "cancelled"; trialEndsAt: string | null; periodEnd: string | null; daysLeft: number | null; expired: boolean }

export async function getSubscription(tx: Tx): Promise<Subscription> {
  const r = await tx.query<{ plan: PlanKey; status: Subscription["status"]; trial_ends_at: Date | null; current_period_end: Date | null }>(
    "SELECT plan, status, trial_ends_at, current_period_end FROM subscriptions WHERE org_id = app_current_org()",
  );
  const s = r.rows[0] ?? { plan: "trial" as const, status: "trialing" as const, trial_ends_at: new Date(), current_period_end: null };
  const end = s.status === "trialing" ? s.trial_ends_at : s.current_period_end;
  const daysLeft = end ? Math.ceil((end.getTime() - Date.now()) / 86_400_000) : null;
  return {
    plan: PLANS[s.plan], status: s.status, trialEndsAt: s.trial_ends_at?.toISOString() ?? null, periodEnd: s.current_period_end?.toISOString() ?? null,
    daysLeft, expired: (s.status === "trialing" && daysLeft !== null && daysLeft <= 0) || s.status === "cancelled",
  };
}

export interface Usage { branches: number; members: number; aiDocsThisMonth: number }

export async function usage(tx: Tx): Promise<Usage> {
  const r = await tx.query<{ b: number; m: number; d: number }>(
    `SELECT (SELECT count(*)::int FROM branches WHERE is_active) AS b,
            (SELECT count(*)::int FROM memberships WHERE org_id = app_current_org() AND status <> 'suspended') AS m,
            (SELECT count(*)::int FROM ocr_usage
              WHERE created_at >= date_trunc('month', now()) AND charged
                AND (outcome = 'read' OR (outcome = 'running' AND created_at > now() - interval '10 minutes'))) AS d`,
  );
  const x = r.rows[0]!;
  return { branches: x.b, members: x.m, aiDocsThisMonth: x.d };
}

/** Refuses an action that would go over the plan (one more branch, member or reading job). */
export async function assertWithinPlan(tx: Tx, what: "branches" | "members" | "aiDocs"): Promise<void> {
  // One check at a time per company and limit, so two requests cannot both take the last place.
  await tx.query("SELECT pg_advisory_xact_lock(hashtext(app_current_org()::text || $1))", [what]);
  const s = await getSubscription(tx);
  if (s.expired) throw new AppError(402, "plan_expired", "the LAFTA subscription has ended");
  const u = await usage(tx);
  const [used, limit] = what === "branches" ? [u.branches, s.plan.branches] : what === "members" ? [u.members, s.plan.members] : [u.aiDocsThisMonth, s.plan.aiDocsPerMonth];
  if (limit !== null && used >= limit) throw new AppError(402, "plan_limit", `the plan allows ${limit} ${what}`);
}

export async function planOverview(tx: Tx, ctx: Ctx): Promise<{ subscription: Subscription; usage: Usage }> {
  requireInAnyBranch(ctx.access, "members.manage");
  return { subscription: await getSubscription(tx), usage: await usage(tx) };
}
