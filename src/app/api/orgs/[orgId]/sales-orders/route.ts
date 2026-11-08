import { orgRoute } from "@/server/kernel/http";
import { createQuote, listSalesOrders } from "@/modules/sales/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ salesOrders: await listSalesOrders(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => createQuote(tx, ctx, body as never));
