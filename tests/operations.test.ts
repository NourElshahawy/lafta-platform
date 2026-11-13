import { describe, expect, it } from "vitest";
import { orgToday } from "@/server/kernel/numbers";
import { addTeamMember, as, newOrg, type TestOrg } from "./helpers";
import { createBranch } from "@/modules/orgs/service";
import { createItem, listWarehouses, stockIn, stockLevels } from "@/modules/inventory/service";
import { trialBalance } from "@/modules/ledger/service";
import {
  answerInspection, assignTask, commentOnTask, completeInspection, createRecurringRule, createTask, createTemplate, createWorkOrder,
  generateRecurringTasks, issuePart, listOpsAssets, listTasks, listTemplates, listWorkOrders, opsReport, registerAsset, reportIncident,
  requestPart, setIncidentStatus, setTaskStatus, setWorkOrderStatus, startInspection, taskHistory,
} from "@/modules/operations/service";
import type { User } from "@/modules/identity/service";

const membership = (org: TestOrg, user: User) => as(user, org.orgId, async (_tx, ctx) => ctx.access.membershipId);

describe("operations: tasks", () => {
  it("assigns only to people who work in the branch, and a sensitive task needs a note to close", async () => {
    const org = await newOrg();
    const branch2 = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع المعادي" }));
    const staff = await addTeamMember(org, "receptionist", org.branchId);
    const staffId = await membership(org, staff);

    await expect(as(org.owner, org.orgId, (tx, ctx) =>
      createTask(tx, ctx, { branchId: branch2, title: "تنظيف المخزن", assigneeMembershipId: staffId }))).rejects.toMatchObject({ code: "assignee_branch" });

    const taskId = await as(org.owner, org.orgId, (tx, ctx) =>
      createTask(tx, ctx, { branchId: org.branchId, title: "عد الخزنة", sensitive: true, assigneeMembershipId: staffId, priority: "high" }));
    // The receptionist cannot create tasks, but can work on the one given to them.
    await expect(as(staff, org.orgId, (tx, ctx) => createTask(tx, ctx, { branchId: org.branchId, title: "x" }))).rejects.toMatchObject({ status: 403 });
    await as(staff, org.orgId, (tx, ctx) => setTaskStatus(tx, ctx, taskId, "in_progress"));
    await as(staff, org.orgId, (tx, ctx) => commentOnTask(tx, ctx, taskId, "بدأت العد"));
    await expect(as(staff, org.orgId, (tx, ctx) => setTaskStatus(tx, ctx, taskId, "done"))).rejects.toMatchObject({ code: "note_required" });
    await expect(as(staff, org.orgId, (tx, ctx) => setTaskStatus(tx, ctx, taskId, "cancelled"))).rejects.toMatchObject({ status: 403 });
    await as(staff, org.orgId, (tx, ctx) => setTaskStatus(tx, ctx, taskId, "done", "الخزنة مظبوطة 12,400 جنيه"));
    await expect(as(org.owner, org.orgId, (tx, ctx) => setTaskStatus(tx, ctx, taskId, "todo"))).rejects.toMatchObject({ code: "bad_transition" });

    const history = await as(org.owner, org.orgId, (tx, ctx) => taskHistory(tx, ctx, taskId));
    expect(history.map((h) => h.kind)).toEqual(["created", "status", "comment", "status"]);
    // The history cannot be rewritten by the app.
    await expect(as(org.owner, org.orgId, (tx) => tx.query("UPDATE ops_task_events SET body = 'x'"))).rejects.toThrow();

    // A task that is not theirs cannot be moved by the receptionist.
    const other = await as(org.owner, org.orgId, (tx, ctx) => createTask(tx, ctx, { branchId: org.branchId, title: "ترتيب الرفوف" }));
    await expect(as(staff, org.orgId, (tx, ctx) => setTaskStatus(tx, ctx, other, "done"))).rejects.toMatchObject({ status: 403 });
    await as(org.owner, org.orgId, (tx, ctx) => assignTask(tx, ctx, other, staffId));
    await as(staff, org.orgId, (tx, ctx) => setTaskStatus(tx, ctx, other, "done"));
  });

  it("recurring tasks are created once per date, skip dates are respected, and cancelled tasks are not counted as done", async () => {
    const org = await newOrg();
    // "Today" is the company's own day (its time zone), as the service counts it. Taking the UTC
    // date instead made this test fail every night between midnight in Cairo and midnight UTC.
    const today = await as(org.owner, org.orgId, (tx) => orgToday(tx));
    const back = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) - days * 86400000).toISOString().slice(0, 10);
    const start = back(6);
    const skip = back(2);
    await as(org.owner, org.orgId, (tx, ctx) =>
      createRecurringRule(tx, ctx, { branchId: org.branchId, title: "فتح الفرع", frequency: "daily", startsOn: start, skipDates: [skip] }));
    const first = await as(org.owner, org.orgId, (tx, ctx) => generateRecurringTasks(tx, ctx, today));
    expect(first).toBe(6); // 7 days minus one skipped
    const second = await as(org.owner, org.orgId, (tx, ctx) => generateRecurringTasks(tx, ctx, today));
    expect(second).toBe(0);

    const tasks = await as(org.owner, org.orgId, (tx, ctx) => listTasks(tx, ctx, { open: true }));
    expect(tasks.filter((t) => t.overdue)).toHaveLength(5);
    await as(org.owner, org.orgId, (tx, ctx) => setTaskStatus(tx, ctx, tasks[0]!.id, "cancelled"));
    await as(org.owner, org.orgId, (tx, ctx) => setTaskStatus(tx, ctx, tasks[1]!.id, "done"));
    const report = await as(org.owner, org.orgId, (tx, ctx) => opsReport(tx, ctx));
    expect(report[0]).toMatchObject({ tasksDone: 1, tasksOverdue: 3, onTimeRate: 0 });
  });

  it("weekly rules need a weekday", async () => {
    const org = await newOrg();
    await expect(as(org.owner, org.orgId, (tx, ctx) =>
      createRecurringRule(tx, ctx, { branchId: org.branchId, title: "جرد", frequency: "weekly", startsOn: "2026-11-01" }))).rejects.toMatchObject({ status: 400 });
  });
});

