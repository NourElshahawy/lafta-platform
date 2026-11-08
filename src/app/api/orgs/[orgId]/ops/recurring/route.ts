import { orgRoute } from "@/server/kernel/http";
import { createRecurringRule, listRecurringRules } from "@/modules/operations/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ rules: await listRecurringRules(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createRecurringRule(tx, ctx, body as never) }));
