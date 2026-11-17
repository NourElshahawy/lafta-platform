import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { itemBarcodes, itemPriceHistory, listItems } from "@/modules/inventory/service";
import { getOrganization } from "@/modules/orgs/service";
import { Flash } from "../../../flash";
import { errorMessage, money, requireSession } from "../../../lib";
import { changePriceAction, setDecimalsAction } from "../../actions";
import { ErpNav } from "../../erp-nav";

export default async function ItemPricePage({ params, searchParams }: { params: Promise<{ itemId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { itemId } = await params;
  const flash = await searchParams;
  const { user, org } = await requireSession();
  let d;
  try {
    d = await withOrg(user.id, org.id, async (tx, ctx) => ({
      item: (await listItems(tx, ctx)).find((i) => i.id === itemId) ?? null,
      history: await itemPriceHistory(tx, ctx, itemId),
      barcodes: await itemBarcodes(tx, ctx, itemId),
      canPrice: can(ctx.access, "price.manage"),
      canManage: ctx.access.grants.has("inventory.manage"),
      tz: (await getOrganization(tx)).timezone,
    }));
  } catch (e) {
    return <section className="card"><p>{errorMessage(e)}</p><Link href="/app/erp/items">ارجع للأصناف</Link></section>;
  }
  if (!d.item) return <section className="card"><p>الصنف ده مش موجود.</p><Link href="/app/erp/items">ارجع للأصناف</Link></section>;
  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <h2>{d.item.name}</h2>
      <p>سعر البيع الحالي: <strong>{money(d.item.salePrice)}</strong> لكل {d.item.unit}</p>
      {d.canPrice ? (
        <form action={changePriceAction} className="card inline-form">
          <input type="hidden" name="itemId" value={d.item.id} />
          <label>السعر الجديد بالجنيه<input name="newPrice" type="text" data-number="" inputMode="decimal" min={0} step="0.01" required /></label>
          <label>السبب<input name="reason" required minLength={3} placeholder="مثلًا: المورد زوّد السعر" /></label>
          <button type="submit">غيّر السعر</button>
          <p className="muted small">السعر الجديد بيتطبّق على البيع الجديد بس. الإيصالات والفواتير وعروض الأسعار اللي اتعملت قبل كده بتفضل بسعرها.</p>
        </form>
      ) : (
        <p className="muted">تغيير سعر الصنف محتاج صلاحية «تغيير سعر بيع الصنف».</p>
      )}
      <h3>الكمية بكسور</h3>
      <p>{d.item.qtyDecimals === 0 ? `الصنف ده بيتباع ويتشال بالوحدة الكاملة (${d.item.unit}).` : `الصنف ده بيقبل كسور لحد ${d.item.qtyDecimals} رقم عشري (مثلًا 2.5 ${d.item.unit}).`}</p>
      {d.canManage && (
        <form action={setDecimalsAction} className="card inline-form">
          <input type="hidden" name="itemId" value={d.item.id} />
          <label>الكسور
            <select name="qtyDecimals" defaultValue={String(d.item.qtyDecimals)}>
              <option value="0">من غير كسور</option><option value="1">رقم عشري واحد</option>
              <option value="2">رقمين عشريين</option><option value="3">3 أرقام عشرية</option>
            </select>
          </label>
          <button type="submit" className="secondary">احفظ</button>
          <p className="muted small">الحد الأقصى 3 أرقام عشرية مؤقتًا لحد ما يتحدد عدد الكسور لكل وحدة. المستندات القديمة مش بتتغير.</p>
        </form>
      )}
      {d.barcodes.length > 0 && (
        <>
          <h3>الباركود</h3>
          <ul>{d.barcodes.map((b) => <li key={b.barcode}><bdi dir="ltr">{b.barcode}</bdi> · {b.unit}</li>)}</ul>
          <p className="muted small">كل باركود بتاع الصنف ده بس جوه الشركة. الوحدة اسم بس: مفيش تحويل بين الوحدات ولا سعر مختلف ليها لحد ما يتقرر.</p>
        </>
      )}
      <h3>تاريخ السعر</h3>
      {d.history.length === 0 ? <p className="muted">مفيش تغييرات متسجّلة.</p> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>إمتى</th><th>كان</th><th>بقى</th><th>مين</th><th>السبب</th></tr></thead>
          <tbody>
            {d.history.map((h, i) => (
              <tr key={i}>
                <td>{new Date(h.changedAt).toLocaleString("ar-EG", { timeZone: d.tz, dateStyle: "medium", timeStyle: "short" })}</td>
                <td>{h.oldPrice === null ? "-" : money(h.oldPrice)}</td>
                <td>{money(h.newPrice)}</td>
                <td>{h.changedBy}</td>
                <td>{h.reason}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </>
  );
}
