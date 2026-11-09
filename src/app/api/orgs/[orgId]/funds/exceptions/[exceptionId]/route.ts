import { orgRoute } from "@/server/kernel/http";
import { reviewBalanceException } from "@/modules/treasury/service";

type P = { orgId: string; exceptionId: string };

/** { decision: "accepted" | "questioned", note? } — journal.approve, and not the person who paid. */
export const POST = orgRoute<P>(async ({ tx, ctx, params, body }) => {
  await reviewBalanceException(tx, ctx, params.exceptionId, body as never);
  return { ok: true };
});
