import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { orgToday } from "@/server/kernel/numbers";
import { listBranches } from "@/modules/orgs/service";
import { generateRecurringTasks, listOpsAssets, listRecurringRules, listTasks, listWorkers } from "@/modules/operations/service";
import { Flash } from "../flash";
import { requireSession } from "../lib";
import { createRuleAction, createTaskAction, stopRuleAction, taskStatusAction } from "./actions";
import { FREQUENCY, PRIORITY, TASK_STATUS, WEEKDAYS } from "./labels";
import { OpsNav } from "./ops-nav";

export default async function OpsTasksPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const today = await orgToday(tx);
    await generateRecurringTasks(tx, ctx, today);
    return {
      today,
      tasks: await listTasks(tx, ctx, { open: true }),
      rules: await listRecurringRules(tx, ctx),
      workers: await listWorkers(tx, ctx),
      branches: (await listBranches(tx)).filter((b) => can(ctx.access, "ops.manage", b.id)),
      assets: await listOpsAssets(tx, ctx),
    };
  });
  const mine = d.tasks.filter((t) => t.mine && (t.status === "todo" || t.status === "in_progress"));
  const manage = d.branches.length > 0;
  return (
    <>
      <OpsNav />
      <Flash {...flash} />
      <h2>المهام</h2>
      {mine.length > 0 && <p><strong>عليك {mine.length} مهمة.</strong> {mine.filter((t) => t.overdue).length > 0 && <span>منهم {mine.filter((t) => t.overdue).length} متأخرة.</span>}</p>}
      {d.tasks.length === 0 ? <p className="muted">مفيش مهام مفتوحة. ضيف مهمة أو اعمل مهمة متكررة زي "فتح الفرع" كل يوم.</p> : (
        <table className="table">
          <thead><tr><th>المهمة</th><th>الفرع</th><th>المسؤول</th><th>الميعاد</th><th>الأولوية</th><th>الحالة</th><th></th></tr></thead>
          <tbody>
            {d.tasks.map((t) => (
              <tr key={t.id}>
                <td><Link href={`/app/ops/tasks/${t.id}`}>{t.title}</Link>{t.sensitive && <span className="badge">حساسة</span>}{t.assetName && <span className="muted small"> · {t.assetName}</span>}</td>
                <td>{t.branchName}</td>
                <td>{t.assigneeName ?? <span className="muted">مش متحددة</span>}{t.needsReassign && <span className="badge" data-reassign={t.id}> محتاجة تتكلّف لحد تاني (صلاحيته في الفرع اتشالت)</span>}</td>
                <td>{t.dueOn ?? "—"}{t.overdue && <span className="badge" style={{ borderColor: "var(--danger)" }}>متأخرة</span>}</td>
                <td>{PRIORITY[t.priority]}</td>
                <td><span className={`badge ${t.status === "done" ? "completed" : ""}`}>{TASK_STATUS[t.status]}</span></td>
                <td>
                  {t.status === "todo" && (t.mine || manage) && (
                    <form action={taskStatusAction}><input type="hidden" name="taskId" value={t.id} /><input type="hidden" name="back" value="list" />
                      <input type="hidden" name="status" value="in_progress" /><button className="secondary">ابدأ</button></form>
                  )}
                  {(t.status === "todo" || t.status === "in_progress") && !t.sensitive && (t.mine || manage) && (
                    <form action={taskStatusAction}><input type="hidden" name="taskId" value={t.id} /><input type="hidden" name="back" value="list" />
                      <input type="hidden" name="status" value="done" /><button>خلصت</button></form>
                  )}
                  {t.sensitive && t.status !== "done" && <Link href={`/app/ops/tasks/${t.id}`} className="small">اقفلها بملاحظة</Link>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {manage && (
        <>
          <h3>مهمة جديدة</h3>
          <form action={createTaskAction} className="card inline-form">
            <label>المهمة<input name="title" required placeholder="مثال: تنظيف غرفة التعقيم" /></label>
            <label>الفرع<select name="branchId">{d.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label>المسؤول<select name="assignee"><option value="">بعدين</option>{d.workers.map((w) => <option key={w.membershipId} value={w.membershipId}>{w.name}</option>)}</select></label>
            <label>آخر ميعاد<input name="dueOn" type="date" defaultValue={d.today} /></label>
            <label>الأولوية<select name="priority" defaultValue="normal">{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>الجهاز (اختياري)<select name="assetId"><option value="">—</option>{d.assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <label className="full">التفاصيل<input name="description" /></label>
            <label><input type="checkbox" name="sensitive" /> حساسة (لازم ملاحظة عند القفل)</label>
            <button type="submit">ضيف المهمة</button>
          </form>
          <p className="muted small">المسؤول لازم يكون بيشتغل في نفس الفرع، وإلا المهمة مش هتتحفظ.</p>
        </>
      )}

      <h3>المهام المتكررة</h3>
      {d.rules.length === 0 ? <p className="muted">مفيش مهام متكررة.</p> : (
        <table className="table">
          <thead><tr><th>المهمة</th><th>الفرع</th><th>بتتكرر</th><th>المسؤول</th><th></th></tr></thead>
          <tbody>
            {d.rules.map((r) => (
              <tr key={r.id}>
                <td>{r.title}</td><td>{r.branchName}</td>
                <td>{FREQUENCY[r.frequency]}{r.weekday !== null && ` (${WEEKDAYS[r.weekday]})`}{r.dayOfMonth !== null && ` (يوم ${r.dayOfMonth})`}</td>
                <td>{r.assigneeName ?? "—"}</td>
                <td>{r.active ? (manage && <form action={stopRuleAction}><input type="hidden" name="ruleId" value={r.id} /><button className="secondary">وقّفها</button></form>) : <span className="badge">متوقفة</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {manage && (
        <form action={createRuleAction} className="card inline-form">
          <label>المهمة<input name="title" required placeholder="مثال: فتح الفرع وتشغيل الأجهزة" /></label>
          <label>الفرع<select name="branchId">{d.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label>بتتكرر<select name="frequency">{Object.entries(FREQUENCY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>يوم الأسبوع<select name="weekday">{WEEKDAYS.map((w, i) => <option key={w} value={i}>{w}</option>)}</select></label>
          <label>يوم الشهر<input name="dayOfMonth" type="text" data-number="" inputMode="decimal" min={1} max={28} defaultValue={1} /></label>
          <label>من يوم<input name="startsOn" type="date" defaultValue={d.today} required /></label>
          <label>المسؤول<select name="assignee"><option value="">—</option>{d.workers.map((w) => <option key={w.membershipId} value={w.membershipId}>{w.name}</option>)}</select></label>
          <label>الأولوية<select name="priority" defaultValue="normal">{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <button type="submit">اعمل المهمة المتكررة</button>
        </form>
      )}
    </>
  );
}
