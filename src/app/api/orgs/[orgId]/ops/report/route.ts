import { orgRoute } from "@/server/kernel/http";
import { opsReport, opsSummary } from "@/modules/operations/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ summary: await opsSummary(tx, ctx), branches: await opsReport(tx, ctx) }));
