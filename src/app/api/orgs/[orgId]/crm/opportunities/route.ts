import { orgRoute } from "@/server/kernel/http";
import { createOpportunity, listOpportunities } from "@/modules/crm/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ opportunities: await listOpportunities(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createOpportunity(tx, ctx, body as never) }));
