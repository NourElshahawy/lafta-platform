import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { setIncidentStatus } from "@/modules/operations/service";

const input = z.object({ status: z.enum(["investigating", "resolved"]), resolution: z.string().optional() });

export const POST = orgRoute<{ orgId: string; incidentId: string }>(async ({ tx, ctx, params, body }) => {
  const d = input.parse(body);
  await setIncidentStatus(tx, ctx, params.incidentId, d.status, d.resolution);
  return { ok: true };
});
