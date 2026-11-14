import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { ACTIVITIES, companyLogo, getActivities, listBranches } from "@/modules/orgs/service";
import { LogoField } from "./logo-field";
import { Flash } from "../../flash";
import { requireSession } from "../../lib";
import { Icon } from "../../shell/icons";
import { SettingsNav } from "../settings-nav";
import { VatQuestion } from "../../shell/vat-question";
import { vatStatus } from "@/modules/tax/status";
import { addBranchAction, createCompanyAction, saveActivitiesAction } from "../actions";

export default async function CompanyPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org, orgs } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    canEdit: ctx.access.grants.has("org.manage"),
    canBranches: ctx.access.grants.get("branches.manage") === "*",
    activities: await getActivities(tx),
    vat: await vatStatus(tx),
    logo: await companyLogo(tx),
    branches: (await listBranches(tx)).filter((b) => b.isActive),
  }));
  return (
    <>
      <SettingsNav title="بيانات الشركة" lead="اسم الشركة وفروعها ونشاطها، وشركاتك التانية في لفتة." />
      <Flash {...flash} />
      <section className="card settings-card">
        <div className="settings-card-head">
          <span className="tile-icon small"><Icon name="store" size={18} /></span>
          <h2>{org.name}</h2>
        </div>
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
        <p className="muted small">الفرع الجديد مش بيتشغّل لوحده في أنظمة الشركة؛ ده بيحصل باختيارك من <Link href="/app/settings/products">الفروع في المنتجات</Link>.</p>
      </section>

      <VatQuestion status={d.vat} back="company" canAnswer={d.canEdit} />

      <LogoField logo={d.logo} canEdit={d.canEdit} />

      <div className="settings-grid">
        <form action={saveActivitiesAction} className="card settings-card">
          <div className="settings-card-head">
            <span className="tile-icon small"><Icon name="layers" size={18} /></span>
            <h2>النشاط</h2>
          </div>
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

        <form action={createCompanyAction} className="card stack settings-card">
          <div className="settings-card-head">
            <span className="tile-icon small"><Icon name="grid" size={18} /></span>
            <h2>شركاتك</h2>
          </div>
          <ul className="list">{orgs.map((o) => <li key={o.id}>{o.name}{o.id === org.id ? " (مفتوحة دلوقتي)" : ""}</li>)}</ul>
          <label>اسم الشركة الجديدة<input name="name" required minLength={2} maxLength={120} /></label>
          <label>نشاطها الأساسي
            <select name="businessType" defaultValue="other">{Object.entries(ACTIVITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          <label>اسم أول فرع (اختياري)<input name="branchName" maxLength={120} /></label>
          <button type="submit" className="secondary">اعمل شركة جديدة</button>
        </form>
      </div>
    </>
  );
}
