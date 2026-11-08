import { orgRoute } from "@/server/kernel/http";
import { paySupplier } from "@/modules/purchasing/service";

export const POST = orgRoute<{ orgId: string; billId: string }>(async ({ req, tx, ctx, params, body }) => ({
  id: await paySupplier(tx, ctx, {
    ...(body as object),
    billId: params.billId,
    idempotencyKey: req.headers.get("idempotency-key") ?? undefined,
  } as never),
}));
