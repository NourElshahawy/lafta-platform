import { orgRoute } from "@/server/kernel/http";
import { transferStock } from "@/modules/inventory/service";

/** Moves stock between two warehouses. An `Idempotency-Key` header (or `idempotencyKey`) makes a retry return the first transfer. */
export const POST = orgRoute(async ({ tx, ctx, body, req }) => {
  const r = await transferStock(tx, ctx, { ...(body as object), idempotencyKey: req.headers.get("idempotency-key") ?? (body as { idempotencyKey?: string }).idempotencyKey } as never);
  return { ok: true, ...r };
});
