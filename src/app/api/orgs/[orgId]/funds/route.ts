import { orgRoute } from "@/server/kernel/http";
import { fundsOverview, listBalanceExceptions } from "@/modules/treasury/service";

/** Book cash and bank balances, the latest real bank balance and its difference, and the overdraft exceptions. Needs journal.view. */
export const GET = orgRoute(async ({ tx, ctx }) => ({
  ...(await fundsOverview(tx, ctx)),
  exceptions: await listBalanceExceptions(tx, ctx),
}));
