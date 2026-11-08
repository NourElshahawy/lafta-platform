import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { inventoryValue, reorderAlerts } from "@/modules/inventory/service";
import { listPurchaseOrders } from "@/modules/purchasing/service";
import { payables, receivables } from "@/modules/reports/service";
import { count, money, requireSession } from "../lib";
import { ErpNav } from "./erp-nav";

export default async function ErpPage() {
  const { user, org } = await requireSession();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const reports = can(ctx.access, "reports.view");
    const purchases = ctx.access.grants.has("purchase.manage");
    return {
      value: await inventoryValue(tx, ctx),
      alerts: await reorderAlerts(tx, ctx),
      openPos: purchases ? (await listPurchaseOrders(tx, ctx, { open: true })).length : null,
      owed: reports ? (await payables(tx, ctx)).reduce((s, r) => s + r.total, 0) : null,
      due: reports ? (await receivables(tx, ctx)).reduce((s, r) => s + r.total, 0) : null,
    };
  });
  return (
    <>
      <ErpNav />
      <div className="stats">
        <div className="card stat main"><div className="label">قيمة المخزون (بالتكلفة)</div><div className="value">{money(d.value)}</div></div>
        {d.due !== null && <div className="card stat"><div className="label">ليك عند العملاء</div><div className="value">{money(d.due)}</div></div>}
        {d.owed !== null && <div className="card stat"><div className="label">عليك للموردين</div><div className="value">{money(d.owed)}</div></div>}
        {d.openPos !== null && <div className="card stat"><div className="label">أوامر شراء مفتوحة</div><div className="value">{count(d.openPos)}</div></div>}
      </div>

      <h2>أصناف قرّبت تخلص</h2>
      {d.alerts.length === 0 ? <p className="muted">مفيش أصناف تحت حد الطلب.</p> : (
        <table className="table">
          <thead><tr><th>الصنف</th><th>الموجود</th><th>حد الطلب</th></tr></thead>
          <tbody>
            {d.alerts.map((a) => <tr key={a.itemId}><td>{a.name}</td><td>{count(a.onHand)} {a.unit}</td><td>{count(a.reorderLevel)}</td></tr>)}
          </tbody>
        </table>
      )}

      <h2>الدورة</h2>
      <div className="card next-step">
        <p><strong>شراء:</strong> مورد ← أمر شراء ← اعتماد ← استلام (البضاعة تدخل المخزن) ← فاتورة المورد ← السداد.</p>
        <p><strong>بيع:</strong> عرض سعر ← تأكيد (البضاعة تتحجز) ← تسليم ← فاتورة ← تحصيل.</p>
        <p className="muted small">كل خطوة فيها فلوس بتعمل قيدها في الحسابات لوحدها.</p>
        <div className="row"><Link className="button" href="/app/erp/items">ابدأ بالأصناف</Link><Link href="/app/erp/purchases">المشتريات</Link><Link href="/app/erp/sales">المبيعات</Link></div>
      </div>
    </>
  );
}
