import { orgRoute } from "@/server/kernel/http";
import { listNotifications, markRead, unreadCount } from "@/modules/notifications/service";
import { isUuid } from "@/server/kernel/db";
import { invalid } from "@/server/kernel/errors";

/** The signed-in member's own notifications. */
export const GET = orgRoute(async ({ tx, ctx }) => ({ notifications: await listNotifications(tx, ctx), unread: await unreadCount(tx, ctx) }));
/** Marks one notification read ({ id }) or all of them ({}). */
export const POST = orgRoute(async ({ tx, ctx, body }) => {
  const id = body.id === undefined ? undefined : String(body.id);
  if (id !== undefined && !isUuid(id)) throw invalid("id must be a notification id");
  return { marked: await markRead(tx, ctx, id) };
});
