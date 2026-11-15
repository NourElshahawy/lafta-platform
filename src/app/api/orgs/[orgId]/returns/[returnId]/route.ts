import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import {
  approveReturn, cancelReturn, getReturn, postReturn, refundReturn, rejectReturn, setLineCondition, submitReturn,
} from "@/modules/returns/service";

type P = { orgId: string; returnId: string };

export const GET = orgRoute<P>(async ({ tx, ctx, params }) => getReturn(tx, ctx, params.returnId));

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("submit") }),
  z.object({ action: z.literal("approve"), note: z.string().max(500).default("") }),
  z.object({ action: z.literal("reject"), note: z.string().max(500) }),
  z.object({ action: z.literal("cancel") }),
  z.object({ action: z.literal("condition"), lineId: z.uuid(), condition: z.enum(["sellable", "inspect", "damaged"]) }),
  z.object({ action: z.literal("post") }),
  // A customer's refund goes back the way it was collected: `method` is for a supplier's return, and otherwise only checked.
  z.object({ action: z.literal("refund"), amount: z.number().int().positive(), method: z.enum(["cash", "card", "transfer"]).optional(), transferSent: z.boolean().default(false), transferRef: z.string().max(100).optional() }),
]);

export const POST = orgRoute<P>(async ({ req, tx, ctx, params, body }) => {
  const d = schema.parse(body);
  const id = params.returnId;
  switch (d.action) {
    case "submit": await submitReturn(tx, ctx, id); break;
    case "approve": await approveReturn(tx, ctx, id, d.note); break;
    case "reject": await rejectReturn(tx, ctx, id, d.note); break;
    case "cancel": await cancelReturn(tx, ctx, id); break;
    case "condition": await setLineCondition(tx, ctx, id, d.lineId, d.condition); break;
    case "post": return postReturn(tx, ctx, id);
    case "refund": return refundReturn(tx, ctx, id, { amount: d.amount, method: d.method, transferSent: d.transferSent, transferRef: d.transferRef, idempotencyKey: req.headers.get("idempotency-key") ?? undefined });
  }
  return { ok: true };
});
