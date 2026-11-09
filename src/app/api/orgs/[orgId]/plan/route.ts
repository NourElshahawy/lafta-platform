import { orgRoute } from "@/server/kernel/http";
import { PLANS, planOverview } from "@/modules/plans/service";

/** The company's LAFTA plan, what it uses against the limits, and the plan catalog. */
export const GET = orgRoute(async ({ tx, ctx }) => ({ ...(await planOverview(tx, ctx)), plans: Object.values(PLANS) }));
