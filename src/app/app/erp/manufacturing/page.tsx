import { withOrg } from "@/server/kernel/db";
import { listItems, listWarehouses } from "@/modules/inventory/service";
import { listBoms, listManufacturingOrders } from "@/modules/manufacturing/service";
import { Flash } from "../../flash";
import { count, money, requireSession } from "../../lib";
import { addBomAction, addMoAction, moStepAction } from "../advanced-actions";
import { ErpNav } from "../erp-nav";

const STATUS_AR: Record<string, string> = { draft: "مخطط", in_progress: "شغال", done: "خلص", cancelled: "ملغي" };

export default async function ManufacturingPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    boms: await listBoms(tx, ctx),
    orders: await listManufacturingOrders(tx, ctx),
    items: (await listItems(tx, ctx)).filter((i) => i.kind === "stock"),
    warehouses: await listWarehouses(tx, ctx),
  }));
  const itemOptions = d.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>);

  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <h2>أوامر الإنتاج</h2>
      {d.orders.length === 0 ? <p className="muted">مفيش أوامر إنتاج لسه.</p> : (
        <ul className="bookings">
          {d.orders.map((m) => (
            <li key={m.id} className="card booking">
              <div className="booking-head">
                <strong><bdi dir="ltr">{m.number}</bdi></strong> · {m.itemName} × {count(m.plannedQty)} · {m.warehouseName}
                <span className="badge">{STATUS_AR[m.status]}</span>
                {m.materialCost > 0 && <span className="small">تكلفة الخامات {money(m.materialCost)}</span>}
                {m.status === "done" && <span className="small">اتنتج {count(m.producedQty ?? 0)} · هالك {count(m.scrapQty ?? 0)}</span>}
              </div>
              <p className="small">الخامات: {m.components.map((c) => `${c.itemName} × ${count(c.qty)}`).join("، ")}</p>
              <div className="booking-actions">
                {m.status === "draft" && (
                  <>
                    <form action={moStepAction}><input type="hidden" name="moId" value={m.id} /><input type="hidden" name="step" value="start" /><button>اصرف الخامات وابدأ</button></form>
                    <form action={moStepAction}><input type="hidden" name="moId" value={m.id} /><input type="hidden" name="step" value="cancel" /><button className="secondary">إلغاء</button></form>
                  </>
                )}
                {m.status === "in_progress" && (
                  <form action={moStepAction} className="pay">
                    <input type="hidden" name="moId" value={m.id} /><input type="hidden" name="step" value="complete" />
                    <label className="small">اتنتج سليم<input name="producedQty" type="text" data-number="" inputMode="decimal" min={0} defaultValue={m.plannedQty} /></label>
                    <label className="small">هالك<input name="scrapQty" type="text" data-number="" inputMode="decimal" min={0} defaultValue={0} /></label>
                    <button>سجّل الإنتاج</button>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {d.boms.length > 0 && d.warehouses.length > 0 && (
        <form action={addMoAction} className="card inline-form">
          <label>المنتج (الوصفة)<select name="bomId">{d.boms.map((b) => <option key={b.id} value={b.id}>{b.itemName} (إصدار {b.version}، كل دفعة {b.outputQty})</option>)}</select></label>
          <label>المخزن<select name="warehouseId">{d.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
          <label>الكمية<input name="qty" type="text" data-number="" inputMode="decimal" min={1} required /></label>
          <button type="submit">اعمل أمر إنتاج</button>
        </form>
      )}

      <h2>الوصفات (المكوّنات)</h2>
      {d.boms.length === 0 ? <p className="muted">مفيش وصفات. الوصفة بتقول المنتج بيتعمل من إيه.</p> : (
        <ul className="list">{d.boms.map((b) => <li key={b.id}><strong>{b.itemName}</strong> · إصدار {b.version} · كل {count(b.outputQty)} محتاجين: {b.lines.map((l) => `${l.itemName} × ${count(l.qty)}`).join("، ")}</li>)}</ul>
      )}
      {d.items.length >= 2 && (
        <form action={addBomAction} className="card stack">
          <h3>وصفة جديدة (أو إصدار جديد لوصفة موجودة)</h3>
          <div className="row">
            <label>المنتج<select name="productId" required>{itemOptions}</select></label>
            <label>الدفعة بتطلع كام؟<input name="outputQty" type="text" data-number="" inputMode="decimal" min={1} defaultValue={1} /></label>
          </div>
          {[0, 1, 2, 3].map((i) => (
            <div className="row" key={i}>
              <select name={`item_${i}`} aria-label={`المكوّن ${i + 1}`} required={i === 0} defaultValue="">
                <option value="">{i === 0 ? "اختار مكوّن" : "مكوّن تاني (اختياري)"}</option>
                {itemOptions}
              </select>
              <input name={`qty_${i}`} type="text" data-number="" inputMode="decimal" min={1} placeholder="الكمية" aria-label="الكمية" />
            </div>
          ))}
          <button type="submit">احفظ الوصفة</button>
        </form>
      )}
    </>
  );
}
