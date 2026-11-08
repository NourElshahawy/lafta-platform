import { orgRoute } from "@/server/kernel/http";
import { createService, listServices } from "@/modules/catalog/service";

export const GET = orgRoute(async ({ tx }) => ({ services: await listServices(tx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createService(tx, ctx, body as never) }));
