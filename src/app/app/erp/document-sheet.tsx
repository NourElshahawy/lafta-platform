// One printable page for a cashier receipt or a customer invoice, drawn from
// the copy kept when the document was issued.
import type { DocBrand, DocSnapshot } from "@/server/kernel/document";
import { count, money } from "../lib";

const METHOD: Record<string, string> = { cash: "كاش", card: "كارت", transfer: "تحويل", credit: "آجل (على حساب العميل)" };
const KIND: Record<DocSnapshot["kind"], string> = {
  pos_receipt: "إيصال بيع", invoice: "فاتورة", credit_note: "إشعار دائن (مرتجع من عميل)", debit_note: "إشعار مدين (مرتجع لمورد)",
};

/** A credit note that corrects an invoice without goods coming back says so in its title. */
const NOTE_KIND: Record<NonNullable<DocSnapshot["noteKind"]>, string> = {
  not_delivered: "إشعار دائن: إلغاء فاتورة صدرت بالغلط (البضاعة ماخرجتش من المحل)",
  value: "إشعار دائن: تصحيح قيمة فاتورة (من غير مرتجع بضاعة)",
};

const qty = (n: number) => (Number.isInteger(n) ? count(n) : new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 3 }).format(n));
const percent = (bp: number) => `${new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 2 }).format(bp / 100)}٪`;

/** Said on a document issued before each document kept its own logo: the logo shown is today's, not a record of the day it was issued. */
export function LegacyLogoNote() {
  return <p className="doc-note small" data-legacy-logo="">اللوجو المعروض هو لوجو المحل الحالي: المستند ده صدر قبل ما لفتة تحفظ مع كل مستند اللوجو اللي صدر بيه.</p>;
}

export function DocumentSheet({ doc, rebuilt, children, brand }: {
  doc: DocSnapshot; rebuilt: boolean; children?: React.ReactNode;
  /** The logo the document was issued with; or, for one issued before logos were kept with documents, today's logo (and the page says so). */
  brand?: DocBrand;
}) {
  const logo = brand?.logo ?? null;
  const when = new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short", timeZone: doc.timezone }).format(new Date(doc.issuedAt));
  return (
    <article className="doc-sheet">
      <header className="doc-head">
        <div className="doc-brand">
          {logo ? <img src={logo} alt="" className="doc-logo" /> : null}
          <h2>{doc.company.name}</h2>
          <p>{doc.branch.name}{doc.branch.address ? ` · ${doc.branch.address}` : ""}</p>
        </div>
        <div className="doc-meta">
          <strong>{doc.noteKind ? NOTE_KIND[doc.noteKind] : KIND[doc.kind]}</strong>
          <p>رقم <bdi dir="ltr">{doc.number}</bdi></p>
          <p>{when}</p>
        </div>
      </header>
      <dl className="doc-parties">
        {doc.customer && <><dt>العميل</dt><dd className="doc-customer"><strong>{doc.customer.name}</strong>{doc.customer.phone ? <span>موبايل: <bdi dir="ltr">{doc.customer.phone}</bdi></span> : null}</dd></>}
        {doc.register && <><dt>الكاشير</dt><dd>{doc.register}{doc.cashier ? ` · ${doc.cashier}` : ""}</dd></>}
        {doc.supplier && <><dt>المورد</dt><dd>{doc.supplier.name}</dd></>}
        {doc.source && <><dt>عن</dt><dd>{doc.sourceLabel ?? "أمر بيع"} <bdi dir="ltr">{doc.source}</bdi></dd></>}
        {doc.reason && <><dt>السبب</dt><dd>{doc.reason}</dd></>}
        {(doc.kind === "pos_receipt" || doc.kind === "invoice") && (
          <><dt>طريقة الدفع</dt><dd>{doc.method ? METHOD[doc.method] ?? doc.method : "آجل (على حساب العميل)"}</dd></>
        )}
      </dl>
      <div className="table-wrap"><table className="table doc-lines">
        <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الخصم</th><th>الضريبة</th><th>الإجمالي</th></tr></thead>
        <tbody>
          {doc.lines.map((l, i) => (
            <tr key={i}>
              <td>{l.description}{l.sku ? <span className="muted small"> · <bdi dir="ltr">{l.sku}</bdi></span> : null}</td>
              <td>{qty(l.qty)}{l.unit ? ` ${l.unit}` : ""}</td>
              <td>{money(l.unitPrice)}</td>
              <td>{l.discount ? money(l.discount) : "-"}</td>
              <td>{money(l.tax)} <span className="muted small">({percent(l.taxBp)})</span></td>
              <td>{money(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <dl className="doc-totals">
        <dt>قبل الضريبة</dt><dd>{money(doc.subtotal)}</dd>
        {doc.discount > 0 && <><dt>الخصم{doc.customerDiscountBp ? ` (منه خصم العميل الثابت ${percent(doc.customerDiscountBp)})` : ""}</dt><dd>- {money(doc.discount)}</dd></>}
        <dt>الضريبة</dt><dd>{money(doc.tax)}</dd>
        <dt><strong>الإجمالي</strong></dt><dd><strong>{money(doc.total)}</strong></dd>
        {doc.creditApplied ? (
          <>
            <dt>من رصيد مشتريات العميل</dt><dd>- {money(doc.creditApplied)}</dd>
            {!doc.credit && <><dt><strong>المدفوع {doc.method ? METHOD[doc.method] ?? doc.method : ""}</strong></dt><dd><strong>{money(doc.total - doc.creditApplied)}</strong></dd></>}
          </>
        ) : null}
        {doc.credit && (
          <>
            <dt>المدفوع وقت البيع</dt><dd>{doc.credit.paidAtIssue > 0 ? `${money(doc.credit.paidAtIssue)} (${METHOD[doc.credit.paidMethod ?? "cash"]})` : "مفيش"}</dd>
            <dt><strong>الباقي على العميل وقت البيع</strong></dt><dd><strong>{money(doc.credit.dueAtIssue)}</strong></dd>
            <dt>ميعاد السداد</dt><dd>{doc.credit.dueDate ? <bdi dir="ltr">{doc.credit.dueDate}</bdi> : "من غير ميعاد محدد"}</dd>
          </>
        )}
      </dl>
      {children}
      <p className="doc-note small">مستند داخلي من نظام لفتة للشركة، وليس فاتورة ضريبية إلكترونية رسمية.</p>
      {brand && !brand.asIssued && brand.logo && <LegacyLogoNote />}
      {rebuilt && (
        <p className="doc-note small">المستند ده اتعمل قبل ما لفتة تحفظ نسخة ثابتة من كل مستند. الكميات والأسعار والمبالغ من المستند الأصلي، والأسماء معروضة زي ما هي دلوقتي.</p>
      )}
    </article>
  );
}
