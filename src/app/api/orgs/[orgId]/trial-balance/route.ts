import { orgRoute } from "@/server/kernel/http";
import { trialBalance } from "@/modules/ledger/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ accounts: await trialBalance(tx, ctx) }));
