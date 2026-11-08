import { orgRoute } from "@/server/kernel/http";
import { listAudit } from "@/modules/orgs/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ entries: await listAudit(tx, ctx) }));
