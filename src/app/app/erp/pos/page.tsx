// The cashier (point of sale). A point of sale is a till, not a person: whoever
// may sell in its branch sells at it with their own account, the company's owner
// included (D-POS-OWNER-001). The page always says what the next step is:
// set the point of sale up → add an item → enter its stock → start selling.
// Selling never needs the CRM product: a sale has no customer unless one is chosen
// (D-POS-NOCRM-001).
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { orgToday } from "@/server/kernel/numbers";
import { customersWithCredit } from "@/modules/collections/credit";
import { NEED_AR, myRequests } from "@/modules/approvals/service";
import { listWarehouses } from "@/modules/inventory/service";
import { listRegisters, posReadiness, recentClosedSessions, recentSales, registerStock, sellableItems } from "@/modules/pos/service";
import { getOrganization } from "@/modules/orgs/service";
import { CUSTOMER_WRITERS, listCustomers } from "@/modules/catalog/service";
import { can } from "@/server/kernel/access";
import { Flash } from "../../flash";
import { clock, count, money, requireSession } from "../../lib";
import { addRegisterAction, closeSessionAction, openSessionAction, posCustomerAction, sellAction, setupPosAction, executeApprovalAction, reopenDraftAction, saveDraftAction, resumeDraftAction, discardDraftAction } from "../advanced-actions";
import { myDrafts } from "@/modules/pos/drafts";
import { settlementWords } from "@/modules/billing/settlement-words";
import { BASKET_ROWS, basketFrom } from "./basket";
import { SaleLines } from "./sale-lines";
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
      // Two separate rights (P2-PERM-01): selling on credit, and taking money for a debt. The sale checks both again.
      canCredit: Object.fromEntries(registers.map((g) => [g.id, can(ctx.access, "sale.credit", g.branchId)])),
      canCollect: Object.fromEntries(registers.map((g) => [g.id, can(ctx.access, "payment.collect", g.branchId)])),
      today: await orgToday(tx),
      // Customers who have purchase credit, for the suggestion on the sale form (PH2-COL-CREDIT-USE-05).
      credits: Object.fromEntries((await customersWithCredit(tx)).map((c) => [c.customerId, c.balance])),
      // Operations this person prepared and asked a manager to approve.
      requests: (await myRequests(tx, ctx)).filter((r) => r.state !== "used" && r.state !== "cancelled"),
      // Sales this person put aside to continue later. Not sales: nothing was recorded for them.
      drafts: registers.length ? await myDrafts(tx, ctx) : [],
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
              <label>كام جنيه موجود في درج الكاشير قبل أول بيعة؟<input name="openingCash" type="text" data-number="" inputMode="decimal" min={0} step="0.01" required placeholder="لو الدرج فاضي اكتب 0" /></label>
              <button>ابدأ البيع</button>
              <p className="muted small full">ده «فتح وردية»: بنسجّل الفلوس اللي في الدرج قبل ما تبدأ، علشان آخر اليوم تعرف الدرج مظبوط ولا لأ. المبلغ ده مش مبيعات ومش بيتحسب إيراد.</p>
            </form>
          ) : (
            <>
              <p className="small">من {clock(g.openSession.openedAt, d.tz)} · {count(g.openSession.count)} عملية · كاش {money(g.openSession.cashSales)} · كارت {money(g.openSession.cardSales)}{g.openSession.fromCustomerCredit > 0 ? ` · من رصيد العملاء ${money(g.openSession.fromCustomerCredit)}` : ""}{g.openSession.creditSales > 0 ? ` · آجل ${money(g.openSession.creditSales)}` : ""}{g.openSession.cashCollected + g.openSession.cardCollected > 0 ? ` · تحصيل من عملاء في الوردية ${money(g.openSession.cashCollected + g.openSession.cardCollected)}` : ""}</p>
              <form action={sellAction} className="stack sale-form">
                <input type="hidden" name="sessionId" value={g.openSession.id} />
                <input type="hidden" name="formKey" value={randomUUID()} />
                {b?.draft && (
                  <>
                    <input type="hidden" name="draftId" value={b.draft} />
                    <input type="hidden" name="draftRevision" value={b.rev} />
                    <p className="state pending" role="status" data-continuing-draft="">بتكمّل مسودة محفوظة. لسه مفيش بيع اتسجّل: البيع بيتسجّل لما تضغط «تأكيد البيع».</p>
                  </>
                )}
                {/* 1. the customer, when there is one */}
                <div className="sale-customer">
                  <label>العميل
                    <select name="customerId" defaultValue={b?.customer || (basket.session ? "" : basket.customer)}>
                      <option value="">من غير عميل (بيع عادي)</option>
                      {d.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </label>
                  {d.canAddCustomer && (
                    <details className="more-fields new-customer">
                      <summary>+ عميل جديد</summary>
                      <div className="field-grid">
                        <label>اسم العميل<input name="newCustomerName" maxLength={120} /></label>
                        <label>الموبايل (اختياري)<input name="newCustomerPhone" type="tel" dir="ltr" maxLength={30} /></label>
                      </div>
                      <button type="submit" formAction={posCustomerAction} formNoValidate className="secondary">ضيفه واختاره</button>
                      <p className="muted small">الأصناف اللي اخترتها بتفضل زي ما هي.</p>
                    </details>
                  )}
                </div>
                {/* 2. the items */}
                <SaleLines
                  items={d.items.map((it) => ({ id: it.id, name: it.name, price: it.salePrice, available: available(g.warehouseId, it.id) }))}
                  initial={b ? b.lines : []}
                  canDiscount={!!d.canDiscount[g.id]}
                  max={BASKET_ROWS}
                  taxNote={d.vat === "registered" ? "الإجمالي ده قبل ضريبة القيمة المضافة؛ الضريبة بتتحسب وتظهر في الإيصال." : null}
                  pay={{
                    canCredit: !!d.canCredit[g.id], canCollect: !!d.canCollect[g.id], today: d.today,
                    method: b?.method ?? "cash", paidNow: b?.paidNow ?? "", paidMethod: b?.paidMethod ?? "cash", dueDate: b?.dueDate ?? "",
                    credits: d.credits, useCredit: b?.useCredit ?? "",
                    discounts: Object.fromEntries(d.customers.filter((c) => c.discountBp > 0).map((c) => [c.id, c.discountBp])),
                  }}
                />
                {/* 3. how it was paid, and confirm */}
                <div className="sale-confirm">
                  <button className="primary big">تأكيد البيع</button>
                  <button type="submit" formAction={saveDraftAction} className="secondary" data-save-draft="">{b?.draft ? "احفظ التعديل على المسودة" : "احفظها مسودة وكمّل بعدين"}</button>
                </div>
                <p className="muted small">{d.canCredit[g.id] ? "كاش أو كارت: مدفوع بالكامل. آجل: الباقي بيتسجّل على العميل." : "البيع من هنا مدفوع بالكامل (كاش أو كارت)."} الدفع تسجيل داخلي: لفتة مابتسحبش من أي كارت. بعد التأكيد بيطلعلك الإيصال تطبعه.</p>
              </form>
              <form action={closeSessionAction} className="row">
                <input type="hidden" name="sessionId" value={g.openSession.id} />
                <label>عدّيت الدرج فيه كام؟<input name="countedCash" type="text" data-number="" inputMode="decimal" min={0} step="0.01" required /></label>
                <button className="secondary">اقفل الوردية</button>
              </form>
              <p className="muted small">المفروض في الدرج: {money(g.openSession.openingCash + g.openSession.cashSales + g.openSession.cashCollected - g.openSession.cashRefunds)}{g.openSession.cashRefunds > 0 ? ` (بعد ${money(g.openSession.cashRefunds)} اترد للعملاء)` : ""}</p>
            </>
          )}
        </section>
        );
      })}

      {d.drafts.length > 0 && (
        <section id="drafts" aria-labelledby="drafts-title">
          <h3 id="drafts-title">مسوداتي</h3>
          <p className="muted small">بيعة حفظتها علشان تكمّلها بعدين. المسودة مش بيع: مفيش رقم ولا قيد ولا بضاعة محجوزة، والسعر والمخزون بيتراجعوا وقت التأكيد. بتفضل متاحة 24 ساعة من آخر حفظ، وانت بس اللي بتشوفها.</p>
          {d.drafts.map((x) => (
            <div key={x.id} className="card request draft">
              <p>
                <strong>{x.summary.customerName ?? "من غير عميل"}</strong> · {money(x.summary.total)} · {x.summary.lines.map((l) => l.text).join("، ")}
                {x.registerName ? ` · ${x.registerName}` : ""} · اتحفظت {clock(x.savedAt, d.tz)}
              </p>
              <div className="row">
                <form action={resumeDraftAction}><input type="hidden" name="draftId" value={x.id} /><button className="primary">كمّلها</button></form>
                <form action={discardDraftAction}><input type="hidden" name="draftId" value={x.id} /><button className="ghost">امسحها</button></form>
              </div>
            </div>
          ))}
        </section>
      )}

      {d.requests.length > 0 && (
        <section id="requests" aria-labelledby="requests-title">
          <h3 id="requests-title">طلباتي لموافقة المدير</h3>
          <p className="muted small">عملية محتاجة موافقة مابتتسجّلش قبل الموافقة. بعد الموافقة انت اللي بتنفّذها من هنا، مرة واحدة.</p>
          {d.requests.map((r) => (
            <div key={r.id} className={`card request ${r.state}`}>
              <p>
                <strong>{r.summary.kind === "sale" ? "بيع" : "تحصيل"}</strong> · {r.summary.customerName ?? "من غير عميل"} · {money(r.summary.total)} ·
                المطلوب: {r.needs.map((n) => NEED_AR[n]).join(" + ")}
              </p>
              {r.state === "pending" && <p className="state pending">مستني موافقة المدير · العملية ماتسجّلتش (لحد {clock(r.expiresAt, d.tz)})</p>}
              {r.state === "approved" && (
                <form action={executeApprovalAction} className="row">
                  <input type="hidden" name="requestId" value={r.id} />
                  <span className="state posted">{r.decidedByName} وافق · صالحة لحد {clock(r.expiresAt, d.tz)}</span>
                  <button className="primary">{r.summary.kind === "sale" ? "نفّذ البيع دلوقتي" : "نفّذ التحصيل دلوقتي"}</button>
                </form>
              )}
              {r.state === "rejected" && <p className="state disabled">اترفض من {r.decidedByName}: {r.note} · مفيش حاجة اتسجّلت</p>}
              {r.state === "expired" && <p className="state disabled">الوقت خلص قبل ما يتنفّذ · مفيش حاجة اتسجّلت</p>}
              <form action={reopenDraftAction}>
                <input type="hidden" name="draftId" value={r.draftId} />
                <button className="ghost">{r.summary.kind === "sale" ? "افتحها في الفورم علشان تعدّلها" : "الغي الطلب"}</button>
              </form>
            </div>
          ))}
        </section>
      )}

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
                    <td>{s.customerName ?? "-"}</td><td>{s.settlement ? `آجل · ${settlementWords(s.total, s.settlement, money).text}` : s.method === "card" ? "كارت" : "كاش"}</td><td>{money(s.total)}</td>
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
