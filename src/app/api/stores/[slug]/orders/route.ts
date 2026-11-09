import { storeRoute } from "@/modules/store/route";
import { placeOrder } from "@/modules/store/service";
import { limitStoreOrder } from "@/server/kernel/rate-limit";

/** Places an order: {name, phone, address, city?, notes?, paymentMethod, lines: [{itemId, qty}]} + optional Idempotency-Key header. */
export const POST = storeRoute(
  async ({ req, tx, body }) =>
    placeOrder(tx, { ...(body as object), idempotencyKey: req.headers.get("idempotency-key") ?? undefined } as never),
  ({ req, params, body }) => limitStoreOrder(req.headers, params.slug, body.phone),
);
