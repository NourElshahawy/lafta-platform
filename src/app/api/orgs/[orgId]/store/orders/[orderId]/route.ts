import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { cancelOrder, confirmOrder, markDelivered, shipOrder } from "@/modules/store/service";

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm") }),
  z.object({ action: z.literal("ship") }),
  z.object({ action: z.literal("deliver") }),
  z.object({ action: z.literal("cancel"), reason: z.string() }),
]);

/** { action: "confirm" | "ship" | "deliver" | "cancel", reason? } */
export const POST = orgRoute<{ orgId: string; orderId: string }>(async ({ tx, ctx, params, body }) => {
  const a = action.parse(body);
  if (a.action === "confirm") return confirmOrder(tx, ctx, params.orderId);
  if (a.action === "ship") { await shipOrder(tx, ctx, params.orderId); return { ok: true }; }
  if (a.action === "deliver") return markDelivered(tx, ctx, params.orderId);
  await cancelOrder(tx, ctx, params.orderId, a.reason);
  return { ok: true };
});
