import { orgRoute } from "@/server/kernel/http";
import { createWarehouse, listWarehouses } from "@/modules/inventory/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ warehouses: await listWarehouses(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createWarehouse(tx, ctx, body as never) }));
