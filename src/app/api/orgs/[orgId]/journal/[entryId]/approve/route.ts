import { orgRoute } from "@/server/kernel/http";
import { approveManualEntry } from "@/modules/ledger/service";

export const POST = orgRoute<{ orgId: string; entryId: string }>(async ({ tx, ctx, params }) => {
  await approveManualEntry(tx, ctx, params.entryId);
  return { ok: true };
});