describe("operations: inspections", () => {
  it("a number outside its limits fails the inspection and opens a follow-up task", async () => {
    const org = await newOrg();
    const staff = await addTeamMember(org, "receptionist", org.branchId);
    const v1 = await as(org.owner, org.orgId, (tx, ctx) => createTemplate(tx, ctx, {
      name: "فحص الثلاجة", items: [{ question: "الباب بيقفل كويس؟", kind: "pass_fail" }, { question: "درجة الحرارة", kind: "number", min: 2, max: 8 }],
    }));
    const v2 = await as(org.owner, org.orgId, (tx, ctx) => createTemplate(tx, ctx, {
      name: "فحص الثلاجة", items: [{ question: "الباب بيقفل كويس؟", kind: "pass_fail" }, { question: "درجة الحرارة", kind: "number", min: 2, max: 8 }, { question: "نظيفة؟", kind: "pass_fail" }],
    }));
    expect(v2.version).toBe(2);
    await expect(as(staff, org.orgId, (tx, ctx) => startInspection(tx, ctx, { templateId: v1.id, branchId: org.branchId }))).rejects.toMatchObject({ status: 400 });

    const tpl = (await as(staff, org.orgId, (tx, ctx) => listTemplates(tx, ctx)))[0]!;
    expect(tpl.items).toHaveLength(3);
    const insp = await as(staff, org.orgId, (tx, ctx) => startInspection(tx, ctx, { templateId: tpl.id, branchId: org.branchId }));
    await as(staff, org.orgId, (tx, ctx) => answerInspection(tx, ctx, insp, [
      { itemId: tpl.items[0]!.id, passed: true }, { itemId: tpl.items[1]!.id, value: 11 },
    ]));
    // Not everything answered: the receptionist cannot close it, even with a reason.
    await expect(as(staff, org.orgId, (tx, ctx) => completeInspection(tx, ctx, insp, { incompleteReason: "مستعجل" }))).rejects.toMatchObject({ code: "incomplete" });
    await as(staff, org.orgId, (tx, ctx) => answerInspection(tx, ctx, insp, [{ itemId: tpl.items[2]!.id, passed: true }]));
    const done = await as(staff, org.orgId, (tx, ctx) => completeInspection(tx, ctx, insp));
    expect(done.result).toBe("fail");
    expect(done.followUpTaskId).not.toBeNull();
    await expect(as(staff, org.orgId, (tx, ctx) => answerInspection(tx, ctx, insp, [{ itemId: tpl.items[1]!.id, value: 5 }]))).rejects.toMatchObject({ code: "closed" });

    // A manager can close an incomplete one with a reason; all answered and passing gives pass.
    const insp2 = await as(org.owner, org.orgId, (tx, ctx) => startInspection(tx, ctx, { templateId: tpl.id, branchId: org.branchId }));
    await as(org.owner, org.orgId, (tx, ctx) => answerInspection(tx, ctx, insp2, [{ itemId: tpl.items[1]!.id, value: 4 }]));
    await expect(as(org.owner, org.orgId, (tx, ctx) => completeInspection(tx, ctx, insp2))).rejects.toMatchObject({ code: "incomplete" });
    expect((await as(org.owner, org.orgId, (tx, ctx) => completeInspection(tx, ctx, insp2, { incompleteReason: "الفني مشي بدري" }))).result).toBe("pass");

    const report = await as(org.owner, org.orgId, (tx, ctx) => opsReport(tx, ctx));
    expect(report[0]).toMatchObject({ inspections: 2, inspectionPassRate: 50 });
  });
});

