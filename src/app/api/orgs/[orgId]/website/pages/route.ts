import { orgRoute } from "@/server/kernel/http";
import { createPage, listPages } from "@/modules/website/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ pages: await listPages(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createPage(tx, ctx, body as never) }));
