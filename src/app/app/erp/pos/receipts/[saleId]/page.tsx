import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { getReceipt } from "@/modules/pos/service";
import { errorMessage, requireSession } from "../../../../lib";
import { PrintButton } from "../../../../print-button";
import { DocumentSheet } from "../../../document-sheet";

export default async function ReceiptPage({ params, searchParams }: { params: Promise<{ saleId: string }>; searchParams: Promise<{ ok?: string }> }) {
  const { saleId } = await params;
  const { ok } = await searchParams;
  const { user, org } = await requireSession();
  let doc;
  try {
    doc = await withOrg(user.id, org.id, (tx, ctx) => getReceipt(tx, ctx, saleId));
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
      <DocumentSheet doc={doc.snapshot} rebuilt={doc.rebuilt} />
    </>
  );
}
