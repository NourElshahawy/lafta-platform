import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { approvePayrollRun, getPayrollRun, payPayrollRun } from "@/modules/payroll/service";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("pay"), method: z.enum(["cash", "transfer"]), overdrawReason: z.string().optional() }),
]);

export const GET = orgRoute<{ orgId: string; runId: string }>(async ({ tx, ctx, params }) => getPayrollRun(tx, ctx, params.runId));
export const POST = orgRoute<{ orgId: string; runId: string }>(async ({ tx, ctx, params, body }) => {
  const d = schema.parse(body);
  if (d.action === "approve") await approvePayrollRun(tx, ctx, params.runId);
  else await payPayrollRun(tx, ctx, params.runId, d.method, { overdrawReason: d.overdrawReason });
  return { ok: true };
});
