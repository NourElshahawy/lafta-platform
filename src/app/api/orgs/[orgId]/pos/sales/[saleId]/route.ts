import { orgRoute } from "@/server/kernel/http";
import { getReceipt } from "@/modules/pos/service";

/** The receipt as it was printed when the sale was made. */
export const GET = orgRoute<{ orgId: string; saleId: string }>(async ({ tx, ctx, params }) => getReceipt(tx, ctx, params.saleId));
