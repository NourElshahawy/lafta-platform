import { orgRoute } from "@/server/kernel/http";
import { crmSummary } from "@/modules/crm/service";

export const GET = orgRoute(async ({ tx, ctx }) => crmSummary(tx, ctx));
