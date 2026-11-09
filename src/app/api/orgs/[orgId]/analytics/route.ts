import { orgRoute } from "@/server/kernel/http";
import { analyticsReport, latestNote } from "@/modules/analytics/service";

export const GET = orgRoute(async ({ tx, ctx, req }) => {
  const months = Math.min(24, Math.max(2, Number(req.nextUrl.searchParams.get("months")) || 6));
  return { report: await analyticsReport(tx, ctx, months), note: await latestNote(tx, ctx) };
});
