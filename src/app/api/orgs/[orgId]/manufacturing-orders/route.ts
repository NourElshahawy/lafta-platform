import { orgRoute } from "@/server/kernel/http";
import { createManufacturingOrder, listManufacturingOrders } from "@/modules/manufacturing/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ orders: await listManufacturingOrders(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => createManufacturingOrder(tx, ctx, body as never));
