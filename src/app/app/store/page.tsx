import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { getStore, listOrders, storeSummary } from "@/modules/store/service";
import { Flash } from "../flash";
import { count, money, requireSession } from "../lib";
import { orderAction } from "./actions";
import { StoreNav } from "./store-nav";

const STATUS: Record<string, string> = { placed: "جديد", confirmed: "اتأكد", shipped: "خرج للتوصيل", delivered: "اتسلّم", cancelled: "اتلغى" };

export default async function StoreOrdersPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    store: await getStore(tx, ctx), orders: await listOrders(tx, ctx), summary: await storeSummary(tx, ctx),
  }));
  return (
    <>
      <StoreNav slug={d.store?.slug} published={d.store?.isPublished} />
      <Flash {...flash} />
      <h2>المتجر الإلكتروني</h2>
      {!d.store ? (
        <div className="card next-step"><p>لسه ماعملتش متجر. <Link href="/app/store/settings">اعمل المتجر</Link> واختار المخزن اللي هيتشحن منه، وبعدين اختار المنتجات اللي تتعرض.</p></div>
      ) : (
        <>
          {!d.store.isPublished && <p className="flash error">المتجر مش منشور، الزوار مش شايفينه. <Link href="/app/store/settings">انشره من الإعدادات</Link></p>}
          <div className="stats">
            <div className="card stat main"><div className="value">{count(d.summary.waiting)}</div><div className="label">طلبات جديدة مستنية تأكيد</div></div>
            <div className="card stat"><div className="value">{count(d.summary.toShip)}</div><div className="label">مستنية تخرج للتوصيل</div></div>
            <div className="card stat"><div className="value">{money(d.summary.monthSales)}</div><div className="label">مبيعات الشهر المتسلّمة</div></div>
          </div>
        </>
      )}
      <h3>الطلبات</h3>
      {d.orders.length === 0 ? <p className="muted">مفيش طلبات لسه.</p> : d.orders.map((o) => (
        <div key={o.id} className="card" style={{ marginBottom: 12 }}>
          <strong>{o.number}</strong> <span className={`badge ${o.status === "delivered" ? "completed" : ""}`}>{STATUS[o.status]}</span>
          {o.paid && <span className="badge completed">اتدفع</span>}
          <span className="muted small"> · {new Date(o.createdAt).toLocaleString("ar-EG")}</span>
          <p className="small">{o.customerName} · <a href={`tel:${o.phone}`}>{o.phone}</a> · {o.address}{o.city ? `، ${o.city}` : ""}{o.notes && <> · ملاحظة: {o.notes}</>}</p>
          <p className="small">{o.lines.map((l) => `${l.name} × ${l.qty}`).join("، ")} · التوصيل {money(o.deliveryFee)} · <strong>{money(o.total)}</strong> · {o.paymentMethod === "cod" ? "كاش عند الاستلام" : "تحويل"}
            {o.salesOrderNumber && <span className="muted"> · أمر بيع {o.salesOrderNumber}</span>}{o.invoiceNumber && <span className="muted"> · فاتورة {o.invoiceNumber}</span>}
            {o.cancelReason && <span className="muted"> · السبب: {o.cancelReason}</span>}</p>
          {(o.status === "placed" || o.status === "confirmed" || o.status === "shipped") && (
            <form action={orderAction} className="inline-form">
              <input type="hidden" name="orderId" value={o.id} />
              {o.status === "placed" && <button name="step" value="confirm">أكّد الطلب</button>}
              {o.status === "confirmed" && <button name="step" value="ship">خرج للتوصيل</button>}
              {o.status === "shipped" && <button name="step" value="deliver">{o.paymentMethod === "cod" ? "اتسلّم واتحصّل الكاش" : "اتسلّم (والتحويل وصل)"}</button>}
              {o.status !== "shipped" && <><label>سبب الإلغاء<input name="reason" /></label><button name="step" value="cancel" className="secondary">الغي</button></>}
            </form>
          )}
        </div>
      ))}
      <p className="muted small">الطلب بيحجز الكمية من المخزن أول ما الزبون يطلب. لما تأكده بيتعمل أمر بيع، ولما يخرج للتوصيل بيتخصم من المخزن بالتكلفة، ولما يتسلّم بتتعمل الفاتورة ويتسجل التحصيل في الحسابات.</p>
    </>
  );
}
