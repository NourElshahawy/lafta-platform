import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { getStore, listStoreProducts } from "@/modules/store/service";
import { Flash } from "../../flash";
import { money, requireSession } from "../../lib";
import { saveProductAction } from "../actions";
import { StoreNav } from "../store-nav";

export default async function StoreProductsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({ store: await getStore(tx, ctx), products: await listStoreProducts(tx, ctx) }));
  return (
    <>
      <StoreNav slug={d.store?.slug} published={d.store?.isPublished} />
      <Flash {...flash} />
      <h2>منتجات المتجر</h2>
      {!d.store ? <p className="muted">اعمل المتجر الأول من <Link href="/app/store/settings">الإعدادات</Link>.</p> : d.products.length === 0 ? (
        <p className="muted">مفيش أصناف. ضيف أصناف بسعر بيع من <Link href="/app/erp/items">الأصناف</Link>.</p>
      ) : (
        <>
          <p className="muted small">السعر والضريبة من صفحة الأصناف. المتاح = اللي في مخزن «{d.store.warehouseName}» ناقص المحجوز لطلبات تانية.</p>
          {d.products.map((p) => (
            <form key={p.itemId} action={saveProductAction} className="card inline-form" style={{ marginBottom: 8 }}>
              <input type="hidden" name="itemId" value={p.itemId} />
              <div style={{ flex: "1 1 200px" }}>
                <strong>{p.name}</strong> {p.isPublished ? <span className="badge completed">معروض</span> : <span className="badge">مش معروض</span>}
                <div className="small muted">{money(p.priceWithTax)} شامل الضريبة · {p.available === null ? "خدمة" : `المتاح ${p.available}`}</div>
              </div>
              <label>الوصف<input name="description" defaultValue={p.description} /></label>
              <label>لينك الصورة (https)<input name="imageUrl" type="url" defaultValue={p.imageUrl ?? ""} /></label>
              <label style={{ flex: "0 1 90px" }}>الترتيب<input name="position" type="text" data-number="" inputMode="decimal" min={0} defaultValue={0} /></label>
              {p.isPublished
                ? <><button name="publish" value="1" className="secondary">احفظ</button><button name="publish" value="0" className="secondary">شيله من المتجر</button></>
                : <button name="publish" value="1">اعرضه في المتجر</button>}
            </form>
          ))}
        </>
      )}
    </>
  );
}
