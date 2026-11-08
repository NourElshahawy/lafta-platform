import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { setTicketStatus } from "@/modules/crm/service";

const schema = z.object({ status: z.enum(["in_progress", "resolved", "closed"]), resolution: z.string().optional() });

export const POST = orgRoute<{ orgId: string; ticketId: string }>(async ({ tx, ctx, params, body }) => {
  const d = schema.parse(body);
  await setTicketStatus(tx, ctx, params.ticketId, d.status, d.resolution);
  return { ok: true };
});
