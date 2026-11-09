import { orgRoute } from "@/server/kernel/http";
import { getInvoiceDocument } from "@/modules/billing/service";

/** The invoice as it was issued, with what has been paid so far. */
export const GET = orgRoute<{ orgId: string; invoiceId: string }>(async ({ tx, ctx, params }) => getInvoiceDocument(tx, ctx, params.invoiceId));
