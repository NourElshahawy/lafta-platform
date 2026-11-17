import Link from "next/link";
import { randomUUID } from "node:crypto";
import { withOrg } from "@/server/kernel/db";
import { listItems, listWarehouses } from "@/modules/inventory/service";
import { listSalesOrders } from "@/modules/sales/service";
import { recentSales } from "@/modules/pos/service";
import { getOrganization } from "@/modules/orgs/service";
import type { InvoiceSettlement } from "@/modules/billing/service";
import { listCustomers } from "@/modules/catalog/service";
import { settlementWords } from "@/modules/billing/settlement-words";
import { Flash } from "../../flash";
import { count, money, requireSession } from "../../lib";
import { collectSaleAction, createQuoteAction, soStepAction } from "../actions";
import { ErpNav, SO_STATUS_AR } from "../erp-nav";

const NEXT: Record<string, { step: string; label: string } | undefined> = {
  quote: { step: "confirm", label: "العميل وافق: أكّد" },
  confirmed: { step: "deliver", label: "سلّم البضاعة" },
  delivered: { step: "invoice", label: "اعمل الفاتورة" },
};

/**
 * How a debt stands, in the list: money received, what was settled without money (credit notes
 * of returns and corrections, purchase credit) and what is left, each named. The sum of the
 * first two is never shown as «paid» (second review, P2-R3-02).
 */
function Standing({ prefix, total, settlement }: { prefix: string; total: number; settlement: InvoiceSettlement }) {
  const w = settlementWords(total, settlement, money);
  return (
    <span className={`state ${w.state === "settled" ? "posted" : w.state === "part" ? "pending" : "disabled"}`}
      data-standing={w.state} data-received={w.received} data-back={w.givenBack} data-net={w.netRetained} data-noncash={w.nonCash} data-owed-back={w.owedBack} data-due={w.due}>{prefix}{w.text}</span>
  );
}

export default async function SalesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    orders: await listSalesOrders(tx, ctx),
    items: await listItems(tx, ctx),
    warehouses: await listWarehouses(tx, ctx),
    customers: await listCustomers(tx, ctx),
    tz: (await getOrganization(tx)).timezone,
    // What was actually sold at the cashier (each one is paid in full when it is made).
    posSales: await recentSales(tx, ctx, 50),
  }));
  // Sales that happened: cashier sales, and orders that were invoiced. A quote is not a sale.
  const invoiced = d.orders.filter((so) => so.invoice);
  const open = d.orders.filter((so) => !so.invoice && so.status !== "cancelled");

  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <div className="section-head">
        <h2>المبيعات اللي تمت</h2>
        <Link href="/app/erp/pos" className="button primary">بيع جديد</Link>
      </div>
      {d.posSales.length === 0 && invoiced.length === 0 ? <p className="empty">مفيش مبيعات لسه. أول بيعة من «بيع جديد» هتظهر هنا بإيصالها.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>المستند</th><th>التاريخ</th><th>العميل</th><th>الإجمالي</th><th>اتقبض واتسوّى والباقي</th><th></th></tr></thead>
            <tbody>
              {d.posSales.map((p) => (
                <tr key={p.id}>
                  <td><bdi dir="ltr">{p.number}</bdi> <span className="muted small">كاشير</span></td>
                  <td>{new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short", timeZone: d.tz }).format(new Date(p.createdAt))}</td>
                  <td>{p.customerName ?? <span className="muted">من غير عميل</span>}</td>
                  <td>{money(p.total)}</td>
                  <td>{p.settlement
                    ? <Standing prefix="آجل · " total={p.total} settlement={p.settlement} />
                    : <span className="state posted">مدفوعة ({p.method === "card" ? "كارت" : "كاش"})</span>}</td>
                  <td><Link href={`/app/erp/pos/receipts/${p.id}`}>الإيصال</Link></td>
                </tr>
              ))}
              {invoiced.map((so) => {
                return (
                  <tr key={so.id}>
                    <td><bdi dir="ltr">{so.invoice!.number}</bdi> <span className="muted small">فاتورة</span></td>
                    <td><span className="muted">—</span></td>
                    <td>{so.customerName}</td>
                    <td>{money(so.invoice!.total)}</td>
                    <td><Standing prefix="" total={so.invoice!.total} settlement={so.invoice!.settlement} /></td>
                    <td><Link href={`/app/erp/invoices/${so.invoice!.id}`}>الفاتورة</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {d.posSales.length === 50 && <p className="muted small">دي آخر 50 بيعة من الكاشير.</p>}

      <details className="more-fields quotes" open={open.length > 0 || invoiced.some((so) => so.invoice!.total > so.invoice!.paid)}>
      <summary>عروض الأسعار وأوامر البيع ({count(d.orders.length)})</summary>
      <p className="muted small">عرض السعر ورقة بسعر لعميل قبل ما يشتري. مش بيع: مابيخصمش من المخزن ومابيتحسبش إيراد لحد ما العميل يوافق وتسلّمه وتعمل الفاتورة.</p>
      {d.orders.length === 0 ? <p className="muted">مفيش عروض أسعار ولا أوامر بيع.</p> : (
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
                    <span className="small">فاتورة <Link href={`/app/erp/invoices/${so.invoice.id}`}><bdi dir="ltr">{so.invoice.number}</bdi></Link> · {settlementWords(so.invoice.total, so.invoice.settlement, money).text}</span>
                  )}
                  {so.invoice && due > 0 && (
                    <form action={collectSaleAction} className="pay">
                      <input type="hidden" name="invoiceId" value={so.invoice.id} />
                      <input type="hidden" name="formKey" value={randomUUID()} />
                      <input name="amount" type="text" data-number="" inputMode="decimal" min={0.01} step="0.01" defaultValue={due / 100} aria-label="المبلغ" />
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
          <p className="muted small">الأصناف: الصنف والكمية والسعر. سيب السعر فاضي علشان ياخد سعر الصنف.</p>
          {[0, 1, 2, 3].map((i) => (
            <div className="row" key={i}>
              <select name={`item_${i}`} aria-label={`الصنف ${i + 1}`} required={i === 0} defaultValue="">
                <option value="">{i === 0 ? "اختار صنف" : "صنف تاني (اختياري)"}</option>
                {d.items.map((it) => <option key={it.id} value={it.id}>{it.name} ({money(it.salePrice)})</option>)}
              </select>
              <input name={`qty_${i}`} type="text" data-number="" inputMode="decimal" min={0.001} step="any" placeholder="الكمية" aria-label="الكمية" />
              <input name={`price_${i}`} type="text" data-number="" inputMode="decimal" min={0} step="0.01" placeholder="السعر" aria-label="سعر الوحدة (فاضي = سعر الصنف)" />
            </div>
          ))}
          <button type="submit">اعمل عرض السعر</button>
        </form>
      ) : (
        <p className="muted">علشان تعمل عرض سعر محتاج عميل وصنف واحد على الأقل. <Link href="/app/customers">ضيف عميل</Link> · <Link href="/app/erp/items">ضيف صنف</Link></p>
      )}
      </details>
    </>
  );
}
