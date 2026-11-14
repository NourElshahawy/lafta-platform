import { withOrg } from "@/server/kernel/db";
import { listWarehouses } from "@/modules/inventory/service";
import { getStore } from "@/modules/store/service";
import { Flash } from "../../flash";
import { requireSession } from "../../lib";
import { saveStoreAction } from "../actions";
import { StoreNav } from "../store-nav";

const pounds = (p: number | null | undefined) => (p ? String(p / 100) : "");

export default async function StoreSettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({ store: await getStore(tx, ctx), warehouses: await listWarehouses(tx, ctx) }));
  const s = d.store;
  return (
    <>
      <StoreNav slug={s?.slug} published={s?.isPublished} />
      <Flash {...flash} />
      <h2>{s ? "إعدادات المتجر" : "اعمل متجرك"}</h2>
      <form action={saveStoreAction} className="card" style={{ maxWidth: 560 }}>
        <label>اسم المتجر<input name="name" required defaultValue={s?.name ?? org.name} /></label>
        <label>عنوان المتجر (حروف إنجليزي صغيرة وأرقام وشرطة)
          <input name="slug" required pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]" defaultValue={s?.slug ?? ""} placeholder="مثال: sinai-honey" dir="ltr" />
        </label>
        <p className="muted small" dir="ltr" style={{ margin: 0 }}>/s/{s?.slug ?? "your-store"}</p>
        <label>جملة تعريفية<input name="tagline" defaultValue={s?.tagline ?? ""} placeholder="مثال: عسل طبيعي من سيناء لحد باب البيت" /></label>
        <label>المخزن اللي بيتشحن منه
          <select name="warehouseId" defaultValue={s?.warehouseId}>{d.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        </label>
        <label>رسوم التوصيل بالجنيه<input name="deliveryFee" type="text" data-number="" inputMode="decimal" min={0} step="0.01" defaultValue={pounds(s?.deliveryFee) || "0"} /></label>
        <label>توصيل مجاني لو الطلب أكتر من (اختياري)<input name="freeDeliveryOver" type="text" data-number="" inputMode="decimal" min={1} step="0.01" defaultValue={pounds(s?.freeDeliveryOver)} /></label>
        <label className="row"><input type="checkbox" name="codEnabled" defaultChecked={s?.codEnabled ?? true} /> كاش عند الاستلام</label>
        <label className="row"><input type="checkbox" name="transferEnabled" defaultChecked={s?.transferEnabled ?? false} /> تحويل (InstaPay أو بنك)</label>
        <label>تعليمات التحويل<input name="transferInstructions" defaultValue={s?.transferInstructions ?? ""} placeholder="مثال: InstaPay على 01xxxxxxxxx باسم ..." /></label>
        <label className="row"><input type="checkbox" name="isPublished" defaultChecked={s?.isPublished ?? false} /> المتجر منشور ويقدر أي حد يطلب منه</label>
        <button type="submit">احفظ</button>
      </form>
      <p className="muted small">الدفع بالكارت أونلاين محتاج ربط مع شركة دفع زي Paymob، وده هيتعمل مع التكاملات.</p>
    </>
  );
}
