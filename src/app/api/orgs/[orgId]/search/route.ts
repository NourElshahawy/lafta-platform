import { orgRoute } from "@/server/kernel/http";
import { search } from "@/modules/search/service";

/** GET ?q=…&branchId=… Only records the member may read, in the branches they may see. */
export const GET = orgRoute(async ({ req, tx, ctx }) => {
  const u = req.nextUrl.searchParams;
  return { hits: await search(tx, ctx, { q: u.get("q") ?? "", branchId: u.get("branchId") || null }) };
});
