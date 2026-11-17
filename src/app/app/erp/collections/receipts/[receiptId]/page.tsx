// One collection receipt as it was recorded: the money, and the invoices it was split over.
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { randomUUID } from "node:crypto";
import { getReceiptRecord } from "@/modules/collections/service";
import { reverseReceiptAction } from "../../actions";
import { documentBrand } from "@/server/kernel/document";
import { LegacyLogoNote } from "../../../document-sheet";
import { errorMessage, money, requireSession } from "../../../../lib";
import { PrintButton } from "../../../../print-button";

const METHOD: Record<string, string> = { cash: "كاش", card: "كارت", transfer: "تحويل" };

export default async function CollectionReceiptPage({ params, searchParams }: { params: Promise<{ receiptId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { receiptId } = await params;
  const { ok, error } = await searchParams;
  const { user, org } = await requireSession();
  let r;
  try {
    r = await withOrg(user.id, org.id, async (tx, ctx) => ({ ...(await getReceiptRecord(tx, ctx, receiptId)), brand: await documentBrand(tx, "receipt", receiptId) }));
  } catch (e) {
    return <section className="card"><p>{errorMessage(e)}</p><Link href="/app/erp/collections">ارجع للتحصيل</Link></section>;
  }
  const when = new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short", timeZone: r.timezone }).format(new Date(r.receivedAt));
  return (
    <>
      {ok && <p className="flash ok no-print" role="status">{ok}</p>}
      {error && <p className="flash error no-print" role="alert">{error}</p>}
      <div className="row no-print">
        <Link className="button" href="/app/erp/collections">تحصيل تاني</Link><PrintButton />
        <Link href={`/app/erp/collections?customer=${r.customer.id}`}>حساب العميل</Link>
      </div>
      {r.canReverse && (
        <details className="card no-print reverse-receipt">
          <summary>الإيصال ده اتسجّل غلط؟ اعكسه</summary>
          <p className="muted small">العكس مش مسح: الإيصال بيفضل زي ما هو، وبيتسجّل عليه إشعار عكس برقمه وسببه واسمك. المبلغ بيرجع دين على العميل في نفس الفواتير، والفلوس بتخرج من نفس المكان اللي دخلت فيه. بيتعمل مرة واحدة.</p>
          <form action={reverseReceiptAction} className="inline-form">
            <input type="hidden" name="receiptId" value={r.id} />
            <input type="hidden" name="formKey" value={randomUUID()} />
            <label className="full">سبب العكس<input name="reason" required minLength={5} maxLength={500} placeholder="مثال: المبلغ اتكتب 500 بدل 50" /></label>
            <button className="secondary">اعكس الإيصال {money(r.amount)}</button>
          </form>
        </details>
      )}
      <article className="doc-sheet">
        {r.reversal && (
          <p className="doc-reversed" role="status" data-reversed="">
            <strong>الإيصال ده اتعكس</strong> بإشعار العكس <bdi dir="ltr">{r.reversal.number}</bdi> · {new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short", timeZone: r.timezone }).format(new Date(r.reversal.at))} · {r.reversal.by} · السبب: {r.reversal.reason}. مابقاش محسوب على الفواتير.
          </p>
        )}
        <header className="doc-head">
          <div className="doc-brand">{r.brand.logo ? <img src={r.brand.logo} alt="" className="doc-logo" /> : null}<h2>{r.company}</h2><p>{r.branchName}</p></div>
          <div className="doc-meta"><strong>إيصال تحصيل</strong><p>رقم <bdi dir="ltr">{r.number}</bdi></p><p>{when}</p></div>
        </header>
        <dl className="doc-parties">
          <dt>العميل</dt><dd className="doc-customer"><strong>{r.customer.name}</strong>{r.customer.phone ? <span>موبايل: <bdi dir="ltr">{r.customer.phone}</bdi></span> : null}</dd>
          <dt>استلم</dt><dd>{r.collector}</dd>
          <dt>طريقة الدفع</dt><dd>{METHOD[r.method] ?? r.method}</dd>
        </dl>
        <div className="table-wrap"><table className="table doc-lines">
          <thead><tr><th>الفاتورة</th><th>إجمالي الفاتورة</th><th>من الإيصال ده</th><th>المتسوّي عليها لحد دلوقتي (فلوس وإشعارات)</th><th>الباقي عليها</th></tr></thead>
          <tbody>
            {r.lines.map((l) => (
              <tr key={l.invoiceId}>
                <td><Link href={`/app/erp/invoices/${l.invoiceId}`}><bdi dir="ltr">{l.invoiceNumber}</bdi></Link></td>
                <td>{money(l.total)}</td><td><strong>{money(l.amount)}</strong></td><td>{money(l.paidNow)}</td>
                <td>{l.dueNow > 0 ? money(l.dueNow) : "اتسدّدت"}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <dl className="doc-totals">
          <dt><strong>المبلغ المستلم</strong></dt><dd><strong>{money(r.amount)}</strong></dd>
          {r.creditKept > 0 && (
            <>
              <dt>اتسدّد بيه فواتير</dt><dd>{money(r.amount - r.creditKept)}</dd>
              <dt><strong>رصيد مشتريات للعميل</strong></dt><dd><strong>{money(r.creditKept)}</strong></dd>
            </>
          )}
        </dl>
        {r.creditKept > 0 && <p className="doc-note small">{r.consentStatement}</p>}
        {r.creditNow > 0 && <p className="doc-note small no-print">رصيد مشتريات العميل دلوقتي: {money(r.creditNow)}.</p>}
        {r.changedFromSuggestion && <p className="doc-note small no-print">التوزيع ده اتغيّر باليد عن اقتراح النظام وقت التحصيل (متسجّل في سجل التغييرات).</p>}
        <p className="doc-note small">مستند داخلي من نظام لفتة للشركة، وليس مستندًا ضريبيًا إلكترونيًا رسميًا.</p>
        {!r.brand.asIssued && r.brand.logo && <LegacyLogoNote />}
      </article>
    </>
  );
}
