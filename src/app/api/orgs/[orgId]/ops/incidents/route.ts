import { orgRoute } from "@/server/kernel/http";
import { listIncidents, reportIncident } from "@/modules/operations/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ incidents: await listIncidents(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await reportIncident(tx, ctx, body as never) }));
