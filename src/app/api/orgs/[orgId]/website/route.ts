import { orgRoute } from "@/server/kernel/http";
import { getSite, listPages, saveSite, siteSummary } from "@/modules/website/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ site: await getSite(tx, ctx), pages: await listPages(tx, ctx), summary: await siteSummary(tx, ctx) }));
/** Creates or updates the site. */
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await saveSite(tx, ctx, body as never) }));
