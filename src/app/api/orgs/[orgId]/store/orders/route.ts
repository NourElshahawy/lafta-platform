import { orgRoute } from "@/server/kernel/http";
import { listOrders, type OrderStatus } from "@/modules/store/service";

const STATUSES = ["placed", "confirmed", "shipped", "delivered", "cancelled"];

export const GET = orgRoute(async ({ tx, ctx, req }) => {
  const s = new URL(req.url).searchParams.get("status");
  return { orders: await listOrders(tx, ctx, s && STATUSES.includes(s) ? (s as OrderStatus) : undefined) };
});
