"use server";

// Form actions for the operations screens.
import { redirect } from "next/navigation";
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import {
  answerInspection, assignTask, commentOnTask, completeInspection, createRecurringRule, createTask, createTemplate, createWorkOrder,
  generateRecurringTasks, issuePart, registerAsset, reportIncident, requestPart, setIncidentStatus, setTaskStatus, setWorkOrderStatus,
  startInspection, stopRecurringRule,
} from "@/modules/operations/service";
import { orgToday } from "@/server/kernel/numbers";
import { errorMessage, money, requireSession } from "../lib";

async function run(back: string, ok: string | ((r: never) => string), fn: (tx: Tx, ctx: Ctx) => Promise<unknown>, next?: (r: never) => string): Promise<never> {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const r = await withOrg(user.id, org.id, fn);
    const to = next ? next(r as never) : back;
    target = `${to}?ok=${encodeURIComponent(typeof ok === "function" ? ok(r as never) : ok)}`;
  } catch (e) {
    target = `${back}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const opt = (f: FormData, k: string) => text(f, k) || null;
const int = (f: FormData, k: string) => {
  const n = Number(text(f, k) || "0");
  return Number.isFinite(n) ? Math.round(n) : NaN;
};
const priority = (f: FormData) => (["low", "normal", "high", "urgent"].includes(text(f, "priority")) ? text(f, "priority") : "normal") as "low" | "normal" | "high" | "urgent";

// ------------------------------------------------------------------ tasks --

export async function createTaskAction(f: FormData) {
  await run("/app/ops", "اتضافت المهمة.", (tx, ctx) => createTask(tx, ctx, {
    branchId: text(f, "branchId"), title: text(f, "title"), description: text(f, "description"),
    assigneeMembershipId: opt(f, "assignee"), dueOn: opt(f, "dueOn"), priority: priority(f), sensitive: f.get("sensitive") === "on",
    assetId: opt(f, "assetId"),
  }));
}

export async function taskStatusAction(f: FormData) {
  const id = text(f, "taskId");
  const status = text(f, "status") as "todo" | "in_progress" | "done" | "cancelled";
  const back = text(f, "back") === "list" ? "/app/ops" : `/app/ops/tasks/${id}`;
  await run(back, status === "done" ? "تمام، المهمة خلصت." : "اتحدثت المهمة.", (tx, ctx) => setTaskStatus(tx, ctx, id, status, text(f, "note")));
}

export async function commentAction(f: FormData) {
  const id = text(f, "taskId");
  await run(`/app/ops/tasks/${id}`, "اتضاف التعليق.", (tx, ctx) => commentOnTask(tx, ctx, id, text(f, "body")));
}

export async function assignAction(f: FormData) {
  const id = text(f, "taskId");
  await run(`/app/ops/tasks/${id}`, "اتغير المسؤول.", (tx, ctx) => assignTask(tx, ctx, id, opt(f, "assignee")));
}

export async function createRuleAction(f: FormData) {
  const frequency = text(f, "frequency") as "daily" | "weekly" | "monthly";
  await run("/app/ops", "اتعملت المهمة المتكررة.", async (tx, ctx) => {
    await createRecurringRule(tx, ctx, {
      branchId: text(f, "branchId"), title: text(f, "title"), frequency,
      weekday: frequency === "weekly" ? int(f, "weekday") : null, dayOfMonth: frequency === "monthly" ? int(f, "dayOfMonth") : null,
      startsOn: text(f, "startsOn"), assigneeMembershipId: opt(f, "assignee"), priority: priority(f),
    });
    await generateRecurringTasks(tx, ctx, await orgToday(tx));
  });
}

export async function stopRuleAction(f: FormData) {
  await run("/app/ops", "وقفنا المهمة المتكررة. المهام اللي اتعملت قبل كده باقية.", (tx, ctx) => stopRecurringRule(tx, ctx, text(f, "ruleId")));
}

// ------------------------------------------------------------ inspections --

export async function createTemplateAction(f: FormData) {
  const items: { question: string; kind: "pass_fail" | "number"; min: number | null; max: number | null }[] = [];
  for (let i = 0; i < 8; i++) {
    const question = text(f, `q_${i}`);
    if (!question) continue;
    const kind = text(f, `kind_${i}`) === "number" ? "number" : "pass_fail";
    const num = (k: string) => (text(f, k) === "" ? null : Number(text(f, k)));
    items.push({ question, kind, min: kind === "number" ? num(`min_${i}`) : null, max: kind === "number" ? num(`max_${i}`) : null });
  }
  await run("/app/ops/inspections", (r: { version: number }) => `اتحفظت قائمة الفحص (نسخة ${r.version}).`, (tx, ctx) =>
    createTemplate(tx, ctx, { name: text(f, "name"), items }));
}

export async function startInspectionAction(f: FormData) {
  await run("/app/ops/inspections", "ابدأ جاوب على البنود.", (tx, ctx) => startInspection(tx, ctx, {
    templateId: text(f, "templateId"), branchId: text(f, "branchId"), assetId: opt(f, "assetId"), location: text(f, "location"),
  }), (id: string) => `/app/ops/inspections/${id}`);
}

function readAnswers(f: FormData) {
  const answers: { itemId: string; passed?: boolean; value?: number; note: string }[] = [];
  for (const [k, v] of f.entries()) {
    if (!k.startsWith("a_")) continue;
    const itemId = k.slice(2);
    const raw = String(v).trim();
    if (!raw) continue;
    const note = text(f, `n_${itemId}`);
    if (raw === "pass" || raw === "fail") answers.push({ itemId, passed: raw === "pass", note });
    else if (Number.isFinite(Number(raw))) answers.push({ itemId, value: Number(raw), note });
  }
  return answers;
}

export async function saveAnswersAction(f: FormData) {
  const id = text(f, "inspectionId");
  const finish = text(f, "finish") === "1";
  await run(`/app/ops/inspections/${id}`, (r: { result: string } | null) =>
    !r ? "اتحفظت الإجابات." : r.result === "pass" ? "الفحص عدى." : "الفحص ماعداش، واتعملت مهمة متابعة بأولوية مهمة.", async (tx, ctx) => {
    await answerInspection(tx, ctx, id, readAnswers(f));
    if (finish) return completeInspection(tx, ctx, id, { incompleteReason: text(f, "reason") });
    return null;
  }, (r: { result: string; followUpTaskId: string | null } | null) => {
    if (!r) return `/app/ops/inspections/${id}`;
    return "/app/ops/inspections";
  });
}

// --------------------------------------------------------------- incidents --

export async function reportIncidentAction(f: FormData) {
  await run("/app/ops/incidents", "اتسجلت الحادثة.", (tx, ctx) => reportIncident(tx, ctx, {
    branchId: text(f, "branchId"), title: text(f, "title"), description: text(f, "description"),
    category: text(f, "category") as "operational" | "safety" | "security",
    severity: text(f, "severity") as "low" | "medium" | "high" | "critical", assetId: opt(f, "assetId"),
  }));
}

export async function incidentStatusAction(f: FormData) {
  const status = text(f, "status") === "resolved" ? "resolved" : "investigating";
  await run("/app/ops/incidents", status === "resolved" ? "اتقفلت الحادثة." : "الحادثة بقت تحت التحقيق.", (tx, ctx) =>
    setIncidentStatus(tx, ctx, text(f, "incidentId"), status, text(f, "resolution")));
}

export async function incidentTaskAction(f: FormData) {
  await run("/app/ops/incidents", "اتعملت مهمة متابعة للحادثة.", (tx, ctx) => createTask(tx, ctx, {
    branchId: text(f, "branchId"), title: `متابعة حادثة: ${text(f, "title")}`, priority: "high", incidentId: text(f, "incidentId"),
  }));
}

// ------------------------------------------------------------- maintenance --

export async function registerAssetAction(f: FormData) {
  await run("/app/ops/maintenance", "اتسجل الجهاز.", (tx, ctx) => registerAsset(tx, ctx, {
    branchId: text(f, "branchId"), name: text(f, "name"), location: text(f, "location"), serial: text(f, "serial"),
    serviceEveryDays: text(f, "serviceEveryDays") ? int(f, "serviceEveryDays") : null,
  }));
}

export async function createWorkOrderAction(f: FormData) {
  await run("/app/ops/maintenance", (r: { number: string }) => `اتفتح أمر الصيانة ${r.number}.`, (tx, ctx) =>
    createWorkOrder(tx, ctx, { assetId: text(f, "assetId"), problem: text(f, "problem") }));
}

export async function requestPartAction(f: FormData) {
  await run("/app/ops/maintenance", "اتطلبت القطعة. أمين المخزن لازم يصرفها.", (tx, ctx) =>
    requestPart(tx, ctx, text(f, "workOrderId"), { itemId: text(f, "itemId"), warehouseId: text(f, "warehouseId"), qty: int(f, "qty") || 1 }));
}

export async function issuePartAction(f: FormData) {
  await run("/app/ops/maintenance", (r: { cost: number }) => `اتصرفت القطعة بتكلفة ${money(r.cost)}، واتقيدت مصروف صيانة.`, (tx, ctx) =>
    issuePart(tx, ctx, text(f, "partId")));
}

export async function workOrderStatusAction(f: FormData) {
  const status = text(f, "status") as "in_progress" | "done" | "cancelled";
  await run("/app/ops/maintenance", status === "done" ? "أمر الصيانة خلص والجهاز رجع يشتغل." : "اتحدث أمر الصيانة.", (tx, ctx) =>
    setWorkOrderStatus(tx, ctx, text(f, "workOrderId"), status, { laborMinutes: int(f, "laborMinutes") || 0, notes: text(f, "notes") }));
}
