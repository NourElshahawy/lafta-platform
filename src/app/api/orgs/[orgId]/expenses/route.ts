import { orgRoute } from "@/server/kernel/http";
import { expenseAccounts, listExpenses, recordExpense } from "@/modules/expenses/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ expenses: await listExpenses(tx, ctx), accounts: await expenseAccounts(tx, ctx) }));
/** Records an expense paid in cash or from the bank. Amounts in piasters. */
export const POST = orgRoute(async ({ tx, ctx, body }) => recordExpense(tx, ctx, body as never));
