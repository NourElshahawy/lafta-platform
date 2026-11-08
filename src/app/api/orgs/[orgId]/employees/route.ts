import { orgRoute } from "@/server/kernel/http";
import { createEmployee, listEmployees } from "@/modules/payroll/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ employees: await listEmployees(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createEmployee(tx, ctx, body as never) }));
