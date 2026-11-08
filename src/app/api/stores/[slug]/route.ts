import { storeRoute } from "@/modules/store/route";
import { publicCatalog } from "@/modules/store/service";

/** The published store and its products, for anyone. */
export const GET = storeRoute(async ({ tx, store }) => {
  const { orgId: _org, ...info } = store;
  return { store: info, products: await publicCatalog(tx) };
});
