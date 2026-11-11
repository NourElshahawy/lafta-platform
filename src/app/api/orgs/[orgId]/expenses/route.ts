import { orgRoute } from "@/server/kernel/http";
import { expenseAccounts, listExpenses, recordExpense } from "@/modules/expenses/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ expenses: await listExpenses(tx, ctx), accounts: await expenseAccounts(tx, ctx) }));
/** Records an expense paid in cash or from the bank. Amounts in piasters. */
/** An `Idempotency-Key` header (or `idempotencyKey`) makes a retry return the first expense instead of recording a second one. */
export const POST = orgRoute(async ({ tx, ctx, body, req }) => recordExpense(tx, ctx, { ...(body as object), idempotencyKey: req.headers.get("idempotency-key") ?? (body as { idempotencyKey?: string }).idempotencyKey } as never));
