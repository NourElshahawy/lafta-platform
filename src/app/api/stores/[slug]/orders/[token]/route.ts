import { storeRoute } from "@/modules/store/route";
import { notFound } from "@/server/kernel/errors";
import { orderByToken } from "@/modules/store/service";

/** The order behind the private link the visitor got. */
export const GET = storeRoute<{ slug: string; token: string }>(async ({ tx, params }) => {
  const order = await orderByToken(tx, params.token);
  if (!order) throw notFound("order");
  const { id: _id, ...visible } = order;
  return { order: visible };
});
