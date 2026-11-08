import { orgRoute } from "@/server/kernel/http";
import { transferStock } from "@/modules/inventory/service";

export const POST = orgRoute(async ({ tx, ctx, body }) => {
  await transferStock(tx, ctx, body as never);
  return { ok: true };
});
