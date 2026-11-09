import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { ACTIVITIES, getActivities, listBranches } from "@/modules/orgs/service";
import { Flash } from "../../flash";
import { requireSession } from "../../lib";
import { SettingsNav } from "../settings-nav";
import { addBranchAction, createCompanyAction, saveActivitiesAction } from "../actions";

export default async function CompanyPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org, orgs } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    canEdit: ctx.access.grants.has("org.manage"),
    canBranches: ctx.access.grants.get("branches.manage") === "*",
    activities: await getActivities(tx),
    branches: (await listBranches(tx)).filter((b) => b.isActive),
  }));
  return (
    <>
      <SettingsNav />
      <Flash {...flash} />
      <h2>بيانات الشركة</h2>
      <div className="card">
        <p><strong>{org.name}</strong></p>
        <p className="muted">
          {d.branches.length === 0
            ? "الشركة مالهاش فروع. ده عادي لو شغلك أونلاين؛ لو عندك مكان تقدر تضيف فرع."
            : `الفروع: ${d.branches.map((b) => b.name).join("، ")}.`}
        </p>
        {d.canBranches && (
          <form action={addBranchAction} className="row">
            <label>فرع جديد<input name="name" required maxLength={120} /></label>
            <label>العنوان (اختياري)<input name="address" maxLength={300} /></label>
            <button type="submit" className="secondary">ضيف الفرع</button>
          </form>
        )}
        <p className="muted small">الفرع الجديد مش بيتربط لوحده بالمتجر أو الموقع أو الحجز؛ ده بيحصل باختيارك من <Link href="/app/settings/products">الفروع في المنتجات</Link>.</p>
      </div>

      <h2>النشاط</h2>
      <form action={saveActivitiesAction} className="card" style={{ maxWidth: 620 }}>
        <fieldset disabled={!d.canEdit}>
          <label>النشاط الأساسي
            <select name="primary" defaultValue={d.activities.primary}>
              {Object.entries(ACTIVITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <p>أنشطة تانية</p>
          {Object.entries(ACTIVITIES).filter(([k]) => k !== "other").map(([k, v]) => (
            <label key={k} className="check">
              <input type="checkbox" name="secondary" value={k} defaultChecked={(d.activities.secondary as string[]).includes(k)} /> {v}
            </label>
          ))}
        </fieldset>
        {d.canEdit ? <button type="submit">احفظ</button> : <p className="muted small">مالكش صلاحية تعدّل بيانات الشركة.</p>}
      </form>

      <h2>شركاتك</h2>
      <ul>{orgs.map((o) => <li key={o.id}>{o.name}{o.id === org.id ? " (مفتوحة دلوقتي)" : ""}</li>)}</ul>
      <form action={createCompanyAction} className="card stack" style={{ maxWidth: 560 }}>
        <label>اسم الشركة الجديدة<input name="name" required minLength={2} maxLength={120} /></label>
        <label>نشاطها الأساسي
          <select name="businessType" defaultValue="other">{Object.entries(ACTIVITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label>اسم أول فرع (اختياري)<input name="branchName" maxLength={120} /></label>
        <button type="submit" className="secondary">اعمل شركة جديدة</button>
      </form>
    </>
  );
}
