import { orgRoute } from "@/server/kernel/http";
import { todaySummary } from "@/modules/dashboard/service";

export const GET = orgRoute(async ({ tx, ctx }) => todaySummary(tx, ctx));
