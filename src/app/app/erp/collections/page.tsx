// Collections (ERP phase 2, slice B): who owes the shop, and recording what a customer pays,
// split over their invoices. Shown to whoever may collect; the page says so in place otherwise.
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { withOrg } from "@/server/kernel/db";
import { customerDebt, debtors, openDrawers, recentReceipts } from "@/modules/collections/service";
import { customersWithCredit } from "@/modules/collections/credit";
import { Flash } from "../../flash";
import { count, errorMessage, ifAllowed, money, requireSession } from "../../lib";
import { ErpNav } from "../erp-nav";
import { AllocationForm } from "./allocation-form";

const METHOD: Record<string, string> = { cash: "كاش", card: "كارت", transfer: "تحويل" };

export default async function CollectionsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; customer?: string; amount?: string; method?: string }> }) {
  const sp = await searchParams;
  const { user, org } = await requireSession();
  const d = await ifAllowed(withOrg(user.id, org.id, async (tx, ctx) => {
    const list = await debtors(tx, ctx); // 403 when the person may not collect anywhere
    let one = null, problem: string | null = null;
    if (sp.customer) {
      try {
        const debt = await customerDebt(tx, ctx, sp.customer);
        one = { ...debt, branches: await Promise.all(debt.branches.map(async (b) => ({ ...b, drawers: await openDrawers(tx, ctx, b.branchId) }))) };
      } catch (e) { problem = errorMessage(e); }
    }
    const tz = (await tx.query<{ timezone: string }>("SELECT timezone FROM organizations WHERE id = app_current_org()")).rows[0]!.timezone;
    return { list, one, problem, receipts: await recentReceipts(tx, ctx), tz, credits: await customersWithCredit(tx) };
  }));
  if (!d) return (<><ErpNav /><h2>التحصيل من العملاء</h2><p className="empty" data-denied="collections">مالكش صلاحية تحصيل الفلوس من العملاء. لو محتاجها اطلبها من صاحب الشركة.</p></>);
  const total = d.list.reduce((a, x) => a + x.due, 0);

  return (
    <>
      <ErpNav />
      <Flash ok={sp.ok} error={sp.error} />
      <h2>التحصيل من العملاء</h2>

      {d.problem && <p className="flash error">{d.problem}</p>}
      {d.one && (
        <section className="card collect" aria-labelledby="collect-title">
          <h3 id="collect-title">تحصيل من {d.one.customer.name}{d.one.customer.phone ? <span className="muted small"> · <bdi dir="ltr">{d.one.customer.phone}</bdi></span> : null}</h3>
          {d.one.credit > 0 && <p className="flash ok" role="status">للعميل رصيد مشتريات {money(d.one.credit)}. بيتستخدم في بيعة جديدة من الكاشير، مش بيتصرف كاش.</p>}
          {d.one.branches.length === 0 ? <p className="muted">العميل ده مفيش عليه حاجة دلوقتي.</p> : d.one.branches.map((b) => (
            <div key={b.branchId} className="stack">
              <p><strong>عليه {money(b.due)}</strong> في {count(b.invoices.length)} فاتورة{d.one!.branches.length > 1 ? ` · ${b.branchName}` : ""}.</p>
              <AllocationForm
                customerId={d.one!.customer.id} branchId={b.branchId} branchName={b.branchName} invoices={b.invoices} drawers={b.drawers}
                formKey={randomUUID()} initialAmount={(sp.amount ?? "").slice(0, 20)} initialMethod={sp.method ?? "cash"}
              />
            </div>
          ))}
          {d.one.branches.length > 1 && <p className="muted small">العميل عليه فواتير في أكتر من فرع: كل فرع بيتحصّل بإيصاله.</p>}
          <p><Link href="/app/erp/collections">كل العملاء اللي عليهم فلوس</Link></p>
        </section>
      )}

      <h3>العملاء اللي عليهم فلوس{d.list.length > 0 ? ` · الإجمالي ${money(total)}` : ""}</h3>
      {d.list.length === 0 ? <p className="empty">مفيش عميل عليه فلوس دلوقتي. البيع الآجل من الكاشير بيظهر هنا.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>العميل</th><th>عليه</th><th>فواتير مفتوحة</th><th>أقرب ميعاد</th><th></th></tr></thead>
            <tbody>
              {d.list.map((c) => (
                <tr key={c.customerId}>
                  <td>{c.name}{c.phone ? <span className="muted small"> · <bdi dir="ltr">{c.phone}</bdi></span> : null}</td>
                  <td><strong>{money(c.due)}</strong></td>
                  <td>{count(c.invoices)}</td>
                  <td><bdi dir="ltr">{c.earliestDue}</bdi></td>
                  <td><Link className="button secondary" href={`/app/erp/collections?customer=${c.customerId}`}>حصّل</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {d.credits.length > 0 && (
        <>
          <h3>عملاء ليهم رصيد مشتريات</h3>
          <p className="muted small">زيادة دفعوها ووافقوا تفضل عندهم. دي فلوس على المحل للعميل في شكل مشتريات، مش إيراد.</p>
          <ul className="list">{d.credits.map((c) => <li key={c.customerId}><strong>{c.name}</strong> · {money(c.balance)}</li>)}</ul>
        </>
      )}

      {d.receipts.length > 0 && (
        <>
          <h3>آخر التحصيلات</h3>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>الإيصال</th><th>الوقت</th><th>العميل</th><th>المبلغ</th><th>الطريقة</th><th></th></tr></thead>
              <tbody>
                {d.receipts.map((r) => (
                  <tr key={r.id}>
                    <td><bdi dir="ltr">{r.number}</bdi></td>
                    <td>{new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short", timeZone: d.tz }).format(new Date(r.receivedAt))}</td>
                    <td>{r.customerName}</td><td>{money(r.amount)}{r.reversed ? <span className="state disabled"> اتعكس</span> : null}</td><td>{METHOD[r.method] ?? r.method}</td>
                    <td><Link href={`/app/erp/collections/receipts/${r.id}`}>إيصال التحصيل</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
