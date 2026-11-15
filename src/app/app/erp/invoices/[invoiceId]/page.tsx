import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { randomUUID } from "node:crypto";
import { getInvoiceDocument } from "@/modules/billing/service";
import { invoiceAdjustments, refundSources, type RefundSource } from "@/modules/billing/adjustments";
import { backPartsText } from "../../back-parts";
import { adjustInvoiceAction } from "../../collections/actions";
import { errorMessage, money, requireSession } from "../../../lib";
import { PrintButton } from "../../../print-button";
import { DocumentSheet } from "../../document-sheet";
import { SettlementLines } from "../../settlement-lines";
import { documentBrand } from "@/server/kernel/document";

const METHOD: Record<string, string> = {
  cash: "كاش", card: "كارت", transfer: "تحويل", customer_credit: "من رصيد مشتريات العميل (من غير فلوس)",
  return: "مرتجع (إشعار دائن، من غير فلوس)", adjustment: "إلغاء أو تصحيح قيمة (إشعار دائن، من غير فلوس)",
};

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ invoiceId: string }>; searchParams: Promise<{ error?: string }> }) {
  const { invoiceId } = await params;
  const { error } = await searchParams;
  const { user, org } = await requireSession();
  let doc;
  try {
    doc = await withOrg(user.id, org.id, async (tx, ctx) => ({ ...(await getInvoiceDocument(tx, ctx, invoiceId)), brand: await documentBrand(tx, "invoice", invoiceId), adj: await invoiceAdjustments(tx, ctx, invoiceId), sources: await refundSources(tx, ctx, invoiceId) }));
  } catch (e) {
    return <section className="card"><p>{errorMessage(e)}</p><Link href="/app/erp/sales">ارجع للمبيعات</Link></section>;
  }
  const due = doc.snapshot.total - doc.paid;
  const tz = doc.snapshot.timezone;
  const adj = doc.adj;
  // What the customer paid on this invoice that has not gone back: a correction above what is
  // still owed gives it back, newest first, each part the way it came in.
  const paidMoney = doc.sources.reduce((a, s) => a + s.left, 0);
  return (
    <>
      {error && <p className="flash error no-print" role="alert">{error}</p>}
      <div className="row no-print">
        <Link href="/app/erp/sales">ارجع للمبيعات</Link><PrintButton />
        {doc.salesOrderId && <Link href={`/app/erp/returns/new?kind=sales_order&source=${doc.salesOrderId}`}>اعمل مرتجع</Link>}
      </div>
      {adj.canAdjust && adj.blockedBy === null && (
        <details className="card no-print adjust-invoice">
          <summary>الفاتورة دي فيها غلط؟ الغيها أو صحّح قيمتها</summary>
          <p className="muted small">الفاتورة الصادرة مابتتعدّلش ومابتتمسحش: بيتسجّل عليها إشعار دائن برقمه وسببه واسمك. اختار اللي حصل فعلًا للبضاعة، لأن ده اللي بيحدد المخزون. لو العميل هيرجّع بضاعة: اعمل مرتجع، مش من هنا.</p>
          {adj.list.length === 0 && (
            <form action={adjustInvoiceAction} className="inline-form adjust-cancel">
              <input type="hidden" name="invoiceId" value={doc.id} />
              <input type="hidden" name="kind" value="not_delivered" />
              <input type="hidden" name="formKey" value={randomUUID()} />
              <h4 className="full">الفاتورة صدرت بالغلط والبضاعة ماخرجتش من المحل</h4>
              <p className="muted small full">بتتلغي الفاتورة كلها ({money(doc.snapshot.total)}) والبضاعة بترجع للمخزون بنفس تكلفتها.</p>
              <label className="row full"><input type="checkbox" name="goodsInShop" required /> أؤكد إن البضاعة موجودة في المحل وماتسلّمتش للعميل</label>
              <label className="full">سبب الإلغاء<input name="reason" required minLength={5} maxLength={500} placeholder="مثال: الفاتورة اتعملت مرتين لنفس الطلب" /></label>
              {paidMoney > 0 && <BackChoice amount={paidMoney} sources={doc.sources} />}
              <button className="secondary">الغي الفاتورة</button>
            </form>
          )}
          <form action={adjustInvoiceAction} className="inline-form adjust-value">
            <input type="hidden" name="invoiceId" value={doc.id} />
            <input type="hidden" name="kind" value="value" />
            <input type="hidden" name="formKey" value={randomUUID()} />
            <h4 className="full">المبلغ غلط والبضاعة عند العميل (تصحيح قيمة)</h4>
            <p className="muted small full">الفاتورة بتقل بالمبلغ اللي تكتبه. المخزون وتكلفة المبيعات مابيتغيّروش: مفيش بضاعة رجعت. باقي من قيمة الفاتورة للتصحيح: {money(adj.remaining)}.</p>
            <label>المبلغ اللي هيتخصم من الفاتورة (جنيه، شامل الضريبة)<input name="amount" type="text" data-number="" inputMode="decimal" min={0.01} max={adj.remaining / 100} step="0.01" required /></label>
            <label className="full">سبب التصحيح<input name="reason" required minLength={5} maxLength={500} placeholder="مثال: السعر اتكتب أعلى من المتفق عليه" /></label>
            {paidMoney > 0 && <BackChoice amount={null} sources={doc.sources} />}
            <button className="secondary">صحّح قيمة الفاتورة</button>
          </form>
        </details>
      )}
      {adj.canAdjust && adj.blockedBy !== null && adj.blockedBy !== "cancelled" && adj.blockedBy !== "nothing_left" && (
        <p className="muted small no-print">{adj.blockedBy === "returns"
          ? "البيعة دي عليها مرتجع: البضاعة اللي رجعت بتتعالج من المرتجع، والإلغاء أو تصحيح القيمة من هنا مقفول."
          : "الإلغاء وتصحيح القيمة من غير مرتجع متاحين لفاتورة البيع الآجل من الكاشير بس. فواتير أوامر البيع والحجوزات لسه مش مدعومة."}</p>
      )}
      <DocumentSheet doc={doc.snapshot} rebuilt={doc.rebuilt} brand={doc.brand}>
        {adj.cancelled && <p className="doc-reversed" role="status" data-cancelled=""><strong>الفاتورة دي اتلغت</strong> بإشعار دائن: صدرت بالغلط والبضاعة ماخرجتش من المحل. الفاتورة نفسها محفوظة زي ما صدرت.</p>}
        <section className="doc-payments">
          <SettlementLines total={doc.snapshot.total} due={due} settlement={doc.settlement} />
          {due > 0 && <p className="no-print"><Link href={`/app/erp/collections?customer=${doc.customerId}`}>سجّل تحصيل من العميل</Link></p>}
          {doc.payments.length > 0 && (
            <ul className="small">
              {doc.payments.map((p, i) => (
                <li key={i} className={p.reversed ? "muted" : undefined}>{new Date(p.receivedAt).toLocaleDateString("ar-EG", { timeZone: tz })} · {METHOD[p.method] ?? p.method} · {money(p.amount)}{p.reversed ? " · التحصيل ده اتعكس ومش محسوب" : ""}</li>
              ))}
            </ul>
          )}
          {adj.list.length > 0 && (
            <>
              <h4>إشعارات دائنة على الفاتورة من غير مرتجع بضاعة</h4>
              <ul className="small">
                {adj.list.map((a) => (
                  <li key={a.id}>
                    <Link href={`/app/erp/invoices/${doc.id}/adjustments/${a.id}`}><bdi dir="ltr">{a.number}</bdi></Link> · {a.kind === "not_delivered" ? "إلغاء: البضاعة ماخرجتش ورجعت للمخزون" : "تصحيح قيمة: المخزون ماتغيّرش"} · {money(a.total)}
                    {a.back > 0 ? ` · منهم ${money(a.back)} من اللي دفعه العميل: ${backPartsText(a.backParts)}` : ""} · {a.by} · {a.reason}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </DocumentSheet>
    </>
  );
}

/**
 * Money the customer already paid for what is being corrected goes back in the same step, the
 * way it came in (second review, P2-R3-01). The server breaks the amount down by the invoice's
 * own payment rows, newest first, and refuses the whole correction when a part cannot go back
 * that way. Nobody picks another way here; the one other form is the customer's own choice to
 * keep the amount as purchase credit.
 */
const SOURCE_AR: Record<RefundSource["way"], (s: RefundSource) => string> = {
  cash: (s) => `كاش اتحط في درج «${s.till ?? "الكاشير"}»: بيرجع كاش من نفس الدرج (لازم ورديته مفتوحة وفيه المبلغ)`,
  transfer: () => "تحويل بنكي: بيرجع بتحويل. النظام مابيحوّلش فلوس: حوّل للعميل من البنك الأول، وبعدين أكّد تحت",
  customer_credit: () => "من رصيد مشتريات العميل: بيرجع رصيد مشتريات",
  provider: () => "كارت: رد الكارت بيتم من مزوّد الدفع، وده مش متاح من هنا. أي تصحيح يرجّع من المبلغ ده هيترفض كله، إلا لو العميل اختار إنه يفضل رصيد مشتريات",
  no_till: () => "كاش اتقبض برّه درج الكاشير: مالوش درج يرجع منه. أي تصحيح يرجّع من المبلغ ده هيترفض كله، إلا لو العميل اختار إنه يفضل رصيد مشتريات",
};

function BackChoice({ amount, sources }: { amount: number | null; sources: RefundSource[] }) {
  const anyTransfer = sources.some((s) => s.way === "transfer");
  return (
    <fieldset className="full back-choice">
      <legend>{amount !== null ? `العميل دفع ${money(amount)} على الفاتورة دي: هيرجعوله بنفس الطريقة اللي دفع بيها` : "لو التصحيح أكبر من الباقي على العميل، الزيادة اللي دفعها بترجعله بنفس الطريقة اللي دفع بيها (الأحدث أولًا)"}</legend>
      <ul className="small back-sources">
        {sources.map((s, i) => <li key={i} data-way={s.way}>{money(s.left)} · {SOURCE_AR[s.way](s)}</li>)}
      </ul>
      <label className="row"><input type="radio" name="backAs" value="original" defaultChecked /> يرجع بنفس الطريقة اللي اتدفع بيها</label>
      {anyTransfer && <label className="row"><input type="checkbox" name="transferSent" /> أؤكد إني حوّلت للعميل من البنك المبلغ اللي كان دافعه بتحويل (لو التصحيح هيرجّع منه)</label>}
      <label className="row"><input type="radio" name="backAs" value="customer_credit" /> العميل اختار إن المبلغ يفضل رصيد مشتريات عنده (مفيش فلوس بتخرج)</label>
      <label className="row"><input type="checkbox" name="customerAgreed" /> العميل موافق إنه يفضل رصيد مشتريات، وده اختياره (حقه يستلم المبلغ)</label>
    </fieldset>
  );
}
