// The items of the shop. Adding one asks for the basics first (name, what you buy it for, what you
// sell it for, how many you have now); the rest (unit, code, reorder level, decimals, tax for a
// VAT-registered company) opens when needed (founder direction of 2026-11-14, UX-ITEM-01).
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { listItems, listWarehouses } from "@/modules/inventory/service";
import { getOrganization } from "@/modules/orgs/service";
import { vatStatus } from "@/modules/tax/status";
import { Flash } from "../../flash";
import { count, money, requireSession } from "../../lib";
import { Icon } from "../../shell/icons";
import { addItemAction } from "../actions";
import { ErpNav } from "../erp-nav";

export default async function ItemsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const manage = ctx.access.grants.has("inventory.manage");
    return {
      items: await listItems(tx, ctx),
      manage,
      warehouses: manage ? await listWarehouses(tx, ctx) : [],
      registered: (await vatStatus(tx)) === "registered",
      defaultTax: (await getOrganization(tx)).defaultTaxBp / 100,
    };
  });
  const { items } = d;
  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <div className="section-head">
        <h2>الأصناف</h2>
      </div>
      {d.manage && (
        <form action={addItemAction} className="card item-form">
          <h3>صنف جديد</h3>
          <div className="field-grid">
            <label className="wide">اسم الصنف<input name="name" required maxLength={200} placeholder="مثال: لمبة LED 12 وات" /></label>
            <label>سعر الشراء (بالجنيه)<input name="refCost" type="text" data-number="" inputMode="decimal" min={0} step="0.01" placeholder="0" /></label>
            <label>سعر البيع (بالجنيه)<input name="salePrice" type="text" data-number="" inputMode="decimal" min={0} step="0.01" placeholder="0" required /></label>
            <label>عندك منه كام دلوقتي؟ (اختياري)<input name="openingQty" type="text" data-number="" inputMode="decimal" min={0} step="any" placeholder="0" /></label>
            {d.warehouses.length > 1 && (
              <label>في أنهي مخزن؟<select name="warehouseId" defaultValue="">
                <option value="">اختار المخزن (لو كتبت كمية)</option>
                {d.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} · {w.branchName}</option>)}
              </select></label>
            )}
          </div>
          <p className="muted small">
            سعر الشراء هنا مرجع ليك علشان تشوف الفرق بينه وبين سعر البيع. لو كتبت كمية موجودة عندك، بتتسجّل «رصيد أول المدة» بسعر الشراء ده: بتدخل المخزون بتكلفتها ومش بتتحسب مكسب.
            {d.warehouses.length === 0 && " (مفيش مخزن لسه، فسيب الكمية فاضية.)"}
          </p>
          <details className="more-fields">
            <summary>تفاصيل أكتر (الوحدة، الكود، حد الطلب{d.registered ? "، الضريبة" : ""})</summary>
            <div className="field-grid">
              <label>بتبيعه بإيه؟ (الوحدة)<input name="unit" defaultValue="قطعة" maxLength={30} list="unit-ideas" /></label>
              <datalist id="unit-ideas"><option value="قطعة" /><option value="علبة" /><option value="متر" /><option value="كيلو" /><option value="لفة" /><option value="كرتونة" /></datalist>
              <label>الكود أو الباركود<input name="sku" dir="ltr" maxLength={60} /></label>
              <label>نبّهني لما يوصل لـ (حد الطلب)<input name="reorderLevel" type="text" data-number="" inputMode="decimal" min={0} step="any" placeholder="0" /></label>
              <label>النوع
                <select name="kind" defaultValue="stock"><option value="stock">بضاعة لها مخزون</option><option value="service">خدمة (من غير مخزون)</option></select>
              </label>
              {d.registered && <label>ضريبة القيمة المضافة على الصنف %<input name="taxPercent" type="text" data-number="" inputMode="decimal" min={0} max={100} step="0.01" defaultValue={d.defaultTax} /></label>}
              {/* a question whose answers are sentences takes a whole row, after the fields that pair up */}
              <label className="wide">بيتباع بكسور؟
                <select name="qtyDecimals" defaultValue="0">
                  <option value="0">لا، بالوحدة الكاملة (قطعة، علبة)</option>
                  <option value="1">أيوه، رقم عشري واحد (2.5 متر)</option>
                  <option value="2">أيوه، رقمين عشريين (2.25)</option>
                  <option value="3">أيوه، 3 أرقام عشرية (1.125 كيلو)</option>
                </select>
              </label>
            </div>
            <p className="muted small">الوحدة هي اللي بتعدّ بيها الصنف وانت بتبيعه: قطعة، علبة، متر. لو مش متأكد سيبها «قطعة».</p>
          </details>
          <button type="submit">ضيف الصنف</button>
        </form>
      )}
      {items.length === 0 ? <p className="empty">مفيش أصناف لسه. ضيف أول صنف من فوق.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>الصنف</th><th>الكود</th><th>سعر الشراء</th><th>سعر البيع</th><th>فرق السعر المتوقع</th><th>الموجود</th><th>قيمة المخزون بالتكلفة</th></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className={i.kind === "stock" && i.reorderLevel > 0 && i.onHand <= i.reorderLevel ? "late" : ""}>
                  <td>{i.name}{i.kind === "service" ? <span className="badge">خدمة</span> : null}</td>
                  <td><bdi dir="ltr">{i.sku ?? "-"}</bdi></td>
                  <td>{i.refCost === null ? <span className="muted">-</span> : money(i.refCost)}</td>
                  <td>{money(i.salePrice)} <Link href={`/app/erp/items/${i.id}`} className="small">تعديل</Link></td>
                  <td>{i.refCost === null ? <span className="muted">-</span> : <bdi>{money(i.salePrice - i.refCost)}</bdi>}</td>
                  <td>{i.kind === "stock" ? `${count(i.onHand)} ${i.unit}` : "-"}</td>
                  <td>{i.kind === "stock" ? money(i.value) : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {items.some((i) => i.refCost !== null) && <p className="muted small">«فرق السعر المتوقع» = سعر البيع ناقص سعر الشراء المرجعي للقطعة. ده مش صافي ربح: الربح الفعلي بيتحسب من تكلفة المخزون الحقيقية (المشتريات والاستلامات) وبعد المصاريف.</p>}
    </>
  );
}
