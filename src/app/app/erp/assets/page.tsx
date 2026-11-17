import { randomUUID } from "node:crypto";
import { withOrg } from "@/server/kernel/db";
import { localDate } from "@/server/kernel/time";
import { listAssets } from "@/modules/assets/service";
import { getOrganization, listBranches } from "@/modules/orgs/service";
import { Flash } from "../../flash";
import { money, requireSession } from "../../lib";
import { addAssetAction, depreciateAction, disposeAssetAction } from "../advanced-actions";
import { ErpNav } from "../erp-nav";
import { OverdrawField } from "../overdraw-field";

export default async function AssetsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    canOverdraw: ctx.access.grants.has("payment.overdraw"),
    today: localDate(new Date(), (await getOrganization(tx)).timezone),
    assets: await listAssets(tx, ctx),
    branches: await listBranches(tx),
  }));
  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <h2>الأصول الثابتة</h2>
      {d.assets.length === 0 ? <p className="muted">مفيش أصول. مثال: كرسي أسنان، جهاز، عربية.</p> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>الأصل</th><th>الفرع</th><th>التكلفة</th><th>اتهلك</th><th>القيمة الدفترية</th><th>الإهلاك الشهري</th><th></th></tr></thead>
          <tbody>
            {d.assets.map((a) => (
              <tr key={a.id}>
                <td>{a.name}{a.status === "disposed" ? <span className="badge">اتشال</span> : null}</td><td>{a.branchName}</td><td>{money(a.cost)}</td>
                <td>{money(a.depreciated)}</td><td>{money(a.bookValue)}</td><td>{money(a.monthly)}</td>
                <td>{a.status === "active" && <form action={disposeAssetAction}><input type="hidden" name="assetId" value={a.id} /><button className="secondary">شيله من الدفاتر</button></form>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <form action={depreciateAction} className="inline-form">
        <label>إهلاك شهر<input name="period" type="month" defaultValue={d.today.slice(0, 7)} required /></label>
        <button type="submit" className="secondary">قيّد الإهلاك</button>
      </form>
      <p className="muted small">الإهلاك قسط ثابت كل شهر. لو شغّلته مرتين لنفس الشهر مش هيتكرر، ومش هيتقيّد في فترة مقفولة.</p>

      <form action={addAssetAction} className="card inline-form">
        <input type="hidden" name="formKey" value={randomUUID()} />
        <label>الأصل<input name="name" required /></label>
        <label>الفرع<select name="branchId">{d.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label>التكلفة بالجنيه<input name="cost" type="text" data-number="" inputMode="decimal" min={1} step="0.01" required /></label>
        <label>قيمة الخردة<input name="salvage" type="text" data-number="" inputMode="decimal" min={0} step="0.01" defaultValue={0} /></label>
        <label>العمر بالشهور<input name="lifeMonths" type="text" data-number="" inputMode="decimal" min={1} defaultValue={60} required /></label>
        <label>بداية الاستخدام<input name="startDate" type="date" defaultValue={d.today} required /></label>
        <label>اتدفع من<select name="paidFrom" defaultValue="bank"><option value="bank">البنك</option><option value="cash">الخزينة</option></select></label>
        <OverdrawField show={d.canOverdraw} />
        <button type="submit">ضيف الأصل</button>
      </form>
    </>
  );
}
