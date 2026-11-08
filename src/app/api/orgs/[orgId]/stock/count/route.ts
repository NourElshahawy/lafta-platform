import { orgRoute } from "@/server/kernel/http";
import { countStock } from "@/modules/inventory/service";

export const POST = orgRoute(async ({ tx, ctx, body }) => countStock(tx, ctx, body as never));
