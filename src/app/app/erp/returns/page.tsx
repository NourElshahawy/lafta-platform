import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { getReturnSettings, listReturns } from "@/modules/returns/service";
import { Flash } from "../../flash";
import { money, requireSession } from "../../lib";
import { ErpNav } from "../erp-nav";
import { returnSettingsAction } from "./actions";
import { RETURN_KIND_AR, RETURN_STATUS_AR } from "./labels";

export default async function ReturnsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    returns: await listReturns(tx, ctx),
    settings: await getReturnSettings(tx),
    canSettings: can(ctx.access, "org.manage"),
  }));
  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <h2>المرتجعات</h2>
      {!d.settings.postingEnabled && (
        <div className="card small state-note" role="note">
          <p><span className="state disabled">الترحيل غير متاح</span> ترحيل المرتجعات للمخزون والحسابات <strong>متوقف</strong> لحد ما سياسة المرتجعات تتعتمد (مدة المرتجع، طريقة رد الفلوس، تكلفة البضاعة الراجعة، ومعاملة الضريبة).</p>
          <p>تقدر تعمل المرتجع (<span className="state draft">مسودة</span>) وتبعته للمراجعة (<span className="state pending">مستني مراجعة</span>) وتعتمده (<span className="state approved">معتمد</span>)، لكن مفيش حاجة بتوصل المخزون أو الدفاتر (<span className="state posted">مترحّل</span>) ولا فلوس بتترد.</p>
          {!d.settings.policyApproved && <p className="muted">حتى المالك مايقدرش يفعّل الترحيل من هنا: لازم اعتماد السياسة من المؤسس والمحاسب يتسجّل على مستوى منصة لفتة الأول. <strong>BLOCKED — OPEN QUESTION</strong></p>}
        </div>
      )}
      <p className="muted small">المرتجع بيبدأ من المستند الأصلي: إيصال الكاشير، أو فاتورة أمر البيع، أو أمر الشراء (للمورد).</p>
      {d.returns.length === 0 ? <p className="muted">مفيش مرتجعات لسه.</p> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>الرقم</th><th>النوع</th><th>عن</th><th>العميل / المورد</th><th>الحالة</th><th>المبلغ</th><th>اترد</th></tr></thead>
          <tbody>
            {d.returns.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/app/erp/returns/${r.id}`}><bdi dir="ltr">{r.number}</bdi></Link></td>
                <td>{RETURN_KIND_AR[r.kind]}</td><td><bdi dir="ltr">{r.sourceNumber}</bdi></td><td>{r.partyName ?? "-"}</td>
                <td><span className="badge">{RETURN_STATUS_AR[r.status]}</span></td><td>{money(r.total)}</td><td>{money(r.refunded)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {d.canSettings && (
        <form action={returnSettingsAction} className="card stack">
          <h3>سياسة المرتجعات</h3>
          <p className="muted small">فعّل الترحيل بس بعد ما المحاسب يعتمد السياسة. الطريقة المقترحة: المرتجع بيرجع بنفس سعر البيع والخصم والضريبة وتكلفة البضاعة وقت البيع، بقيود عكسية جديدة.</p>
          <label className="row"><input type="checkbox" name="postingEnabled" defaultChecked={d.settings.postingEnabled} disabled={!d.settings.policyApproved} /> ترحيل المرتجعات للمخزون والحسابات{!d.settings.policyApproved && " (مقفول لحد ما اعتماد السياسة يتسجّل)"}</label>
          <label>مدة المرتجع بالأيام (فاضي = مفيش حد)<input name="windowDays" type="text" data-number="" inputMode="decimal" min={1} defaultValue={d.settings.windowDays ?? ""} /></label>
          <label className="row"><input type="checkbox" name="refundNeedsSecondPerson" defaultChecked={d.settings.refundNeedsSecondPerson} /> اللي اعتمد المرتجع مايصرفش فلوسه بنفسه</label>
          <button type="submit">احفظ السياسة</button>
        </form>
      )}
    </>
  );
}
