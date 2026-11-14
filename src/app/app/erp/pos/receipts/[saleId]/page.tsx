import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { getReceipt, saleDebt } from "@/modules/pos/service";
import { errorMessage, money, requireSession } from "../../../../lib";
import { PrintButton } from "../../../../print-button";
import { DocumentSheet } from "../../../document-sheet";
import { companyLogo } from "@/modules/orgs/service";
import { requestCollectionApprovalAction } from "../../../advanced-actions";

export default async function ReceiptPage({ params, searchParams }: { params: Promise<{ saleId: string }>; searchParams: Promise<{ ok?: string }> }) {
  const { saleId } = await params;
  const { ok } = await searchParams;
  const { user, org } = await requireSession();
  let doc;
  try {
    doc = await withOrg(user.id, org.id, async (tx, ctx) => {
      const receipt = await getReceipt(tx, ctx, saleId); // checks who may open this branch's sales
      return { ...receipt, logo: await companyLogo(tx), debt: await saleDebt(tx, saleId), canCollect: ctx.access.grants.has("payment.collect"), canSell: ctx.access.grants.has("pos.sell") };
    });
  } catch (e) {
    return <section className="card"><p>{errorMessage(e)}</p><Link href="/app/erp/pos">ارجع للكاشير</Link></section>;
  }
  return (
    <>
      {ok && <p className="flash ok no-print" role="status">{ok}</p>}
      <div className="row no-print">
        <Link className="button" href="/app/erp/pos">بيع جديد</Link><PrintButton />
        <Link href={`/app/erp/returns/new?kind=pos_sale&source=${doc.id}`}>اعمل مرتجع</Link>
      </div>
      {doc.debt && (
        <section className="card debt no-print" aria-label="حساب الفاتورة دلوقتي">
          <p>
            <strong>بيع آجل</strong> · فاتورة <bdi dir="ltr">{doc.debt.invoiceNumber}</bdi> ·
            الإجمالي {money(doc.debt.total)} · اتحصّل لحد دلوقتي {money(doc.debt.paid)} ·{" "}
            <strong>{doc.debt.due > 0 ? `الباقي على العميل ${money(doc.debt.due)}` : "اتسدّدت بالكامل"}</strong>
            {doc.debt.due > 0 && <> · {doc.debt.dueDate ? <>ميعاد السداد <bdi dir="ltr">{doc.debt.dueDate}</bdi></> : "من غير ميعاد سداد محدد"}</>}
          </p>
          <p className="muted small">اللي اتحصّل وقت البيع متسجّل كتحصيل مستقل، مش جزء من البيعة.</p>
          <p className="row">
            {doc.debt.due > 0 && doc.canCollect && <Link className="button secondary" href={`/app/erp/collections?customer=${doc.debt.customerId}`}>سجّل تحصيل من العميل</Link>}
            <Link href={`/app/erp/invoices/${doc.debt.invoiceId}`}>افتح الفاتورة وتحصيلاتها</Link>
          </p>
          {doc.debt.due > 0 && !doc.canCollect && doc.canSell && (
            <form action={requestCollectionApprovalAction} className="inline-form collect-request">
              <input type="hidden" name="saleId" value={doc.id} />
              <input type="hidden" name="invoiceId" value={doc.debt.invoiceId} />
              <label>العميل هيدفع كام؟ (جنيه)<input name="amount" type="text" data-number="" inputMode="decimal" min={0.01} max={doc.debt.due / 100} step="0.01" required /></label>
              <label>الطريقة<select name="method" defaultValue="cash"><option value="cash">كاش</option><option value="card">كارت (تسجيل بس)</option><option value="transfer">تحويل</option></select></label>
              <button className="secondary">اطلب موافقة المدير على التحصيل ده</button>
              <p className="muted small full">التحصيل مش من صلاحياتك: الطلب بيروح للمدير، ومفيش فلوس بتتسجّل قبل موافقته.</p>
            </form>
          )}
        </section>
      )}
      <DocumentSheet doc={doc.snapshot} rebuilt={doc.rebuilt} logo={doc.logo} />
    </>
  );
}
