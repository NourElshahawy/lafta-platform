import Link from "next/link";
import { notFound } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { listTasks, listWorkers, taskHistory } from "@/modules/operations/service";
import { Flash } from "../../../flash";
import { requireSession } from "../../../lib";
import { assignAction, commentAction, taskStatusAction } from "../../actions";
import { PRIORITY, TASK_STATUS } from "../../labels";
import { OpsNav } from "../../ops-nav";

export default async function TaskPage({ params, searchParams }: { params: Promise<{ taskId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { taskId } = await params;
  const flash = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(taskId)) notFound();
  const { user, org } = await requireSession();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const task = (await listTasks(tx, ctx, { taskId }))[0];
    if (!task) return null;
    return {
      task,
      history: await taskHistory(tx, ctx, taskId),
      workers: (await listWorkers(tx, ctx)).filter((w) => w.branchIds === null || w.branchIds.includes(task.branchId)),
      manage: can(ctx.access, "ops.manage", task.branchId),
    };
  });
  if (!d) notFound();
  const t = d.task;
  const open = t.status === "todo" || t.status === "in_progress";
  const canMove = d.manage || t.mine;
  return (
    <>
      <OpsNav />
      <Flash {...flash} />
      <p className="small"><Link href="/app/ops">المهام</Link></p>
      <h2>{t.title} <span className="badge">{TASK_STATUS[t.status]}</span>{t.sensitive && <span className="badge">حساسة</span>}</h2>
      <p className="muted">{t.branchName} · أولوية {PRIORITY[t.priority]} · {t.dueOn ? `آخر ميعاد ${t.dueOn}` : "من غير ميعاد"}{t.overdue && " · متأخرة"}{t.assetName && ` · ${t.assetName}`}</p>
      {t.description && <p>{t.description}</p>}
      {t.completionNote && <p className="card"><strong>اللي اتعمل:</strong> {t.completionNote}</p>}

      {open && canMove && (
        <form action={taskStatusAction} className="card inline-form">
          <input type="hidden" name="taskId" value={t.id} />
          <label className="full">ملاحظة {t.sensitive ? "(لازم تكتب عملت إيه)" : "(اختياري)"}<input name="note" required={t.sensitive} /></label>
          <button name="status" value="done">خلصت</button>
          {t.status === "todo" && <button name="status" value="in_progress" className="secondary">ابدأ</button>}
          {d.manage && <button name="status" value="cancelled" className="secondary">الغي المهمة</button>}
        </form>
      )}
      {open && d.manage && (
        <form action={assignAction} className="inline-form">
          <input type="hidden" name="taskId" value={t.id} />
          <label>المسؤول<select name="assignee" defaultValue={t.assigneeMembershipId ?? ""}><option value="">مش متحدد</option>{d.workers.map((w) => <option key={w.membershipId} value={w.membershipId}>{w.name}</option>)}</select></label>
          <button className="secondary">غيّر المسؤول</button>
        </form>
      )}

      <h3>اللي حصل في المهمة</h3>
      <ul className="alerts">
        {d.history.map((h, i) => (
          <li key={i} className="card alert">
            <span className="muted small">{new Date(h.at).toLocaleString("ar-EG")} · {h.by ?? "النظام"}</span><br />
            {h.kind === "created" && "اتعملت المهمة"}
            {h.kind === "status" && `${TASK_STATUS[h.from ?? ""] ?? h.from} ← ${TASK_STATUS[h.to ?? ""] ?? h.to}`}
            {h.kind === "assigned" && "اتغير المسؤول"}
            {h.body && h.kind !== "assigned" && <>{h.kind !== "comment" && ": "}{h.body}</>}
          </li>
        ))}
      </ul>
      <form action={commentAction} className="inline-form">
        <input type="hidden" name="taskId" value={t.id} />
        <label className="full">تعليق<input name="body" required /></label>
        <button className="secondary">ضيف تعليق</button>
      </form>
    </>
  );
}
