import { orgRoute } from "@/server/kernel/http";
import { recordPayment } from "@/modules/billing/service";

export const POST = orgRoute(async ({ tx, ctx, body, req }) =>
  recordPayment(tx, ctx, { ...(body as object), idempotencyKey: req.headers.get("idempotency-key") ?? undefined } as never),
);
