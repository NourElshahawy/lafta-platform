import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { cancelManufacturingOrder, completeManufacturingOrder, startManufacturingOrder } from "@/modules/manufacturing/service";

const schema = z.object({ action: z.enum(["start", "complete", "cancel"]) }).loose();

/** {action: "start" | "cancel"} or {action: "complete", producedQty, scrapQty?}. */
export const POST = orgRoute<{ orgId: string; moId: string }>(async ({ tx, ctx, params, body }) => {
  const { action } = schema.parse(body);
  if (action === "start") return startManufacturingOrder(tx, ctx, params.moId);
  if (action === "complete") return completeManufacturingOrder(tx, ctx, params.moId, body as never);
  await cancelManufacturingOrder(tx, ctx, params.moId);
  return { ok: true };
});
