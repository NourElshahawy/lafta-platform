import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { closeSession, sell } from "@/modules/pos/service";

const schema = z.object({ action: z.enum(["sell", "close"]) }).loose();

/** {action: "sell", method, lines, customerId?} (+ optional Idempotency-Key header) or {action: "close", countedCash}. */
export const POST = orgRoute<{ orgId: string; sessionId: string }>(async ({ req, tx, ctx, params, body }) => {
  const { action } = schema.parse(body);
  if (action === "close") return closeSession(tx, ctx, params.sessionId, z.object({ countedCash: z.number().int() }).parse(body).countedCash);
  return sell(tx, ctx, { ...(body as object), sessionId: params.sessionId, idempotencyKey: req.headers.get("idempotency-key") ?? undefined } as never);
});
