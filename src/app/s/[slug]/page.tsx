import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { withVisitor } from "@/server/kernel/db";
import { openPublicStore, publicCatalog } from "@/modules/store/service";
import { money } from "@/app/app/lib";
import { addToCartAction } from "./actions";
import { readCart } from "./cart-cookie";
import { StoreFooter, StoreHeader } from "./store-header";

type P = { params: Promise<{ slug: string }> };

async function load(slug: string) {
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) return null;
  return withVisitor(async (tx, enter) => {
    const store = await openPublicStore(tx, enter, slug);
    if (!store) return null;
    return { store, products: await publicCatalog(tx) };
  });
}

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const d = await load((await params).slug);
  return d ? { title: d.store.name, description: d.store.tagline || `اطلب من ${d.store.name}` } : { title: "المتجر مش موجود" };
}

export default async function StorePage({ params, searchParams }: P & { searchParams: Promise<{ added?: string }> }) {
  const { slug } = await params;
  const { added } = await searchParams;
  const d = await load(slug);
  if (!d) notFound();
  const cart = await readCart(slug);
  return (
    <main className="store">
      <StoreHeader slug={slug} name={d.store.name} tagline={d.store.tagline} cartCount={cart.reduce((a, l) => a + l.qty, 0)} />
      {added && <p className="flash ok" role="status">اتضاف للسلة. <a href={`/s/${slug}/cart`}>كمّل الطلب</a></p>}
      {d.store.deliveryFee > 0 && (
        <p className="muted small">
          التوصيل {money(d.store.deliveryFee)}{d.store.freeDeliveryOver ? `، ومجاني للطلبات من ${money(d.store.freeDeliveryOver)}` : ""}.
          {d.store.codEnabled ? " الدفع عند الاستلام متاح." : ""}
        </p>
      )}
      {d.products.length === 0 ? <p className="muted">مفيش منتجات معروضة دلوقتي.</p> : (
        <ul className="products">
          {d.products.map((p) => {
            const out = p.available !== null && p.available <= 0;
            return (
              <li key={p.itemId} className="card product">
                {p.imageUrl ? <img src={p.imageUrl} alt={p.name} loading="lazy" /> : <div className="product-ph" aria-hidden>{p.name.slice(0, 1)}</div>}
                <h2>{p.name}</h2>
                {p.description && <p className="small">{p.description}</p>}
                <p className="price">{money(p.priceWithTax)} <span className="muted small">/ {p.unit} شامل الضريبة</span></p>
                {out ? <p className="muted">خلص من المخزن</p> : (
                  <form action={addToCartAction} className="add">
                    <input type="hidden" name="slug" value={slug} />
                    <input type="hidden" name="itemId" value={p.itemId} />
                    <label className="sr-only" htmlFor={`q-${p.itemId}`}>الكمية</label>
                    <input id={`q-${p.itemId}`} name="qty" type="text" data-number="" inputMode="decimal" min={1} max={Math.min(99, p.available ?? 99)} defaultValue={1} />
                    <button type="submit">ضيف للسلة</button>
                  </form>
                )}
                {p.available !== null && p.available > 0 && p.available <= 5 && <p className="muted small">فاضل {p.available} بس</p>}
              </li>
            );
          })}
        </ul>
      )}
      <StoreFooter />
    </main>
  );
}
