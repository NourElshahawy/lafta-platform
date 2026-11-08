import { orgRoute } from "@/server/kernel/http";
import { updatePayrollLine } from "@/modules/payroll/service";

/** {daysWorked, allowances, deductions, note?} while the payroll is a draft. */
export const POST = orgRoute<{ orgId: string; lineId: string }>(async ({ tx, ctx, params, body }) => {
  await updatePayrollLine(tx, ctx, params.lineId, body as never);
  return { ok: true };
});
