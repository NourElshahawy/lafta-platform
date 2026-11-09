import { orgRoute } from "@/server/kernel/http";
import { disabledProducts, PRODUCT_KEYS, setProductEnabled } from "@/modules/products/activation";

/** Which products the company uses. */
export const GET = orgRoute(async ({ tx }) => {
  const off = await disabledProducts(tx);
  return { products: PRODUCT_KEYS.map((p) => ({ product: p, enabled: !off.has(p) })) };
});
/** { product, enabled }. Needs org.manage; audited; data is kept either way. */
export const POST = orgRoute(async ({ tx, ctx, body }) => setProductEnabled(tx, ctx, body as never));
