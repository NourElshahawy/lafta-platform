import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { CATEGORIES, GOVERNORATES, getListing, marketSummary } from "@/modules/marketplace/service";
import { Flash } from "../flash";
import { count, requireSession } from "../lib";
import { saveListingAction } from "./actions";

export default async function MarketplacePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({ listing: await getListing(tx, ctx), summary: await marketSummary(tx, ctx) }));
  const l = d.listing;
  return (
    <>
      <nav className="subnav" aria-label="دليل لفتة">
        <a href="/market" target="_blank" rel="noreferrer">افتح دليل لفتة ↗</a>
        {l?.isListed ? <a href={`/market/${l.slug}`} target="_blank" rel="noreferrer">صفحة نشاطك في الدليل ↗</a> : null}
        <Link href="/app/crm">الرسايل اللي جاتلك (في CRM)</Link>
      </nav>
      <Flash {...flash} />
      <h2>دليل لفتة (Marketplace)</h2>
      <p className="muted">اعرض نشاطك في دليل لفتة عشان الناس تلاقيك بالمجال والمدينة. أي حد يبعتلك سؤال من الدليل بيوصلك كعميل محتمل في CRM.</p>
      <div className="stats">
        <div className="card stat main"><div className="label">الحالة</div><div className="value">{l?.isListed ? "ظاهر في الدليل" : "مش ظاهر"}</div></div>
        <div className="card stat"><div className="label">رسايل آخر 30 يوم</div><div className="value">{count(d.summary.leads30d)}</div></div>
        <div className="card stat"><div className="label">لسه ماحدش رد عليها</div><div className="value">{count(d.summary.openLeads)}</div></div>
      </div>

      <h2>بيانات نشاطك في الدليل</h2>
      <form action={saveListingAction} className="card" style={{ maxWidth: 620 }}>
        <label>اسم النشاط<input name="name" required minLength={2} maxLength={120} defaultValue={l?.name ?? org.name} /></label>
        <label>عنوان الصفحة في الدليل (حروف إنجليزي صغيرة وأرقام وشرطة)
          <input name="slug" required pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]" defaultValue={l?.slug ?? ""} placeholder="مثال: elnour-dental" dir="ltr" />
        </label>
        <label>المجال
          <select name="category" defaultValue={l?.category ?? "clinic"}>
            {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>المحافظة أو المدينة
          <input name="city" required list="governorates" defaultValue={l?.city ?? ""} placeholder="مثال: القاهرة" />
          <datalist id="governorates">{GOVERNORATES.map((g) => <option key={g} value={g} />)}</datalist>
        </label>
        <label>المنطقة<input name="area" maxLength={80} defaultValue={l?.area ?? ""} placeholder="مثال: مدينة نصر" /></label>
        <label>جملة قصيرة عن نشاطك<input name="tagline" maxLength={140} defaultValue={l?.tagline ?? ""} placeholder="مثال: كشف وتنظيف وتبييض أسنان" /></label>
        <label>وصف أطول (اختياري)<textarea name="description" rows={4} maxLength={1500} defaultValue={l?.description ?? ""} /></label>
        <label>رقم التليفون<input name="phone" inputMode="tel" defaultValue={l?.phone ?? ""} dir="ltr" /></label>
        <label>رقم الواتساب<input name="whatsapp" inputMode="tel" defaultValue={l?.whatsapp ?? ""} placeholder="+2010..." dir="ltr" /></label>
        <label className="row"><input type="checkbox" name="isListed" defaultChecked={l?.isListed ?? false} /> اعرض نشاطي في الدليل</label>
        <button type="submit">احفظ</button>
      </form>
      <p className="muted small">لو موقعك أو متجرك منشورين، صفحتك في الدليل هتوديلهم تلقائي.</p>
    </>
  );
}
