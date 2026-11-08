import { orgRoute } from "@/server/kernel/http";
import { listTickets, openTicket } from "@/modules/crm/service";

export const GET = orgRoute(async ({ tx, ctx, req }) => ({
  tickets: await listTickets(tx, ctx, { open: new URL(req.url).searchParams.get("status") !== "all" }),
}));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await openTicket(tx, ctx, body as never) }));
