// One correction of an invoice (a cancellation or a reduction in value, without goods coming
// back) as it was issued: a credit note of its own, linked to the invoice.
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { documentBrand } from "@/server/kernel/document";
import { getAdjustment } from "@/modules/billing/adjustments";
import { errorMessage, money, requireSession } from "../../../../../lib";
import { PrintButton } from "../../../../../print-button";
import { DocumentSheet } from "../../../../document-sheet";
import { backPartText } from "../../../../back-parts";

export default async function AdjustmentPage({ params, searchParams }: { params: Promise<{ invoiceId: string; adjustmentId: string }>; searchParams: Promise<{ ok?: string }> }) {
  const { invoiceId, adjustmentId } = await params;
  const { ok } = await searchParams;
  const { user, org } = await requireSession();
  let a;
  try {
    a = await withOrg(user.id, org.id, async (tx, ctx) => ({ ...(await getAdjustment(tx, ctx, adjustmentId)), brand: await documentBrand(tx, "adjustment", adjustmentId) }));
  } catch (e) {
    return <section className="card"><p>{errorMessage(e)}</p><Link href={`/app/erp/invoices/${invoiceId}`}>ارجع للفاتورة</Link></section>;
  }
  return (
    <>
      {ok && <p className="flash ok no-print" role="status">{ok}</p>}
      <div className="row no-print">
        <Link href={`/app/erp/invoices/${a.invoiceId}`}>ارجع للفاتورة <bdi dir="ltr">{a.invoiceNumber}</bdi></Link>
        <PrintButton label="اطبع الإشعار أو احفظه PDF" />
      </div>
      <DocumentSheet doc={a.snapshot} rebuilt={false} brand={a.brand}>
        <section className="doc-payments">
          <dl className="settlement">
            <dt>اتخصم من الباقي على العميل في الفاتورة</dt><dd data-adjust="settled">{money(a.settled)}</dd>
            {a.back > 0 && <><dt>مستحق للعميل من اللي دفعه قبل كده</dt><dd data-adjust="back">{money(a.back)}</dd></>}
            <dt>البضاعة</dt>
            <dd data-adjust="goods">{a.kind === "not_delivered" ? `ماخرجتش من المحل: رجعت للمخزون بتكلفتها ${money(a.costRestored)}` : "عند العميل: المخزون ماتغيّرش"}</dd>
          </dl>
          {a.backParts.length > 0 && (
            <>
              <p className="small">اللي دفعه العميل رجع بنفس الطريقة اللي اتقبض بيها{a.backAs === "customer_credit" ? "، إلا اللي اختار العميل إنه يفضل رصيد مشتريات" : ""}:</p>
              <ul className="small" data-adjust="parts">{a.backParts.map((p, i) => <li key={i} data-back-as={p.backAs} data-paid-by={p.method ?? ""}>{backPartText(p)}</li>)}</ul>
              {a.transferRef && <p className="small" data-adjust="transfer-ref">مرجع التحويل: <bdi dir="ltr">{a.transferRef}</bdi></p>}
            </>
          )}
          {a.consentStatement && <p className="doc-note small">{a.consentStatement}</p>}
          <p className="small">سجّله: {a.by}</p>
        </section>
      </DocumentSheet>
    </>
  );
}
