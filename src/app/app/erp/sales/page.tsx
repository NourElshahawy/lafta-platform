import Link from "next/link";
import { randomUUID } from "node:crypto";
import { withOrg } from "@/server/kernel/db";
import { listItems, listWarehouses } from "@/modules/inventory/service";
import { listSalesOrders } from "@/modules/sales/service";
import { listCustomers } from "@/modules/catalog/service";
import { Flash } from "../../flash";
import { count, money, requireSession } from "../../lib";
import { collectSaleAction, createQuoteAction, soStepAction } from "../actions";
import { ErpNav, SO_STATUS_AR } from "../erp-nav";

const NEXT: Record<string, { step: string; label: string } | undefined> = {
  quote: { step: "confirm", label: "العميل وافق: أكّد" },
  confirmed: { step: "deliver", label: "سلّم البضاعة" },
  delivered: { step: "invoice", label: "اعمل الفاتورة" },
};

export default async function SalesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    orders: await listSalesOrders(tx, ctx),
    items: await listItems(tx, ctx),
    warehouses: await listWarehouses(tx, ctx),
    customers: await listCustomers(tx, ctx),
  }));

  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <h2>عروض الأسعار وأوامر البيع</h2>
      {d.orders.length === 0 ? <p className="muted">مفيش أوامر بيع لسه.</p> : (
        <ul className="bookings">
          {d.orders.map((so) => {
            const next = NEXT[so.status];
            const due = so.invoice ? so.invoice.total - so.invoice.paid : 0;
            return (
              <li key={so.id} className="card booking">
                <div className="booking-head">
                  <strong><bdi dir="ltr">{so.number}</bdi></strong> · {so.customerName} · {so.warehouseName}
                  <span className="badge">{SO_STATUS_AR[so.status]}</span>
                  <span>{money(so.total)} شامل الضريبة</span>
                  {so.cost > 0 ? <span className="muted small">التكلفة {money(so.cost)} · المكسب {money(so.subtotal - so.cost)}</span> : null}
                </div>
                <p className="small">{so.lines.map((l) => `${l.itemName} × ${count(l.qty)} (${money(l.unitPrice)})`).join("، ")}</p>
                <div className="booking-actions">
                  {next && (
                    <form action={soStepAction}><input type="hidden" name="soId" value={so.id} /><input type="hidden" name="step" value={next.step} /><button>{next.label}</button></form>
                  )}
                  {(so.status === "quote" || so.status === "confirmed") && (
                    <form action={soStepAction}><input type="hidden" name="soId" value={so.id} /><input type="hidden" name="step" value="cancel" /><button className="secondary">إلغاء</button></form>
                  )}
                  {so.invoice && (
                    <span className="small">فاتورة <Link href={`/app/erp/invoices/${so.invoice.id}`}><bdi dir="ltr">{so.invoice.number}</bdi></Link> · {due > 0 ? `متبقي ${money(due)}` : "اتدفعت"}</span>
                  )}
                  {so.invoice && due > 0 && (
                    <form action={collectSaleAction} className="pay">
                      <input type="hidden" name="invoiceId" value={so.invoice.id} />
                      <input type="hidden" name="formKey" value={randomUUID()} />
                      <input name="amount" type="number" min={0.01} step="0.01" defaultValue={due / 100} aria-label="المبلغ" />
                      <select name="method" defaultValue="cash" aria-label="طريقة الدفع"><option value="cash">كاش</option><option value="card">كارت</option><option value="transfer">تحويل</option></select>
                      <button>حصّل</button>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {d.customers.length > 0 && d.items.length > 0 && d.warehouses.length > 0 ? (
        <form action={createQuoteAction} className="card stack">
          <h3>عرض سعر جديد</h3>
          <div className="row">
            <label>العميل<select name="customerId" required>{d.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label>من مخزن<select name="warehouseId" required>{d.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
          </div>
          {[0, 1, 2, 3].map((i) => (
            <div className="row" key={i}>
              <select name={`item_${i}`} aria-label={`الصنف ${i + 1}`} required={i === 0} defaultValue="">
                <option value="">{i === 0 ? "اختار صنف" : "صنف تاني (اختياري)"}</option>
                {d.items.map((it) => <option key={it.id} value={it.id}>{it.name} ({money(it.salePrice)})</option>)}
              </select>
              <input name={`qty_${i}`} type="number" min={0.001} step="any" placeholder="الكمية" aria-label="الكمية" />
              <input name={`price_${i}`} type="number" min={0} step="0.01" placeholder="السعر (فاضي = سعر الصنف)" aria-label="سعر الوحدة" />
            </div>
          ))}
          <button type="submit">اعمل عرض السعر</button>
        </form>
      ) : (
        <p className="muted">علشان تعمل عرض سعر محتاج عميل وصنف واحد على الأقل. <Link href="/app/customers">ضيف عميل</Link> · <Link href="/app/erp/items">ضيف صنف</Link></p>
      )}
    </>
  );
}
