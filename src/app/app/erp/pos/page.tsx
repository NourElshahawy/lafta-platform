import { randomUUID } from "node:crypto";
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { listWarehouses } from "@/modules/inventory/service";
import { listRegisters, recentClosedSessions, recentSales, sellableItems } from "@/modules/pos/service";
import { getOrganization } from "@/modules/orgs/service";
import { listCustomers } from "@/modules/catalog/service";
import { can } from "@/server/kernel/access";
import { Flash } from "../../flash";
import { clock, count, money, requireSession } from "../../lib";
import { addRegisterAction, closeSessionAction, openSessionAction, sellAction } from "../advanced-actions";
import { ErpNav } from "../erp-nav";

export default async function PosPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    tz: (await getOrganization(tx)).timezone,
    registers: await listRegisters(tx, ctx),
    closed: await recentClosedSessions(tx, ctx),
    sales: await recentSales(tx, ctx),
    items: await sellableItems(tx, ctx),
    warehouses: ctx.access.grants.has("inventory.view") ? await listWarehouses(tx, ctx) : [],
    canManage: ctx.access.grants.has("pos.manage"),
    customers: await listCustomers(tx, ctx),
    canDiscount: Object.fromEntries((await listRegisters(tx, ctx)).map((g) => [g.id, can(ctx.access, "discount.give", g.branchId)])),
  }));

  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <h2>الكاشير</h2>
      {d.registers.length === 0 && <p className="muted">مفيش كاشير لسه. ضيف واحد واربطه بالمخزن اللي بيبيع منه.</p>}
      {d.registers.map((g) => (
        <section key={g.id} className="card stack">
          <div className="booking-head"><strong>{g.name}</strong> · بيبيع من {g.warehouseName}
            <span className={`badge ${g.openSession ? "completed" : ""}`}>{g.openSession ? "الوردية مفتوحة" : "مقفول"}</span>
          </div>
          {!g.openSession ? (
            <form action={openSessionAction} className="row">
              <input type="hidden" name="registerId" value={g.id} />
              <label>الفلوس اللي في الدرج<input name="openingCash" type="number" min={0} step="0.01" defaultValue={0} /></label>
              <button>افتح الوردية</button>
            </form>
          ) : (
            <>
              <p className="small">من {clock(g.openSession.openedAt, d.tz)} · {count(g.openSession.count)} عملية · كاش {money(g.openSession.cashSales)} · كارت {money(g.openSession.cardSales)}</p>
              <form action={sellAction} className="stack">
                <input type="hidden" name="sessionId" value={g.openSession.id} />
                <input type="hidden" name="formKey" value={randomUUID()} />
                {[0, 1, 2, 3].map((i) => (
                  <div className="row" key={i}>
                    <select name={`item_${i}`} aria-label={`الصنف ${i + 1}`} required={i === 0} defaultValue="">
                      <option value="">{i === 0 ? "اختار صنف" : "صنف تاني (اختياري)"}</option>
                      {d.items.map((it) => <option key={it.id} value={it.id}>{it.name} · {money(it.salePrice)}</option>)}
                    </select>
                    <input name={`qty_${i}`} type="number" min={0.001} step="any" defaultValue={1} aria-label="الكمية" />
                    {d.canDiscount[g.id] && <input name={`disc_${i}`} type="number" min={0} step="0.01" placeholder="خصم بالجنيه" aria-label="الخصم" />}
                  </div>
                ))}
                <div className="row">
                  <select name="customerId" defaultValue="" aria-label="العميل">
                    <option value="">من غير عميل</option>
                    {d.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <select name="method" defaultValue="cash" aria-label="طريقة الدفع"><option value="cash">كاش</option><option value="card">كارت</option></select>
                  <button>بيع</button>
                </div>
              </form>
              <form action={closeSessionAction} className="row">
                <input type="hidden" name="sessionId" value={g.openSession.id} />
                <label>عدّيت الدرج فيه كام؟<input name="countedCash" type="number" min={0} step="0.01" required /></label>
                <button className="secondary">اقفل الوردية</button>
              </form>
              <p className="muted small">المفروض في الدرج: {money(g.openSession.openingCash + g.openSession.cashSales - g.openSession.cashRefunds)}{g.openSession.cashRefunds > 0 ? ` (بعد ${money(g.openSession.cashRefunds)} اترد للعملاء)` : ""}</p>
            </>
          )}
        </section>
      ))}

      {d.sales.length > 0 && (
        <>
          <h3>آخر المبيعات</h3>
          <table className="table">
            <thead><tr><th>الرقم</th><th>الكاشير</th><th>الوقت</th><th>العميل</th><th>الدفع</th><th>الإجمالي</th><th></th></tr></thead>
            <tbody>
              {d.sales.map((s) => (
                <tr key={s.id}>
                  <td><bdi dir="ltr">{s.number}</bdi></td><td>{s.registerName}</td>
                  <td>{new Date(s.createdAt).toLocaleDateString("ar-EG", { timeZone: d.tz })} {clock(s.createdAt, d.tz)}</td>
                  <td>{s.customerName ?? "-"}</td><td>{s.method === "card" ? "كارت" : "كاش"}</td><td>{money(s.total)}</td>
                  <td><Link href={`/app/erp/pos/receipts/${s.id}`}>الإيصال</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {d.closed.length > 0 && (
        <>
          <h3>آخر الورديات المقفولة</h3>
          <table className="table">
            <thead><tr><th>الكاشير</th><th>اتقفلت</th><th>المفروض</th><th>المعدود</th><th>الفرق</th></tr></thead>
            <tbody>
              {d.closed.map((s) => (
                <tr key={s.id} className={s.difference < 0 ? "late" : ""}>
                  <td>{s.registerName}</td><td>{new Date(s.closedAt).toLocaleDateString("ar-EG", { timeZone: d.tz })} {clock(s.closedAt, d.tz)}</td>
                  <td>{money(s.expected)}</td><td>{money(s.counted)}</td><td>{money(s.difference)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {d.canManage && d.warehouses.length > 0 && (
        <form action={addRegisterAction} className="card inline-form">
          <label>اسم الكاشير<input name="name" required placeholder="كاشير 1" /></label>
          <label>بيبيع من<select name="warehouseId">{d.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
          <button type="submit">ضيف كاشير</button>
        </form>
      )}
    </>
  );
}
