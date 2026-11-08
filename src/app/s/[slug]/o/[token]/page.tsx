import { notFound } from "next/navigation";
import { withVisitor } from "@/server/kernel/db";
import { openPublicStore, orderByToken } from "@/modules/store/service";
import { money } from "@/app/app/lib";
import { StoreFooter, StoreHeader } from "../../store-header";

export const metadata = { title: "طلبك", robots: { index: false } };

const STEPS = [
  ["placed", "الطلب وصل"],
  ["confirmed", "اتأكد"],
  ["shipped", "خرج للتوصيل"],
  ["delivered", "اتسلّم"],
] as const;

export default async function OrderPage({ params }: { params: Promise<{ slug: string; token: string }> }) {
  const { slug, token } = await params;
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) notFound();
  const d = await withVisitor(async (tx, enter) => {
    const store = await openPublicStore(tx, enter, slug);
    if (!store) return null;
    const order = await orderByToken(tx, token);
    return order ? { store, order } : null;
  });
  if (!d) notFound();
  const { store, order } = d;
  const at = STEPS.findIndex(([s]) => s === order.status);
  return (
    <main className="store">
      <StoreHeader slug={slug} name={store.name} />
      <h1>طلب رقم {order.number}</h1>
      {order.status === "cancelled" ? <p className="flash error">الطلب اتلغى{order.cancelReason ? `: ${order.cancelReason}` : "."}</p> : (
        <ol className="steps">
          {STEPS.map(([s, label], i) => <li key={s} className={i <= at ? "done" : ""}>{label}</li>)}
        </ol>
      )}
      {order.status === "placed" && <p>شكرًا يا {order.customerName}. المتجر هيكلمك على {order.phone} يأكد الطلب. احفظ اللينك ده عشان تتابع طلبك.</p>}
      {order.paymentMethod === "transfer" && order.status !== "cancelled" && order.status !== "delivered" && store.transferInstructions && (
        <div className="card"><strong>طريقة التحويل:</strong> {store.transferInstructions}<br /><span className="small">اكتب رقم الطلب {order.number} في التحويل.</span></div>
      )}
      <table className="table">
        <tbody>
          {order.lines.map((l, i) => <tr key={i}><td>{l.name} × {l.qty}</td><td>{money(l.subtotal + l.tax)}</td></tr>)}
          <tr><td>التوصيل</td><td>{order.deliveryFee ? money(order.deliveryFee) : "مجاني"}</td></tr>
          <tr><td><strong>الإجمالي</strong></td><td><strong>{money(order.total)}</strong></td></tr>
        </tbody>
      </table>
      <p className="muted small">{order.paymentMethod === "cod" ? "الدفع كاش عند الاستلام." : "الدفع بالتحويل."} التوصيل على: {order.address}{order.city ? `، ${order.city}` : ""}</p>
      <StoreFooter />
    </main>
  );
}
