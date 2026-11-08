import { orgRoute } from "@/server/kernel/http";
import { createSupplier, listSuppliers } from "@/modules/purchasing/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ suppliers: await listSuppliers(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createSupplier(tx, ctx, body as never) }));
