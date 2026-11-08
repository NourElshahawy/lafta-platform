import { orgRoute } from "@/server/kernel/http";
import { completeActivity } from "@/modules/crm/service";

/** Mark the follow-up as done. */
export const POST = orgRoute<{ orgId: string; activityId: string }>(async ({ tx, ctx, params }) => {
  await completeActivity(tx, ctx, params.activityId);
  return { ok: true };
});
