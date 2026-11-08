import { orgRoute } from "@/server/kernel/http";
import { createTemplate, listTemplates } from "@/modules/operations/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ templates: await listTemplates(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => createTemplate(tx, ctx, body as never));
