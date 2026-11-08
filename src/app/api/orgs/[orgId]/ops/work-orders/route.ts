import { orgRoute } from "@/server/kernel/http";
import { createWorkOrder, listWorkOrders } from "@/modules/operations/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ workOrders: await listWorkOrders(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => createWorkOrder(tx, ctx, body as never));
