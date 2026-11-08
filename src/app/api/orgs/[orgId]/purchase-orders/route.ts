import { orgRoute } from "@/server/kernel/http";
import { createPurchaseOrder, listPurchaseOrders } from "@/modules/purchasing/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ purchaseOrders: await listPurchaseOrders(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => createPurchaseOrder(tx, ctx, body as never));
