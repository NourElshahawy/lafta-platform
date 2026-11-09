import { orgRoute } from "@/server/kernel/http";
import { recordBankStatement } from "@/modules/treasury/service";

/** The balance on the bank statement for a day (journal.create). It does not change the ledger. */
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await recordBankStatement(tx, ctx, body as never) }));