describe("operations: incidents and maintenance", () => {
  it("issuing a spare part takes it out of stock and books it as maintenance expense, once", async () => {
    const org = await newOrg();
    const wh = (await as(org.owner, org.orgId, (tx, ctx) => listWarehouses(tx, ctx)))[0]!.id;
    const itemId = await as(org.owner, org.orgId, async (tx, ctx) => {
      const id = await createItem(tx, ctx, { name: "فلتر تكييف" });
      await stockIn(tx, ctx, id, wh, 4, 60000, { kind: "adjustment", refType: "test" });
      return id;
    });
    const tech = await addTeamMember(org, "provider", org.branchId);
    const assetId = await as(org.owner, org.orgId, (tx, ctx) =>
      registerAsset(tx, ctx, { branchId: org.branchId, name: "تكييف الاستقبال", serviceEveryDays: 90 }));
    const incident = await as(tech, org.orgId, (tx, ctx) =>
      reportIncident(tx, ctx, { branchId: org.branchId, title: "التكييف بيسرب مية", category: "safety", severity: "high", assetId }));
    const wo = await as(tech, org.orgId, (tx, ctx) => createWorkOrder(tx, ctx, { assetId, problem: "تسريب", incidentId: incident }));
    expect(wo.number).toMatch(/^WO-\d{4}-000001$/);
    expect((await as(org.owner, org.orgId, (tx, ctx) => listOpsAssets(tx, ctx)))[0]!.status).toBe("out_of_service");

    const part = await as(tech, org.orgId, (tx, ctx) => requestPart(tx, ctx, wo.id, { itemId, warehouseId: wh, qty: 2 }));
    await expect(as(tech, org.orgId, (tx, ctx) => setWorkOrderStatus(tx, ctx, wo.id, "done"))).rejects.toMatchObject({ code: "parts_waiting" });
    // The technician cannot take parts out of the store by themselves.
    await expect(as(tech, org.orgId, (tx, ctx) => issuePart(tx, ctx, part))).rejects.toMatchObject({ status: 403 });
    expect(await as(org.owner, org.orgId, (tx, ctx) => issuePart(tx, ctx, part))).toEqual({ cost: 30000 });
    await expect(as(org.owner, org.orgId, (tx, ctx) => issuePart(tx, ctx, part))).rejects.toMatchObject({ code: "bad_transition" });
    await as(tech, org.orgId, (tx, ctx) => setWorkOrderStatus(tx, ctx, wo.id, "done", { laborMinutes: 45 }));

    expect((await as(org.owner, org.orgId, (tx, ctx) => stockLevels(tx, ctx)))[0]!.qty).toBe(2);
    const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(tb.find((r) => r.code === "5107")?.debit).toBe(30000);
    const asset = (await as(org.owner, org.orgId, (tx, ctx) => listOpsAssets(tx, ctx)))[0]!;
    expect(asset.status).toBe("active");
    expect(asset.lastServiceOn).not.toBeNull();
    expect((await as(org.owner, org.orgId, (tx, ctx) => listWorkOrders(tx, ctx)))[0]!.parts[0]).toMatchObject({ status: "issued", cost: 30000 });

    // Incidents: the technician cannot resolve, and resolving needs a resolution.
    await expect(as(tech, org.orgId, (tx, ctx) => setIncidentStatus(tx, ctx, incident, "resolved", "اتصلح"))).rejects.toMatchObject({ status: 403 });
    await expect(as(org.owner, org.orgId, (tx, ctx) => setIncidentStatus(tx, ctx, incident, "resolved"))).rejects.toMatchObject({ code: "resolution_required" });
    await as(org.owner, org.orgId, (tx, ctx) => setIncidentStatus(tx, ctx, incident, "resolved", "اتغير الفلتر"));
    expect((await as(org.owner, org.orgId, (tx, ctx) => opsReport(tx, ctx)))[0]).toMatchObject({ openIncidents: 0, openWorkOrders: 0 });
  });

  it("an incident must be classified", async () => {
    const org = await newOrg();
    await expect(as(org.owner, org.orgId, (tx, ctx) =>
      // @ts-expect-error category is required
      reportIncident(tx, ctx, { branchId: org.branchId, title: "حاجة", severity: "low" }))).rejects.toThrow();
  });

  it("another company cannot see the tasks", async () => {
    const a = await newOrg();
    const b = await newOrg();
    await as(a.owner, a.orgId, (tx, ctx) => createTask(tx, ctx, { branchId: a.branchId, title: "سر" }));
    expect(await as(b.owner, b.orgId, (tx, ctx) => listTasks(tx, ctx))).toHaveLength(0);
  });
});
