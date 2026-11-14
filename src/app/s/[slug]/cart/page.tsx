import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { withVisitor } from "@/server/kernel/db";
import { openPublicStore, priceCart } from "@/modules/store/service";
import { money } from "@/app/app/lib";
import { checkoutAction, updateCartAction } from "../actions";
import { readCart } from "../cart-cookie";
import { StoreFooter, StoreHeader } from "../store-header";

export const metadata = { title: "السلة" };

export default async function CartPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string }> }) {
  const { slug } = await params;
  const { error } = await searchParams;
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) notFound();
  const cart = await readCart(slug);
  const d = await withVisitor(async (tx, enter) => {
    const store = await openPublicStore(tx, enter, slug);
    if (!store) return null;
    return { store, priced: await priceCart(tx, cart) };
  });
  if (!d) notFound();
  const { store, priced } = d;
  return (
    <main className="store">
      <StoreHeader slug={slug} name={store.name} />
      <h1>السلة</h1>
      {error && <p className="flash error" role="alert">{error}</p>}
      {priced.lines.length === 0 ? <p className="muted">السلة فاضية. <a href={`/s/${slug}`}>ارجع للمنتجات</a></p> : (
        <>
          <table className="table">
            <thead><tr><th>المنتج</th><th>الكمية</th><th>السعر</th></tr></thead>
            <tbody>
              {priced.lines.map((l) => (
                <tr key={l.itemId}>
                  <td>{l.name}{l.available !== null && l.qty > l.available && <div className="error">المتاح {l.available} بس</div>}</td>
                  <td>
                    <form action={updateCartAction} className="qty-form">
                      <input type="hidden" name="slug" value={slug} />
                      <input type="hidden" name="itemId" value={l.itemId} />
                      <input name="qty" type="text" data-number="" inputMode="decimal" min={0} max={99} defaultValue={l.qty} aria-label={`كمية ${l.name}`} />
                      <button className="secondary">عدّل</button>
                    </form>
                  </td>
                  <td>{money(l.subtotal + l.tax)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="totals">
            <dt>المنتجات</dt><dd>{money(priced.subtotal)}</dd>
            <dt>الضريبة</dt><dd>{money(priced.tax)}</dd>
            <dt>التوصيل</dt><dd>{priced.deliveryFee ? money(priced.deliveryFee) : "مجاني"}</dd>
            <dt><strong>الإجمالي</strong></dt><dd><strong>{money(priced.total)}</strong></dd>
          </dl>
          <p className="muted small">عشان تشيل منتج خلّي الكمية صفر واضغط عدّل.</p>

          <h2>بيانات التوصيل</h2>
          <form action={checkoutAction} className="card">
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="formKey" value={randomUUID()} />
            <label>الاسم<input name="name" required minLength={2} autoComplete="name" /></label>
            <label>رقم الموبايل<input name="phone" required inputMode="tel" autoComplete="tel" placeholder="01xxxxxxxxx" /></label>
            <label>المدينة<input name="city" autoComplete="address-level2" /></label>
            <label>العنوان بالتفصيل<input name="address" required minLength={5} autoComplete="street-address" /></label>
            <label>ملاحظات (اختياري)<input name="notes" /></label>
            <fieldset className="pay">
              <legend>الدفع</legend>
              {store.codEnabled && <label className="row"><input type="radio" name="paymentMethod" value="cod" defaultChecked /> كاش عند الاستلام</label>}
              {store.transferEnabled && <label className="row"><input type="radio" name="paymentMethod" value="transfer" defaultChecked={!store.codEnabled} /> تحويل (InstaPay أو بنك)</label>}
            </fieldset>
            <button type="submit">أكّد الطلب بـ {money(priced.total)}</button>
          </form>
        </>
      )}
      <StoreFooter />
    </main>
  );
}
