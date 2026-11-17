import Link from "next/link";
import { randomUUID } from "node:crypto";
import { withOrg } from "@/server/kernel/db";
import { qtySub } from "@/server/kernel/quantity";
import { listItems, listWarehouses } from "@/modules/inventory/service";
import { listBills, listPurchaseOrders, listSuppliers } from "@/modules/purchasing/service";
import { Flash } from "../../flash";
import { count, money, requireSession } from "../../lib";
import {
  addSupplierAction, approvePoAction, billPoAction, cancelPoAction, createPoAction, paySupplierAction, receivePoAction,
} from "../actions";
import { ErpNav, PO_STATUS_AR } from "../erp-nav";
import { OverdrawField } from "../overdraw-field";

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    canOverdraw: ctx.access.grants.has("payment.overdraw"),
    suppliers: await listSuppliers(tx, ctx),
    orders: await listPurchaseOrders(tx, ctx),
    bills: await listBills(tx, ctx, { open: true }),
    items: (await listItems(tx, ctx)).filter((i) => i.kind === "stock"),
    warehouses: await listWarehouses(tx, ctx),
    canApprove: ctx.access.grants.has("purchase.approve"),
  }));

  return (
    <>
      <ErpNav />
      <Flash {...flash} />

      <h2>أوامر الشراء</h2>
      {d.orders.length === 0 ? <p className="muted">مفيش أوامر شراء لسه.</p> : (
        <ul className="bookings">
          {d.orders.map((po) => {
            const toReceive = po.lines.filter((l) => l.receivedQty < l.qty);
            const toBill = po.lines.some((l) => l.billedQty < l.receivedQty);
            return (
              <li key={po.id} className="card booking">
                <div className="booking-head">
                  <strong><bdi dir="ltr">{po.number}</bdi></strong> · {po.supplierName} · {po.warehouseName}
                  <span className="badge">{PO_STATUS_AR[po.status]}</span>
                  <span>{money(po.total)} قبل الضريبة</span>
                </div>
                <ul className="small">
                  {po.lines.map((l) => (
                    <li key={l.id}>{l.itemName}: {count(l.qty)} × {money(l.unitCost)} · اتستلم {count(l.receivedQty)} · اتفوتر {count(l.billedQty)}</li>
                  ))}
                </ul>
                <div className="booking-actions">
                  {po.status === "draft" && d.canApprove && (
                    <form action={approvePoAction}><input type="hidden" name="poId" value={po.id} /><button>اعتمد</button></form>
                  )}
                  {(po.status === "draft" || po.status === "approved") && (
                    <form action={cancelPoAction}><input type="hidden" name="poId" value={po.id} /><button className="secondary">إلغاء</button></form>
                  )}
                  {(po.status === "approved" || po.status === "partially_received") && toReceive.length > 0 && (
                    <form action={receivePoAction} className="pay">
                      <input type="hidden" name="poId" value={po.id} />
                      <input type="hidden" name="formKey" value={randomUUID()} />
                      {toReceive.map((l) => (
                        <label key={l.id} className="small">{l.itemName}
                          <input type="hidden" name="lineId" value={l.id} />
                          <input name={`qty_${l.id}`} type="text" data-number="" inputMode="decimal" min={0} step="any" max={qtySub(l.qty, l.receivedQty)} defaultValue={qtySub(l.qty, l.receivedQty)} />
                        </label>
                      ))}
                      <button>استلم</button>
                    </form>
                  )}
                  {po.lines.some((l) => l.billedQty > 0) && (
                    <Link href={`/app/erp/returns/new?kind=supplier&source=${po.id}`} className="small">مرتجع للمورد</Link>
                  )}
                  {toBill && (
                    <form action={billPoAction} className="pay">
                      <input type="hidden" name="poId" value={po.id} />
                      <input name="supplierRef" required placeholder="رقم فاتورة المورد" aria-label="رقم فاتورة المورد" />
                      <button className="secondary">سجّل فاتورة المورد</button>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {d.suppliers.length > 0 && d.items.length > 0 && d.warehouses.length > 0 ? (
        <form action={createPoAction} className="card stack">
          <h3>أمر شراء جديد</h3>
          <div className="row">
            <label>المورد<select name="supplierId" required>{d.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label>يستلم في<select name="warehouseId" required>{d.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
            <label>متوقع يوصل<input name="expectedDate" type="date" /></label>
          </div>
          {[0, 1, 2, 3].map((i) => (
            <div className="row" key={i}>
              <select name={`item_${i}`} aria-label={`الصنف ${i + 1}`} required={i === 0} defaultValue="">
                <option value="">{i === 0 ? "اختار صنف" : "صنف تاني (اختياري)"}</option>
                {d.items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
              </select>
              <input name={`qty_${i}`} type="text" data-number="" inputMode="decimal" min={0.001} step="any" placeholder="الكمية" aria-label="الكمية" />
              <input name={`cost_${i}`} type="text" data-number="" inputMode="decimal" min={0} step="0.01" placeholder="سعر الوحدة" aria-label="سعر الوحدة بالجنيه" />
            </div>
          ))}
          <button type="submit">اعمل أمر الشراء</button>
        </form>
      ) : (
        <p className="muted">علشان تعمل أمر شراء محتاج مورد وصنف واحد على الأقل.</p>
      )}

      <h2>فواتير الموردين اللي لسه عليك</h2>
      {d.bills.length === 0 ? <p className="muted">مفيش فواتير مفتوحة.</p> : (
        <ul className="bookings">
          {d.bills.map((b) => (
            <li key={b.id} className="card booking">
              <div className="booking-head">
                <strong>{b.supplierName}</strong> · فاتورة <bdi dir="ltr">{b.supplierRef}</bdi> · على <bdi dir="ltr">{b.poNumber}</bdi>
                <span>الإجمالي {money(b.total)} · المتبقي {money(b.total - b.paid)}</span>
              </div>
              <form action={paySupplierAction} className="pay">
                <input type="hidden" name="billId" value={b.id} />
                <input type="hidden" name="formKey" value={randomUUID()} />
                <input name="amount" type="text" data-number="" inputMode="decimal" min={0.01} step="0.01" defaultValue={(b.total - b.paid) / 100} aria-label="المبلغ" />
                <select name="method" defaultValue="transfer" aria-label="طريقة الدفع"><option value="transfer">تحويل</option><option value="cash">كاش</option></select>
                <OverdrawField show={d.canOverdraw} />
                <button>سدّد</button>
              </form>
            </li>
          ))}
        </ul>
      )}

      <h2>الموردين</h2>
      {d.suppliers.length > 0 && (
        <ul className="list">{d.suppliers.map((s) => <li key={s.id}><strong>{s.name}</strong>{s.phone ? <> · <bdi dir="ltr">{s.phone}</bdi></> : null} · عليك {money(s.due)}</li>)}</ul>
      )}
      <form action={addSupplierAction} className="card inline-form">
        <label>اسم المورد<input name="name" required /></label>
        <label>التليفون<input name="phone" type="tel" dir="ltr" /></label>
        <label>الرقم الضريبي<input name="taxId" dir="ltr" /></label>
        <button type="submit">ضيف مورد</button>
      </form>
    </>
  );
}
