import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { getInvoiceDocument } from "@/modules/billing/service";
import { errorMessage, money, requireSession } from "../../../lib";
import { PrintButton } from "../../../print-button";
import { DocumentSheet } from "../../document-sheet";
import { SettlementLines } from "../../settlement-lines";
import { documentBrand } from "@/server/kernel/document";

const METHOD: Record<string, string> = { cash: "كاش", card: "كارت", transfer: "تحويل", customer_credit: "من رصيد مشتريات العميل (من غير فلوس)", return: "مرتجع (إشعار دائن، من غير فلوس)" };

export default async function InvoicePage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const { invoiceId } = await params;
  const { user, org } = await requireSession();
  let doc;
  try {
    doc = await withOrg(user.id, org.id, async (tx, ctx) => ({ ...(await getInvoiceDocument(tx, ctx, invoiceId)), brand: await documentBrand(tx, "invoice", invoiceId) }));
  } catch (e) {
    return <section className="card"><p>{errorMessage(e)}</p><Link href="/app/erp/sales">ارجع للمبيعات</Link></section>;
  }
  const due = doc.snapshot.total - doc.paid;
  const tz = doc.snapshot.timezone;
  return (
    <>
      <div className="row no-print">
        <Link href="/app/erp/sales">ارجع للمبيعات</Link><PrintButton />
        {doc.salesOrderId && <Link href={`/app/erp/returns/new?kind=sales_order&source=${doc.salesOrderId}`}>اعمل مرتجع</Link>}
      </div>
      <DocumentSheet doc={doc.snapshot} rebuilt={doc.rebuilt} brand={doc.brand}>
        <section className="doc-payments">
          <SettlementLines total={doc.snapshot.total} due={due} settlement={doc.settlement} />
          {due > 0 && <p className="no-print"><Link href={`/app/erp/collections?customer=${doc.customerId}`}>سجّل تحصيل من العميل</Link></p>}
          {doc.payments.length > 0 && (
            <ul className="small">
              {doc.payments.map((p, i) => (
                <li key={i}>{new Date(p.receivedAt).toLocaleDateString("ar-EG", { timeZone: tz })} · {METHOD[p.method] ?? p.method} · {money(p.amount)}</li>
              ))}
            </ul>
          )}
        </section>
      </DocumentSheet>
    </>
  );
}
