import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { notFound } from "@/server/kernel/errors";
import { assignTask, commentOnTask, listTasks, setTaskStatus, taskHistory } from "@/modules/operations/service";

type P = { orgId: string; taskId: string };

export const GET = orgRoute<P>(async ({ tx, ctx, params }) => {
  const task = (await listTasks(tx, ctx, { taskId: params.taskId }))[0];
  if (!task) throw notFound("task");
  return { task, history: await taskHistory(tx, ctx, params.taskId) };
});

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), status: z.enum(["todo", "in_progress", "done", "cancelled"]), note: z.string().optional() }),
  z.object({ action: z.literal("comment"), body: z.string() }),
  z.object({ action: z.literal("assign"), membershipId: z.uuid().nullable() }),
]);

/** { action: "status" | "comment" | "assign", ... } */
export const POST = orgRoute<P>(async ({ tx, ctx, params, body }) => {
  const a = action.parse(body);
  if (a.action === "status") await setTaskStatus(tx, ctx, params.taskId, a.status, a.note);
  else if (a.action === "comment") await commentOnTask(tx, ctx, params.taskId, a.body);
  else await assignTask(tx, ctx, params.taskId, a.membershipId);
  return { ok: true };
});
