import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { convertLead, loseLead, qualifyLead } from "@/modules/crm/service";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("qualify") }),
  z.object({ action: z.literal("lose"), reason: z.string() }),
  z.object({ action: z.literal("convert"), opportunity: z.object({ title: z.string(), value: z.number().int().min(0) }).optional() }),
]);

export const POST = orgRoute<{ orgId: string; leadId: string }>(async ({ tx, ctx, params, body }) => {
  const d = schema.parse(body);
  if (d.action === "qualify") await qualifyLead(tx, ctx, params.leadId);
  else if (d.action === "lose") await loseLead(tx, ctx, params.leadId, d.reason);
  else return convertLead(tx, ctx, params.leadId, d.opportunity);
  return { ok: true };
});
