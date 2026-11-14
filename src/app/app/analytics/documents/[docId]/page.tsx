import Link from "next/link";
import { notFound } from "next/navigation";
import { withOrg, isUuid } from "@/server/kernel/db";
import { orgToday } from "@/server/kernel/numbers";
import { getDocument } from "@/modules/ai/documents";
import { readerKind } from "@/modules/ai/providers";
import { expenseAccounts, KIND_ACCOUNT } from "@/modules/expenses/service";
import { Flash } from "../../../flash";
import { money, requireSession } from "../../../lib";
import { discardDocumentAction, postDocumentAction, rereadDocumentAction } from "../../actions";
import { AnalyticsNav } from "../../analytics-nav";
import { STATUS_AR } from "../labels";

const pounds = (p: number | undefined) => (p ? String(p / 100) : "");

const ERROR_AR: Record<string, string> = {
  not_invoice: "الملف ده مش باين إنه فاتورة أو إيصال.",
  ai_unavailable: "خدمة الذكاء الاصطناعي مش متاحة دلوقتي.",
  ai_busy: "خدمة الذكاء الاصطناعي عليها ضغط، جرّب كمان دقيقة.",
  ai_unreadable: "الذكاء الاصطناعي ماعرفش يقرا الملف. جرّب صورة أوضح.",
  ai_refused: "الذكاء الاصطناعي رفض يقرا الملف ده.",
  ocr_unavailable: "مفيش برنامج قراءة متسطّب على السيرفر.",
  ocr_timeout: "قراءة الملف خدت وقت أطول من المسموح.",
  ocr_unreadable: "برنامج القراءة ماعرفش يطلّع كلام من الملف. جرّب صورة أوضح.",
  reader_crashed: "حصلت مشكلة في برنامج القراءة.",
};

const WARNING_AR: Record<string, string> = {
  no_total: "مالقيناش الإجمالي، اكتبه من الفاتورة.",
  no_date: "مالقيناش التاريخ، راجعه.",
  totals_mismatch: "المبلغ قبل الضريبة + الضريبة مش بيساوي الإجمالي المكتوب. راجع الأرقام.",
  lines_mismatch: "مجموع البنود مش بيساوي المبلغ قبل الضريبة. راجع الأرقام.",
  little_text: "الكلام اللي اتقرا من الملف قليل، غالبًا الصورة مش واضحة.",
};

type P = { params: Promise<{ docId: string }>; searchParams: Promise<{ ok?: string; error?: string }> };

