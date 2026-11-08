import { orgRoute } from "@/server/kernel/http";
import { createManualEntry, listEntries } from "@/modules/ledger/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ entries: await listEntries(tx, ctx) }));
/** A manual entry, saved as a draft until someone else approves it. */
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createManualEntry(tx, ctx, body as never) }));
