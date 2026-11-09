import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { listItems } from "@/modules/inventory/service";
import { Flash } from "../../flash";
import { count, money, requireSession } from "../../lib";
import { addItemAction } from "../actions";
import { ErpNav } from "../erp-nav";

export default async function ItemsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const items = await withOrg(user.id, org.id, (tx, ctx) => listItems(tx, ctx));
  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <h2>الأصناف</h2>
      {items.length === 0 ? <p className="muted">مفيش أصناف لسه. مثال: لمبة LED، بالقطعة، سعر البيع 300 جنيه، حد الطلب 10.</p> : (
        <table className="table">
          <thead><tr><th>الصنف</th><th>الكود</th><th>سعر البيع</th><th>الموجود</th><th>القيمة بالتكلفة</th></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id} className={i.kind === "stock" && i.reorderLevel > 0 && i.onHand <= i.reorderLevel ? "late" : ""}>
                <td>{i.name}{i.kind === "service" ? <span className="badge">خدمة</span> : null}</td>
                <td><bdi dir="ltr">{i.sku ?? "-"}</bdi></td>
                <td>{money(i.salePrice)} <Link href={`/app/erp/items/${i.id}`} className="small">السعر والكسور</Link></td>
                <td>{i.kind === "stock" ? `${count(i.onHand)} ${i.unit}` : "-"}</td>
                <td>{i.kind === "stock" ? money(i.value) : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form action={addItemAction} className="card inline-form">
        <label>اسم الصنف<input name="name" required /></label>
        <label>الكود (اختياري)<input name="sku" dir="ltr" /></label>
        <label>الوحدة<input name="unit" defaultValue="قطعة" /></label>
        <label>النوع
          <select name="kind" defaultValue="stock"><option value="stock">بضاعة لها مخزون</option><option value="service">خدمة</option></select>
        </label>
        <label>سعر البيع بالجنيه<input name="salePrice" type="number" min={0} step="0.01" defaultValue={0} /></label>
        <label>الضريبة %<input name="taxPercent" type="number" min={0} max={100} step="0.01" defaultValue={14} /></label>
        <label>حد الطلب<input name="reorderLevel" type="number" min={0} step="any" defaultValue={0} /></label>
        <label>الكمية بكسور؟
          <select name="qtyDecimals" defaultValue="0">
            <option value="0">لا، بالوحدة الكاملة (قطعة، علبة)</option>
            <option value="1">أيوه، رقم عشري واحد (2.5 متر)</option>
            <option value="2">أيوه، رقمين عشريين (2.25)</option>
            <option value="3">أيوه، 3 أرقام عشرية (1.125 كيلو)</option>
          </select>
        </label>
        <button type="submit">ضيف الصنف</button>
      </form>
    </>
  );
}
