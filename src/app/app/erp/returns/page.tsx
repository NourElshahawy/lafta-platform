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
        <p className="card small">
          ترحيل المرتجعات للمخزون والحسابات <strong>متوقف</strong> لحد ما سياسة المرتجعات تتعتمد (مدة المرتجع، طريقة رد الفلوس، تكلفة البضاعة الراجعة، ومعاملة الضريبة).
          تقدر تعمل المرتجع وتراجعه وتعتمده، لكن مفيش حاجة بتتقيّد ولا فلوس بتترد لحد ما الترحيل يتفعّل.
        </p>
      )}
      <p className="muted small">المرتجع بيبدأ من المستند الأصلي: إيصال الكاشير، أو فاتورة أمر البيع، أو أمر الشراء (للمورد).</p>
      {d.returns.length === 0 ? <p className="muted">مفيش مرتجعات لسه.</p> : (
        <table className="table">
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
        </table>
      )}
      {d.canSettings && (
        <form action={returnSettingsAction} className="card stack">
          <h3>سياسة المرتجعات</h3>
          <p className="muted small">فعّل الترحيل بس بعد ما المحاسب يعتمد السياسة. الطريقة المقترحة: المرتجع بيرجع بنفس سعر البيع والخصم والضريبة وتكلفة البضاعة وقت البيع، بقيود عكسية جديدة.</p>
          <label className="row"><input type="checkbox" name="postingEnabled" defaultChecked={d.settings.postingEnabled} /> ترحيل المرتجعات للمخزون والحسابات</label>
          <label>مدة المرتجع بالأيام (فاضي = مفيش حد)<input name="windowDays" type="number" min={1} defaultValue={d.settings.windowDays ?? ""} /></label>
          <label className="row"><input type="checkbox" name="refundNeedsSecondPerson" defaultChecked={d.settings.refundNeedsSecondPerson} /> اللي اعتمد المرتجع مايصرفش فلوسه بنفسه</label>
          <button type="submit">احفظ السياسة</button>
        </form>
      )}
    </>
  );
}
