import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { moveOpportunity, STAGES } from "@/modules/crm/service";

const schema = z.object({ stage: z.enum(STAGES), reason: z.string().optional() });

export const POST = orgRoute<{ orgId: string; opportunityId: string }>(async ({ tx, ctx, params, body }) => {
  const d = schema.parse(body);
  await moveOpportunity(tx, ctx, params.opportunityId, d.stage, d.reason);
  return { ok: true };
});
