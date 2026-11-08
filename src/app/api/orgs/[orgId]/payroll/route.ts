import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { createPayrollRun, listPayrollRuns } from "@/modules/payroll/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ runs: await listPayrollRuns(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createPayrollRun(tx, ctx, z.object({ period: z.string() }).parse(body).period) }));
