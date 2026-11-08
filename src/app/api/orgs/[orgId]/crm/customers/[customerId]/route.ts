import { orgRoute } from "@/server/kernel/http";
import { customerTimeline } from "@/modules/crm/service";

/** Everything that happened with one customer, newest first. */
export const GET = orgRoute<{ orgId: string; customerId: string }>(async ({ tx, ctx, params }) => ({
  timeline: await customerTimeline(tx, ctx, params.customerId),
}));
