import { orgRoute } from "@/server/kernel/http";
import { createLead, listLeads } from "@/modules/crm/service";

export const GET = orgRoute(async ({ tx, ctx, req }) => ({
  leads: await listLeads(tx, ctx, new URL(req.url).searchParams.get("status") === "all" ? "all" : "open"),
}));
export const POST = orgRoute(async ({ tx, ctx, body }) => createLead(tx, ctx, body as never));
