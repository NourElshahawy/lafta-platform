import { orgRoute } from "@/server/kernel/http";
import { getListing, marketSummary, saveListing } from "@/modules/marketplace/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ listing: await getListing(tx, ctx), summary: await marketSummary(tx, ctx) }));
/** Creates or updates this organization's marketplace listing. */
export const POST = orgRoute(async ({ tx, ctx, body }) => { await saveListing(tx, ctx, body as never); });
