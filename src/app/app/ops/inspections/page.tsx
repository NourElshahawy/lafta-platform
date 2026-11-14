import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { listBranches } from "@/modules/orgs/service";
import { listInspections, listOpsAssets, listTemplates } from "@/modules/operations/service";
import { Flash } from "../../flash";
import { requireSession } from "../../lib";
import { createTemplateAction, startInspectionAction } from "../actions";
import { OpsNav } from "../ops-nav";

export default async function InspectionsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    templates: await listTemplates(tx, ctx),
    inspections: await listInspections(tx, ctx),
    assets: await listOpsAssets(tx, ctx),
    branches: (await listBranches(tx)).filter((b) => can(ctx.access, "ops.work", b.id)),
    manage: ctx.access.grants.has("ops.manage"),
  }));
  return (
    <>
      <OpsNav />
      <Flash {...flash} />
      <h2>التفتيش</h2>
      {d.templates.length === 0 ? <p className="muted">مفيش قوائم فحص. {d.manage ? "اعمل واحدة تحت، مثال: فحص الثلاجة أو نظافة الفرع." : "اطلب من المدير يعمل قائمة."}</p> : d.branches.length > 0 && (
        <form action={startInspectionAction} className="card inline-form">
          <label>قائمة الفحص<select name="templateId">{d.templates.map((t) => <option key={t.id} value={t.id}>{t.name} (نسخة {t.version}، {t.items.length} بند)</option>)}</select></label>
          <label>الفرع<select name="branchId">{d.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label>الجهاز (اختياري)<select name="assetId"><option value="">—</option>{d.assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          <label>المكان<input name="location" placeholder="مثال: المطبخ" /></label>
          <button type="submit">ابدأ فحص</button>
        </form>
      )}

      <h3>آخر الفحوصات</h3>
      {d.inspections.length === 0 ? <p className="muted">لسه مفيش فحوصات.</p> : (
        <table className="table">
          <thead><tr><th>القائمة</th><th>الفرع</th><th>الجهاز أو المكان</th><th>اليوم</th><th>النتيجة</th></tr></thead>
          <tbody>
            {d.inspections.map((i) => (
              <tr key={i.id}>
                <td><Link href={`/app/ops/inspections/${i.id}`}>{i.templateName}</Link> <span className="muted small">ن{i.version}</span></td>
                <td>{i.branchName}</td><td>{i.assetName ?? (i.location || "—")}</td>
                <td>{new Date(i.createdAt).toLocaleDateString("ar-EG")}</td>
                <td>{i.status === "in_progress" ? <span className="badge">لسه شغال</span> : i.result === "pass" ? <span className="badge completed">عدى</span> : <span className="badge" style={{ borderColor: "var(--danger)" }}>ماعداش</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {d.manage && (
        <>
          <h3>قائمة فحص جديدة</h3>
          <p className="muted small">لو كتبت نفس الاسم بتاع قائمة موجودة، هتتعمل نسخة جديدة والقديمة تتقفل. الفحوصات القديمة بتفضل على نسختها.</p>
          <form action={createTemplateAction} className="card" style={{ maxWidth: "none" }}>
            <label>اسم القائمة<input name="name" required placeholder="مثال: فحص الثلاجة" /></label>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="inline-form" style={{ marginTop: 0 }}>
                <label>بند {i + 1}<input name={`q_${i}`} required={i === 0} placeholder={i === 0 ? "مثال: درجة الحرارة" : ""} /></label>
                <label>النوع<select name={`kind_${i}`}><option value="pass_fail">تمام / مش تمام</option><option value="number">رقم</option></select></label>
                <label>أقل رقم<input name={`min_${i}`} type="text" data-number="" inputMode="decimal" step="any" /></label>
                <label>أكبر رقم<input name={`max_${i}`} type="text" data-number="" inputMode="decimal" step="any" /></label>
              </div>
            ))}
            <button type="submit">احفظ القائمة</button>
          </form>
        </>
      )}
    </>
  );
}
