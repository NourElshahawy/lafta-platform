import { orgRoute } from "@/server/kernel/http";
import { getFundsSettings, updateFundsSettings } from "@/modules/treasury/service";

export const GET = orgRoute(async ({ tx }) => getFundsSettings(tx));
/** Needs org.manage. Whether paying beyond the book balance is ever allowed is the accountant's decision. */
export const POST = orgRoute(async ({ tx, ctx, body }) => updateFundsSettings(tx, ctx, body as never));
