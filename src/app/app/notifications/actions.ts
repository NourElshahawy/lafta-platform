"use server";

// Opening a notification marks it read and goes to the screen it is about.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { markRead } from "@/modules/notifications/service";
import { requireSession } from "../lib";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function openNotificationAction(f: FormData) {
  const { user, org } = await requireSession();
  const id = String(f.get("id") ?? "");
  if (!UUID.test(id)) redirect("/app/notifications");
  const href = await withOrg(user.id, org.id, async (tx, ctx) => {
    await markRead(tx, ctx, id);
    const r = await tx.query<{ href: string }>("SELECT href FROM notifications WHERE id = $1 AND membership_id = $2", [id, ctx.access.membershipId]);
    return r.rows[0]?.href ?? "";
  });
  revalidatePath("/app", "layout"); // the bell in the header shows the unread count
  // The link is checked by the database to start with /app.
  redirect(href.startsWith("/app") ? href : "/app/notifications");
}

export async function markAllReadAction() {
  const { user, org } = await requireSession();
  await withOrg(user.id, org.id, (tx, ctx) => markRead(tx, ctx));
  revalidatePath("/app", "layout");
  redirect("/app/notifications");
}
