import Link from "next/link";
import { notFound } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { listInspections, listTemplates } from "@/modules/operations/service";
import { Flash } from "../../../flash";
import { requireSession } from "../../../lib";
import { saveAnswersAction } from "../../actions";
import { OpsNav } from "../../ops-nav";

export default async function InspectionPage({ params, searchParams }: { params: Promise<{ inspectionId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { inspectionId } = await params;
  const flash = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(inspectionId)) notFound();
  const { user, org } = await requireSession();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const ins = (await listInspections(tx, ctx, { id: inspectionId }))[0];
    if (!ins) return null;
    return { ins, tpl: (await listTemplates(tx, ctx, { templateId: ins.templateId }))[0]!, manage: ctx.access.grants.has("ops.manage") };
  });
  if (!d) notFound();
  const { ins, tpl } = d;
  const open = ins.status === "in_progress";
  const answered = tpl.items.filter((it) => ins.answers[it.id]).length;
  return (
    <>
      <OpsNav />
      <Flash {...flash} />
      <p className="small"><Link href="/app/ops/inspections">التفتيش</Link></p>
      <h2>{ins.templateName} <span className="muted small">نسخة {ins.version}</span></h2>
      <p className="muted">{ins.branchName}{ins.assetName && ` · ${ins.assetName}`}{ins.location && ` · ${ins.location}`} · اتجاوب {answered} من {tpl.items.length}</p>
      {!open && <p className="card"><strong>{ins.result === "pass" ? "الفحص عدى." : "الفحص ماعداش، واتعملت مهمة متابعة في المهام."}</strong></p>}
      <form action={saveAnswersAction} className="card" style={{ maxWidth: "none" }}>
        <input type="hidden" name="inspectionId" value={ins.id} />
        <table className="table">
          <thead><tr><th>البند</th><th>الإجابة</th><th>ملاحظة</th></tr></thead>
          <tbody>
            {tpl.items.map((it) => {
              const a = ins.answers[it.id];
              return (
                <tr key={it.id}>
                  <td>{it.question}{it.kind === "number" && <span className="muted small"> (المسموح {it.min ?? "—"} لحد {it.max ?? "—"})</span>}{a && !a.passed && <span className="badge" style={{ borderColor: "var(--danger)" }}>مش تمام</span>}</td>
                  <td>
                    {it.kind === "number"
                      ? <input name={`a_${it.id}`} type="text" data-number="" inputMode="decimal" step="any" defaultValue={a?.value ?? ""} disabled={!open} aria-label={it.question} />
                      : (
                        <select name={`a_${it.id}`} defaultValue={a ? (a.passed ? "pass" : "fail") : ""} disabled={!open} aria-label={it.question}>
                          <option value="">—</option><option value="pass">تمام</option><option value="fail">مش تمام</option>
                        </select>
                      )}
                  </td>
                  <td><input name={`n_${it.id}`} defaultValue={a?.note ?? ""} disabled={!open} aria-label="ملاحظة" /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {open && (
          <div className="inline-form">
            {d.manage && <label>لو هتقفله ناقص، اكتب السبب<input name="reason" /></label>}
            <button name="finish" value="0" className="secondary">احفظ</button>
            <button name="finish" value="1">احفظ واقفل الفحص</button>
          </div>
        )}
      </form>
    </>
  );
}
