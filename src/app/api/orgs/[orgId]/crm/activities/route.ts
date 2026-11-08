import { orgRoute } from "@/server/kernel/http";
import { addActivity, listOpenActivities } from "@/modules/crm/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ activities: await listOpenActivities(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await addActivity(tx, ctx, body as never) }));
