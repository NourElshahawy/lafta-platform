import { orgRoute } from "@/server/kernel/http";
import { notFound } from "@/server/kernel/errors";
import { orgToday } from "@/server/kernel/numbers";
import { balanceSheet, incomeStatement, payables, receivables } from "@/modules/reports/service";

/** income-statement?from=&to=, balance-sheet?asOf=, receivables, payables */
export const GET = orgRoute<{ orgId: string; report: string }>(async ({ req, tx, ctx, params }) => {
  const q = new URL(req.url).searchParams;
  const today = await orgToday(tx);
  switch (params.report) {
    case "income-statement": return incomeStatement(tx, ctx, q.get("from") ?? today.slice(0, 8) + "01", q.get("to") ?? today);
    case "balance-sheet": return balanceSheet(tx, ctx, q.get("asOf") ?? today);
    case "receivables": return { rows: await receivables(tx, ctx) };
    case "payables": return { rows: await payables(tx, ctx) };
    default: throw notFound("report");
  }
});
