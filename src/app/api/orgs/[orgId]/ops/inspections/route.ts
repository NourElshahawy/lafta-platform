import { orgRoute } from "@/server/kernel/http";
import { listInspections, startInspection } from "@/modules/operations/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ inspections: await listInspections(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await startInspection(tx, ctx, body as never) }));