export default async function DocumentPage({ params, searchParams }: P) {
  const { docId } = await params;
  if (!isUuid(docId)) notFound();
  const flash = await searchParams;
  const { user, org } = await requireSession();
  const reader = await readerKind();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    doc: await getDocument(tx, ctx, docId), accounts: await expenseAccounts(tx, ctx), today: await orgToday(tx),
  }));
  const { doc } = d;
  const r = doc.reading;
  const open = doc.status === "uploaded" || doc.status === "processing" || doc.status === "read" || doc.status === "failed";
  const fileUrl = `/app/erp/expenses/${doc.id}/file`;
  const suggested = r ? KIND_ACCOUNT[r.kind] : "5101";
  const account = d.accounts.some((a) => a.code === suggested) ? suggested : d.accounts[0]?.code;
  const date = r?.date && r.date <= d.today ? r.date : d.today;

  return (
    <>
      <AnalyticsNav />
      <p><Link href="/app/erp/expenses">← الفواتير</Link></p>
      <Flash {...flash} />
      <h2>{doc.fileName} <span className="badge">{STATUS_AR[doc.status]}</span></h2>
      {doc.error ? <p className="flash error">{ERROR_AR[doc.error] ?? "الملف ماتقراش."} اكتب البيانات بإيدك من الصورة.</p> : null}
      {r && open ? <p className="muted small">{doc.model?.startsWith("local:") ? "البيانات دي طلّعها برنامج قراءة مجاني على السيرفر" : "البيانات دي قراها الذكاء الاصطناعي"}. راجعها على الصورة وصلّح أي حاجة قبل ما تسجّل.</p> : null}
      {r?.warnings?.length && open ? <ul className="flash error">{r.warnings.map((w) => <li key={w}>{WARNING_AR[w] ?? w}</li>)}</ul> : null}
      {doc.status === "processing" ? <p className="muted small">الملف بيتقرا دلوقتي. حدّث الصفحة بعد شوية، أو اكتب البيانات بإيدك.</p> : null}
      <div className="doc-review">
        <div className="doc-preview">
          {doc.mediaType === "application/pdf"
            ? <iframe src={fileUrl} title={doc.fileName} />
            : <img src={fileUrl} alt={`صورة ${doc.fileName}`} />}
          <p className="small"><a href={fileUrl} target="_blank" rel="noreferrer">افتح الملف ↗</a></p>
          {r && r.lines.length > 0 ? (
            <table className="table">
              <thead><tr><th>البند</th><th>الكمية</th><th>الإجمالي</th></tr></thead>
              <tbody>{r.lines.map((l, i) => <tr key={i}><td>{l.description}</td><td>{l.qty}</td><td>{l.total ? money(l.total) : "—"}</td></tr>)}</tbody>
            </table>
          ) : null}
          {r?.notes ? <p className="muted small">{r.notes}</p> : null}
        </div>
        {open ? (
          <div>
            <form action={postDocumentAction} className="card">
              <input type="hidden" name="docId" value={doc.id} />
              <label>تاريخ الفاتورة<input type="date" name="date" required max={d.today} defaultValue={date} /></label>
              <label>المورد<input name="supplierName" required maxLength={120} defaultValue={r?.supplierName ?? ""} /></label>
              <label>رقم الفاتورة<input name="supplierRef" maxLength={60} defaultValue={r?.invoiceNumber ?? ""} dir="ltr" /></label>
              <label>نوع المصروف
                <select name="accountCode" defaultValue={account}>{d.accounts.map((a) => <option key={a.code} value={a.code}>{a.nameAr}</option>)}</select>
              </label>
              <label>المبلغ قبل الضريبة بالجنيه<input name="subtotal" type="text" data-number="" inputMode="decimal" min={0.01} step="0.01" required defaultValue={pounds(r?.subtotal || r?.total)} /></label>
              <label>ضريبة القيمة المضافة بالجنيه<input name="tax" type="text" data-number="" inputMode="decimal" min={0} step="0.01" defaultValue={pounds(r?.vat) || "0"} /></label>
              {r?.total ? <p className="muted small">الإجمالي المكتوب على الفاتورة: {money(r.total)}</p> : null}
              {r && r.currency !== "EGP" ? <p className="flash error">العملة على الفاتورة {r.currency}. حوّل المبالغ للجنيه قبل التسجيل.</p> : null}
              <label>اتدفع من<select name="paidFrom" defaultValue="cash"><option value="cash">الخزنة (كاش)</option><option value="bank">البنك</option></select></label>
              <label>ملاحظة<input name="description" maxLength={500} /></label>
              <button type="submit">البيانات صح، سجّل المصروف</button>
            </form>
            <div className="row" style={{ marginTop: 12 }}>
              {reader !== "manual" && doc.status !== "read" ? (
                <form action={rereadDocumentAction}><input type="hidden" name="docId" value={doc.id} /><button className="secondary" type="submit">{doc.status === "uploaded" ? "اقرا البيانات" : "جرّب تقرا تاني"}</button></form>
              ) : null}
              <form action={discardDocumentAction}><input type="hidden" name="docId" value={doc.id} /><button className="secondary" type="submit">شيل الملف ده</button></form>
            </div>
          </div>
        ) : (
          <div className="card">
            <p>{doc.status === "posted" ? "الفاتورة دي اتسجّلت كمصروف واتقيّدت في الحسابات." : "الملف ده اتشال ومش هيتسجّل."}</p>
          </div>
        )}
      </div>
    </>
  );
}
