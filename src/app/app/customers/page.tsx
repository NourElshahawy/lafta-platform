// The company's customers, shared by Booking and the ERP (founder direction of 2026-11-13: CRM is
// deferred, so the list cannot live only there). The same records and rules as everywhere else:
// whoever works with customers may read them (CUSTOMER_READERS) and whoever sells or books may add one
// (CUSTOMER_WRITERS). Adding a customer makes no CRM lead. A customer's history and balance are not
// here yet: receivables are in the ERP's reports, and the timeline stays with CRM (deferred).
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { CUSTOMER_READERS, CUSTOMER_WRITERS, listCustomers } from "@/modules/catalog/service";
import { addCustomer, customerDiscountAction } from "../actions";
import { Flash } from "../flash";
import { requireSession } from "../lib";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; q?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const q = (flash.q ?? "").trim();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const has = (p: (typeof CUSTOMER_READERS)[number]) => ctx.access.grants.has(p);
    const read = CUSTOMER_READERS.some(has);
    return {
      read,
      write: CUSTOMER_WRITERS.some((p) => ctx.access.grants.has(p)),
      receivables: ctx.access.grants.get("reports.view") === "*",
      // A standing discount is a price decision: whoever manages prices for the whole company.
      canDiscount: ctx.access.grants.get("price.manage") === "*",
      booking: ctx.access.grants.has("booking.view"),
      customers: read ? await listCustomers(tx, ctx) : [],
    };
  });
  if (!d.read) {
    return (
      <section>
        <h1>العملاء</h1>
        <p className="muted">شغلك مالوش علاقة بالعملاء، فمالكش صلاحية تشوفهم. لو محتاجها اطلبها من مدير الشركة.</p>
      </section>
    );
  }
  const needle = q.toLowerCase();
  const shown = needle ? d.customers.filter((c) => c.name.toLowerCase().includes(needle) || (c.phone ?? "").includes(needle)) : d.customers;
  return (
    <section>
      <Flash ok={flash.ok} error={flash.error} />
      <h1>العملاء</h1>
      <p className="muted">{d.booking ? "عملاء الشركة في الحجوزات والكاشير والمبيعات" : "عملاء الشركة في الكاشير والمبيعات"}، سجل واحد لكل عميل.{d.receivables && <> اللي عليهم فلوس في <Link href="/app/erp/reports#receivables">أعمار الديون</Link>.</>}</p>

      {d.canDiscount && <p className="muted small">الخصم الثابت نسبة بتتخصم لوحدها من كل صنف في مبيعات العميل ده على الكاشير، قبل الضريبة. الكاشير مابيغيّرهاش. سيبها فاضية أو 0 لو مفيش خصم.</p>}
      <form method="get" className="inline-form" role="search">
        <label>دوّر بالاسم أو الموبايل<input name="q" type="search" defaultValue={q} maxLength={80} /></label>
        <button type="submit" className="secondary">دوّر</button>
        {q && <Link href="/app/customers">كل العملاء</Link>}
      </form>

      {d.customers.length === 0 ? (
        <p className="empty">مفيش عملاء لسه.{d.write ? " ضيف أول عميل من الفورم تحت، أو من الكاشير وقت البيع." : ""}</p>
      ) : shown.length === 0 ? (
        <p className="empty">مفيش عميل بالاسم أو الموبايل ده.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>الاسم</th><th>الموبايل</th><th>خصم ثابت للعميل</th></tr></thead>
            <tbody>{shown.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td><td><bdi dir="ltr">{c.phone ?? "-"}</bdi></td>
                <td>
                  {d.canDiscount ? (
                    <form action={customerDiscountAction} className="row">
                      <input type="hidden" name="customerId" value={c.id} />
                      <input name="percent" type="text" data-number="" inputMode="decimal" min={0} max={100} step="0.01" defaultValue={c.discountBp ? c.discountBp / 100 : ""} placeholder="0" aria-label={`نسبة خصم ${c.name}`} style={{ maxWidth: 90 }} />
                      <span>٪</span><button className="secondary">احفظ</button>
                    </form>
                  ) : c.discountBp ? `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(c.discountBp / 100)}٪` : "—"}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {d.customers.length >= 200 && <p className="muted small">بيظهر آخر 200 عميل اتضافوا. استخدم البحث فوق أو البحث العام.</p>}

      {d.write && (
        <form action={addCustomer} className="card inline-form">
          <input type="hidden" name="back" value="customers" />
          <label>اسم العميل<input name="name" required maxLength={120} /></label>
          <label>الموبايل (اختياري)<input name="phone" type="tel" dir="ltr" maxLength={30} /></label>
          <button type="submit">ضيف العميل</button>
          <p className="muted small full">مفيش منع تلقائي للتكرار لسه: دوّر بالموبايل الأول (سؤال مفتوح Q-CUST-02).</p>
        </form>
      )}
    </section>
  );
}
