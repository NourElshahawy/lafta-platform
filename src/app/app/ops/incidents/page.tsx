import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { listBranches } from "@/modules/orgs/service";
import { listIncidents, listOpsAssets } from "@/modules/operations/service";
import { Flash } from "../../flash";
import { requireSession } from "../../lib";
import { incidentStatusAction, incidentTaskAction, reportIncidentAction } from "../actions";
import { CATEGORY, INCIDENT_STATUS, SEVERITY } from "../labels";
import { OpsNav } from "../ops-nav";

export default async function IncidentsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const branches = await listBranches(tx);
    return {
      incidents: await listIncidents(tx, ctx),
      assets: await listOpsAssets(tx, ctx),
      workBranches: branches.filter((b) => can(ctx.access, "ops.work", b.id)),
      manageBranches: new Set(branches.filter((b) => can(ctx.access, "ops.manage", b.id)).map((b) => b.name)),
      branchIds: Object.fromEntries(branches.map((b) => [b.name, b.id])),
    };
  });
  return (
    <>
      <OpsNav />
      <Flash {...flash} />
      <h2>الحوادث</h2>
      {d.incidents.length === 0 ? <p className="muted">مفيش حوادث متسجلة.</p> : (
        <table className="table">
          <thead><tr><th>الحادثة</th><th>الفرع</th><th>النوع</th><th>الخطورة</th><th>الحالة</th><th></th></tr></thead>
          <tbody>
            {d.incidents.map((i) => (
              <tr key={i.id}>
                <td>{i.title}{i.assetName && <span className="muted small"> · {i.assetName}</span>}{i.description && <div className="muted small">{i.description}</div>}{i.resolution && <div className="small">الحل: {i.resolution}</div>}</td>
                <td>{i.branchName}</td><td>{CATEGORY[i.category]}</td>
                <td><span className="badge" style={i.severity === "critical" || i.severity === "high" ? { borderColor: "var(--danger)" } : undefined}>{SEVERITY[i.severity]}</span></td>
                <td>{INCIDENT_STATUS[i.status]}</td>
                <td>
                  {i.status !== "resolved" && d.manageBranches.has(i.branchName) && (
                    <>
                      {i.status === "open" && <form action={incidentStatusAction}><input type="hidden" name="incidentId" value={i.id} /><button name="status" value="investigating" className="secondary">هحقق فيها</button></form>}
                      <form action={incidentTaskAction}><input type="hidden" name="incidentId" value={i.id} /><input type="hidden" name="branchId" value={d.branchIds[i.branchName]} /><input type="hidden" name="title" value={i.title} /><button className="secondary">اعمل مهمة متابعة</button></form>
                      <form action={incidentStatusAction} className="inline-form" style={{ marginTop: 4 }}>
                        <input type="hidden" name="incidentId" value={i.id} />
                        <input name="resolution" required placeholder="اتحلت إزاي؟" aria-label="الحل" />
                        <button name="status" value="resolved">اقفلها</button>
                      </form>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {d.workBranches.length > 0 && (
        <>
          <h3>سجّل حادثة</h3>
          <form action={reportIncidentAction} className="card inline-form">
            <label>حصل إيه؟<input name="title" required placeholder="مثال: تسريب مية في الحمام" /></label>
            <label>الفرع<select name="branchId">{d.workBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label>النوع<select name="category" required defaultValue=""><option value="" disabled>اختار</option>{Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>الخطورة<select name="severity" defaultValue="medium">{Object.entries(SEVERITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>الجهاز (اختياري)<select name="assetId"><option value="">—</option>{d.assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <label className="full">التفاصيل<input name="description" /></label>
            <button type="submit">سجّل</button>
          </form>
        </>
      )}
    </>
  );
}
