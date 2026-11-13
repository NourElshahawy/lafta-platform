// The ERP overview answers four questions with what the person may see:
// how do I sell, where are my items, how much do I have, and what needs me.
// Every figure follows the person's own access: a cashier sees no money here.
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { inventoryValue, reorderAlerts } from "@/modules/inventory/service";
import { listPurchaseOrders } from "@/modules/purchasing/service";
import { payables, receivables } from "@/modules/reports/service";
import { listRegisters, posReadiness } from "@/modules/pos/service";
import { count, money, requireSession } from "../lib";

export default async function ErpPage() {
  const { user, org } = await requireSession();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const has = (p: Parameters<typeof ctx.access.grants.has>[0]) => ctx.access.grants.has(p);
    const reports = can(ctx.access, "reports.view");
    const sells = has("pos.sell");
    return {
      sells,
      canSetup: has("pos.manage"),
      canItems: has("inventory.manage"),
      registers: sells ? await listRegisters(tx, ctx) : [],
      ready: sells ? await posReadiness(tx, ctx) : null,
      value: await inventoryValue(tx, ctx),
      alerts: await reorderAlerts(tx, ctx),
      openPos: has("purchase.manage") ? (await listPurchaseOrders(tx, ctx, { open: true })).length : null,
      owed: reports ? (await payables(tx, ctx)).reduce((s, r) => s + r.total, 0) : null,
      due: reports ? (await receivables(tx, ctx)).reduce((s, r) => s + r.total, 0) : null,
      items: (await tx.query<{ n: number; stocked: number }>(
        `SELECT (SELECT count(*)::int FROM items WHERE is_active) AS n,
                (SELECT count(DISTINCT l.item_id)::int FROM stock_levels l JOIN items i ON i.id = l.item_id AND i.is_active WHERE l.qty > 0) AS stocked`,
      )).rows[0]!,
    };
  });
  const open = d.registers.find((g) => g.openSession);
  // The one next step toward selling, in the order a new shop meets them.
  const sell = !d.sells ? null
    : d.registers.length === 0 ? { text: "لسه مفيش نقطة بيع. جهّزها في خطوة واحدة، وهتبيع منها بحسابك من غير ما تضيف أي موظف.", button: "جهّز نقطة البيع", href: "/app/erp/pos", can: d.canSetup }
    : d.items.n === 0 ? { text: "نقطة البيع جاهزة. ضيف أول صنف باسمه وسعر بيعه.", button: "أضف أول صنف", href: "/app/erp/items", can: d.canItems }
    : d.items.stocked === 0 ? { text: "الأصناف موجودة بس المخزن فاضي. اكتب الكمية اللي عندك فعلًا.", button: "أدخل رصيد المخزون", href: "/app/erp/stock#opening", can: d.canItems }
    : open ? { text: `الوردية مفتوحة على «${open.name}»، ${open.openSession!.count > 0 ? `${count(open.openSession!.count)} عملية لحد دلوقتي` : "ولسه مفيش بيع"}.`, button: "بيع جديد", href: "/app/erp/pos", can: true }
    : { text: "كل حاجة جاهزة. افتح الوردية وابدأ.", button: "ابدأ البيع", href: "/app/erp/pos", can: true };

  return (
    <>
      <div className="ask-grid">
        {sell && (
          <section className="card ask lead" aria-labelledby="ask-sell">
            <h2 id="ask-sell">أبيع إزاي؟</h2>
            <p>{sell.text}</p>
            {sell.can ? <Link className="button" href={sell.href}>{sell.button}</Link> : <p className="muted small">الخطوة دي عند صاحب الشركة أو مدير الفرع.</p>}
          </section>
        )}
        <section className="card ask" aria-labelledby="ask-items">
          <h2 id="ask-items">أصنافي فين؟</h2>
          <p>{d.items.n > 0 ? <><strong>{count(d.items.n)}</strong> صنف مسجّل.</> : "مفيش أصناف لسه."}</p>
          <Link className="button secondary" href="/app/erp/items">{d.items.n > 0 ? "افتح الأصناف" : "أضف أول صنف"}</Link>
        </section>
        <section className="card ask" aria-labelledby="ask-stock">
          <h2 id="ask-stock">عندي كام قطعة؟</h2>
          <p>
            {d.items.stocked > 0 ? <><strong>{count(d.items.stocked)}</strong> صنف ليه رصيد في المخزن، بقيمة <bdi>{money(d.value)}</bdi> بالتكلفة.</> : "المخزن فاضي."}
            {d.alerts.length > 0 && <> <strong>{count(d.alerts.length)}</strong> صنف قرّب يخلص.</>}
          </p>
          <Link className="button secondary" href="/app/erp/stock">افتح المخزون</Link>
        </section>
        <section className="card ask" aria-labelledby="ask-todo">
          <h2 id="ask-todo">فيه حاجة مستنياني؟</h2>
          {d.openPos === null && d.due === null && d.owed === null && d.alerts.length === 0 ? (
            <p className="muted">مفيش حاجة مستنياك هنا.</p>
          ) : (
            <ul className="plain-list">
              {d.alerts.length > 0 && <li><Link href="/app/erp/stock">{count(d.alerts.length)} صنف تحت حد الطلب</Link></li>}
              {d.openPos !== null && <li>{d.openPos > 0 ? <Link href="/app/erp/purchases">{count(d.openPos)} أمر شراء مفتوح</Link> : "مفيش أوامر شراء مفتوحة"}</li>}
              {d.due !== null && <li>ليك عند العملاء: <bdi>{money(d.due)}</bdi></li>}
              {d.owed !== null && <li>عليك للموردين: <bdi>{money(d.owed)}</bdi></li>}
            </ul>
          )}
        </section>
      </div>

      {d.alerts.length > 0 && (
        <>
          <h2>أصناف قرّبت تخلص</h2>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>الصنف</th><th>الموجود</th><th>حد الطلب</th></tr></thead>
              <tbody>
                {d.alerts.map((a) => <tr key={a.itemId}><td>{a.name}</td><td>{count(a.onHand)} {a.unit}</td><td>{count(a.reorderLevel)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </>
      )}

      <details className="more-actions cycle">
        <summary>الدورة كاملة: الشراء والبيع بالآجل</summary>
        <p><strong>شراء:</strong> مورد ← أمر شراء ← اعتماد ← استلام (البضاعة تدخل المخزن) ← فاتورة المورد ← السداد.</p>
        <p><strong>بيع بالآجل:</strong> عرض سعر ← تأكيد (البضاعة تتحجز) ← تسليم ← فاتورة ← تحصيل.</p>
        <p className="muted small">كل خطوة فيها فلوس بتعمل قيدها في الحسابات لوحدها.</p>
      </details>
    </>
  );
}
