import { orgRoute } from "@/server/kernel/http";
import { changeItemPrice, itemPriceHistory } from "@/modules/inventory/service";

export const GET = orgRoute<{ orgId: string; itemId: string }>(async ({ tx, ctx, params }) => ({ history: await itemPriceHistory(tx, ctx, params.itemId) }));
export const POST = orgRoute<{ orgId: string; itemId: string }>(async ({ tx, ctx, params, body }) =>
  changeItemPrice(tx, ctx, { ...(body as { newPrice: number; reason: string }), itemId: params.itemId }),
);
