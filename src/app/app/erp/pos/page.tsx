// The cashier (point of sale). A point of sale is a till, not a person: whoever
// may sell in its branch sells at it with their own account, the company's owner
// included (D-POS-OWNER-001). The page always says what the next step is:
// set the point of sale up → add an item → enter its stock → start selling.
// Selling never needs the CRM product: a sale has no customer unless one is chosen
// (D-POS-NOCRM-001).
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { listWarehouses } from "@/modules/inventory/service";
import { listRegisters, posReadiness, recentClosedSessions, recentSales, registerStock, sellableItems } from "@/modules/pos/service";
import { getOrganization } from "@/modules/orgs/service";
import { CUSTOMER_WRITERS, listCustomers } from "@/modules/catalog/service";
import { can } from "@/server/kernel/access";
import { Flash } from "../../flash";
import { clock, count, money, requireSession } from "../../lib";
import { addRegisterAction, closeSessionAction, openSessionAction, posCustomerAction, sellAction, setupPosAction } from "../advanced-actions";
import { basketFrom } from "./basket";
import { VatQuestion } from "../../shell/vat-question";
import { vatStatus } from "@/modules/tax/status";

export default async function PosPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  // What the seller chose before a failed sale or a new customer (pos/basket.ts); only for that register's form.
  const basket = basketFrom(flash);
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const has = (p: Parameters<typeof ctx.access.grants.has>[0]) => ctx.access.grants.has(p);
    const registers = await listRegisters(tx, ctx);
    return {
      tz: (await getOrganization(tx)).timezone,
      registers,
      ready: await posReadiness(tx, ctx),
      stock: await registerStock(tx, ctx, registers.map((g) => g.warehouseId)),
      closed: await recentClosedSessions(tx, ctx),
      sales: await recentSales(tx, ctx),
      items: await sellableItems(tx, ctx),
      warehouses: has("inventory.view") ? await listWarehouses(tx, ctx) : [],
      vat: await vatStatus(tx),
      canOrg: has("org.manage"),
      canManage: has("pos.manage"),
      canPlace: has("pos.manage") && has("branches.manage"),
      canItems: has("inventory.manage"),
      canAddCustomer: CUSTOMER_WRITERS.some((p) => has(p)),
      customers: await listCustomers(tx, ctx),
      canDiscount: Object.fromEntries(registers.map((g) => [g.id, can(ctx.access, "discount.give", g.branchId)])),
    };
  });
  const noRegister = d.registers.length === 0;
  const available = (warehouseId: string, itemId: string) => d.stock[`${warehouseId}:${itemId}`];

  return (
    <>
      <Flash ok={flash.ok} error={flash.error} />
      <h2>الكاشير</h2>

      {/* ---- the one tax question, before the first sale document ---- */}
      {d.vat === "unknown" && <VatQuestion status={d.vat} back="pos" canAnswer={d.canOrg} />}

      {/* ---- no point of sale yet: one short step, or a clear word on who can do it ---- */}
      {noRegister && (
        <section className="card setup" aria-labelledby="pos-setup">
          <h3 id="pos-setup">خطوة واحدة قبل البيع</h3>
          <p><strong>انت اللي هتبيع بحسابك</strong>، ومش محتاج تضيف كاشير ولا أي موظف.</p>
          {d.ready.warehouses === 0 ? (
            d.canPlace ? (
              <form action={setupPosAction} className="inline-form">
                <input type="hidden" name="placeName" value="الفرع الرئيسي" />
                <input type="hidden" name="registerName" value="الكاشير" />
                <button type="submit">جهّز البيع بضغطة واحدة</button>
                <p className="muted small full">هيتسجّل «الفرع الرئيسي» ومعاه «المخزن الرئيسي» ودرج كاشير واحد. مفيش بضاعة ولا فلوس ولا موظفين بيتضافوا، وتقدر تغيّر الأسماء بعدين.</p>
              </form>
            ) : <p className="muted">الشركة لسه مالهاش مكان بيع. اطلب من صاحب الشركة يجهّز نقطة البيع.</p>
          ) : d.canManage && d.warehouses.length > 0 ? (
            <form action={setupPosAction} className="inline-form">
              <input type="hidden" name="registerName" value="الكاشير" />
              {d.warehouses.length > 1
                ? <label>بتبيع من<select name="warehouseId" required>{d.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
                : <input type="hidden" name="warehouseId" value={d.warehouses[0]!.id} />}
              <button type="submit">جهّز البيع بضغطة واحدة</button>
              {d.warehouses.length === 1 && <p className="muted small full">هتبيع من «{d.warehouses[0]!.name}».</p>}
            </form>
          ) : <p className="muted">مفيش نقطة بيع في فرعك لسه. اطلب من مدير الفرع أو صاحب الشركة يجهّزها.</p>}
        </section>
      )}

      {/* ---- what is still missing before a first sale ---- */}
      {!noRegister && d.ready.items === 0 && (
        <div className="card next-step">
          <p><strong>مفيش أصناف لسه.</strong> ضيف أول صنف باسمه وسعر بيعه، وبعدها تبيعه من هنا.</p>
          {d.canItems ? <Link className="button" href="/app/erp/items">أضف أول صنف</Link> : <p className="muted small">اطلب من صاحب الشركة يضيف الأصناف.</p>}
        </div>
      )}
      {!noRegister && d.ready.items > 0 && d.ready.stockedItems === 0 && (
        <div className="card next-step">
          <p><strong>الأصناف موجودة بس المخزن فاضي.</strong> اكتب الكمية اللي عندك فعلًا من كل صنف، ولفتة مش هتبيع أكتر من الموجود.</p>
          {d.canItems ? <Link className="button" href="/app/erp/stock#opening">أدخل رصيد المخزون</Link> : <p className="muted small">اطلب من صاحب الشركة يدخل رصيد المخزون.</p>}
        </div>
      )}

      {d.registers.map((g) => {
        // The basket goes back only into the form of the register it came from.
        const b = g.openSession && basket.session === g.openSession.id ? basket : null;
        return (
        <section key={g.id} className="card stack">
          <div className="booking-head"><strong>{g.name}</strong> · بتبيع من {g.warehouseName}
            <span className={`badge ${g.openSession ? "completed" : ""}`}>{g.openSession ? "الوردية مفتوحة" : "مقفولة"}</span>
          </div>
          {!g.openSession ? (
            <form action={openSessionAction} className="inline-form">
              <input type="hidden" name="registerId" value={g.id} />
              <label>الفلوس اللي في الدرج دلوقتي (بالجنيه)<input name="openingCash" type="number" min={0} step="0.01" defaultValue={0} /></label>
              <button>ابدأ البيع</button>
              <p className="muted small full">ده بيفتح وردية باسمك. اكتب ٠ لو الدرج فاضي.</p>
            </form>
          ) : (
            <>
              <p className="small">من {clock(g.openSession.openedAt, d.tz)} · {count(g.openSession.count)} عملية · كاش {money(g.openSession.cashSales)} · كارت {money(g.openSession.cardSales)}</p>
              <form action={sellAction} className="stack sale-form">
                <input type="hidden" name="sessionId" value={g.openSession.id} />
                <input type="hidden" name="formKey" value={randomUUID()} />
                {[0, 1, 2, 3].map((i) => (
                  <div className="row sale-line" key={i}>
                    <select name={`item_${i}`} aria-label={`الصنف ${i + 1}`} required={i === 0} defaultValue={b?.lines[i]!.item ?? ""}>
                      <option value="">{i === 0 ? "اختار صنف" : "صنف تاني (اختياري)"}</option>
                      {d.items.map((it) => {
                        const a = available(g.warehouseId, it.id);
                        return <option key={it.id} value={it.id}>{it.name} · {money(it.salePrice)}{a === undefined ? "" : a > 0 ? ` · متاح ${count(a)}` : " · مفيش في المخزن"}</option>;
                      })}
                    </select>
                    <input name={`qty_${i}`} type="number" min={0.001} step="any" defaultValue={b?.lines[i]!.qty || 1} aria-label="الكمية" />
                    {d.canDiscount[g.id] && <input name={`disc_${i}`} type="number" min={0} step="0.01" placeholder="خصم بالجنيه" aria-label="الخصم" defaultValue={b?.lines[i]!.disc || undefined} />}
                  </div>
                ))}
                <div className="row">
                  <select name="customerId" defaultValue={b?.customer || (basket.session ? "" : basket.customer)} aria-label="العميل">
                    <option value="">من غير عميل (بيع عادي)</option>
                    {d.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <select name="method" defaultValue={b?.method ?? "cash"} aria-label="طريقة الدفع"><option value="cash">كاش</option><option value="card">كارت (تسجيل بس)</option></select>
                  <button>بيع</button>
                </div>
                <p className="muted small">الدفع هنا تسجيل داخلي: لفتة مابتسحبش من أي كارت. بعد البيع بيطلعلك إيصال داخلي تطبعه.</p>
                {d.canAddCustomer && (
                  <details className="more-actions">
                    <summary>عميل جديد بالاسم (اختياري)</summary>
                    <div className="inline-form">
                      <label>اسم العميل<input name="newCustomerName" maxLength={120} /></label>
                      <label>الموبايل (اختياري)<input name="newCustomerPhone" type="tel" dir="ltr" maxLength={30} /></label>
                      <button type="submit" formAction={posCustomerAction} formNoValidate className="secondary">ضيفه واختاره</button>
                      <p className="muted small full">بيتسجّل كعميل للشركة عشان اسمه يظهر على الإيصال. مش محتاج نظام العملاء (CRM)، ومابيتعملوش أي متابعة أو تسويق.</p>
                      <p className="muted small full">الأصناف اللي اخترتها فوق بتفضل زي ما هي.</p>
                    </div>
                  </details>
                )}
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
        );
      })}

      {d.sales.length > 0 && (
        <>
          <h3>آخر المبيعات</h3>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>الرقم</th><th>نقطة البيع</th><th>الوقت</th><th>العميل</th><th>الدفع</th><th>الإجمالي</th><th></th></tr></thead>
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
          </div>
        </>
      )}
      {!noRegister && d.sales.length === 0 && d.ready.stockedItems > 0 && <p className="empty">مفيش مبيعات لسه. أول إيصال هيظهر هنا.</p>}

      {d.closed.length > 0 && (
        <>
          <h3>آخر الورديات المقفولة</h3>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>نقطة البيع</th><th>اتقفلت</th><th>المفروض</th><th>المعدود</th><th>الفرق</th></tr></thead>
              <tbody>
                {d.closed.map((s) => (
                  <tr key={s.id} className={s.difference < 0 ? "late" : ""}>
                    <td>{s.registerName}</td><td>{new Date(s.closedAt).toLocaleDateString("ar-EG", { timeZone: d.tz })} {clock(s.closedAt, d.tz)}</td>
                    <td>{money(s.expected)}</td><td>{money(s.counted)}</td><td>{money(s.difference)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {!noRegister && d.canManage && d.warehouses.length > 0 && (
        <details className="more-actions">
          <summary>نقطة بيع تانية (درج أو جهاز تاني)</summary>
          <form action={addRegisterAction} className="inline-form">
            <label>اسم نقطة البيع<input name="name" required placeholder="نقطة البيع 2" /></label>
            <label>بتبيع من<select name="warehouseId">{d.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
            <button type="submit" className="secondary">ضيف نقطة البيع</button>
          </form>
        </details>
      )}
    </>
  );
}
