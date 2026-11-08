import { orgRoute } from "@/server/kernel/http";
import { reorderAlerts, stockLevels } from "@/modules/inventory/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ levels: await stockLevels(tx, ctx), reorder: await reorderAlerts(tx, ctx) }));
