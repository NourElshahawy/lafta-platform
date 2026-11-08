import { orgRoute } from "@/server/kernel/http";
import { createItem, listItems } from "@/modules/inventory/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ items: await listItems(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createItem(tx, ctx, body as never) }));
