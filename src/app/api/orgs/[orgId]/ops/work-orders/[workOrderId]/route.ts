import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { requestPart, setWorkOrderStatus } from "@/modules/operations/service";

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), status: z.enum(["in_progress", "done", "cancelled"]), laborMinutes: z.number().optional(), notes: z.string().optional() }),
  z.object({ action: z.literal("request_part"), itemId: z.uuid(), warehouseId: z.uuid(), qty: z.number().int().positive() }),
]);

/** { action: "status", status } or { action: "request_part", itemId, warehouseId, qty } */
export const POST = orgRoute<{ orgId: string; workOrderId: string }>(async ({ tx, ctx, params, body }) => {
  const a = action.parse(body);
  if (a.action === "request_part") return { id: await requestPart(tx, ctx, params.workOrderId, a) };
  await setWorkOrderStatus(tx, ctx, params.workOrderId, a.status, { laborMinutes: a.laborMinutes, notes: a.notes });
  return { ok: true };
});
