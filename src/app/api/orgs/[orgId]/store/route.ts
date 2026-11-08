import { orgRoute } from "@/server/kernel/http";
import { getStore, saveStore, storeSummary } from "@/modules/store/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ store: await getStore(tx, ctx), summary: await storeSummary(tx, ctx) }));
/** Creates or updates the store. */
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await saveStore(tx, ctx, body as never) }));
