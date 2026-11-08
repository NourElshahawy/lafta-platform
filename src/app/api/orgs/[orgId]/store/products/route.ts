import { orgRoute } from "@/server/kernel/http";
import { listStoreProducts, saveProduct } from "@/modules/store/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ products: await listStoreProducts(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => {
  await saveProduct(tx, ctx, body as never);
  return { ok: true };
});
