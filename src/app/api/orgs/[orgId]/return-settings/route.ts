import { orgRoute } from "@/server/kernel/http";
import { getReturnSettings, updateReturnSettings } from "@/modules/returns/service";

export const GET = orgRoute(async ({ tx }) => getReturnSettings(tx));
/** Needs org.manage. Switch posting on only after the accountant approved the return policy. */
export const POST = orgRoute(async ({ tx, ctx, body }) => updateReturnSettings(tx, ctx, body as never));
