import { orgRoute } from "@/server/kernel/http";
import { orgToday } from "@/server/kernel/numbers";
import { createTask, generateRecurringTasks, listTasks } from "@/modules/operations/service";

export const GET = orgRoute(async ({ tx, ctx }) => {
  await generateRecurringTasks(tx, ctx, await orgToday(tx));
  return { tasks: await listTasks(tx, ctx, { open: true }) };
});
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createTask(tx, ctx, body as never) }));
