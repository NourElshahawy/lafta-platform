import { orgRoute } from "@/server/kernel/http";
import { createReturn, listReturns } from "@/modules/returns/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ returns: await listReturns(tx, ctx) }));
export const POST = orgRoute(async ({ req, tx, ctx, body }) =>
  createReturn(tx, ctx, { ...(body as unknown as Parameters<typeof createReturn>[2]), idempotencyKey: req.headers.get("idempotency-key") ?? (body as { idempotencyKey?: string }).idempotencyKey }),
);
