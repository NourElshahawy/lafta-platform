// In-app notifications. Something happens in one system (an online order, a
// message from the website, a serious incident) and the people who handle it
// get a notification. Each member sees only their own.
//
// Who gets one, and who may still read it, follows the member's effective
// access at that moment (roles, individual allows and denies, products that
// are switched off), never the role tables alone (D-ORG-016/017):
// - a member denied the permission in that branch gets nothing, even with a
//   company-wide role; a member allowed it individually does get it;
// - a notification is kept with the permission and branch it was sent for,
//   and is hidden again (list, unread count, API) as soon as the member no
//   longer holds that permission there. Nothing is deleted: it shows again if
//   the access comes back.
import type { Ctx, Tx } from "@/server/kernel/db";
import { accessForMembership, can, type Access } from "@/server/kernel/access";
import { isPermission, type Permission } from "@/server/kernel/permissions";

export interface NotifyInput {
  kind: string;
  permission: Permission;
  /** Only members who hold the permission for this branch (or company-wide). Null means any branch. */
  branchId?: string | null;
  title: string;
  body?: string;
  href?: string;
}

/** The permission behind notifications written before they stored one (migration 0026). */
const LEGACY_PERMISSION: Record<string, Permission> = {
  store_order: "store.manage", incident_serious: "ops.manage", lead_marketplace: "crm.manage", lead_website: "crm.manage", portal_ticket: "crm.manage",
};

function mayHave(access: Access, permission: Permission, branchId: string | null): boolean {
  return branchId ? can(access, permission, branchId) : access.grants.has(permission);
}

/** Works for members and for visitors (inside the organization they entered). Returns how many people got it. */
export async function notify(tx: Tx, n: NotifyInput): Promise<number> {
  const members = await tx.query<{ id: string }>("SELECT id FROM memberships WHERE org_id = app_current_org() AND status = 'active'");
  let sent = 0;
  for (const m of members.rows) {
    if (!mayHave(await accessForMembership(tx, m.id), n.permission, n.branchId ?? null)) continue;
    await tx.query(
      `INSERT INTO notifications (org_id, membership_id, kind, title, body, href, permission, branch_id)
       VALUES (app_current_org(), $1, $2, $3, $4, $5, $6, $7)`,
      [m.id, n.kind, n.title.slice(0, 200), (n.body ?? "").slice(0, 1000), n.href ?? "", n.permission, n.branchId ?? null],
    );
    sent++;
  }
  return sent;
}

export interface NotificationView { id: string; kind: string; title: string; body: string; href: string; createdAt: string; read: boolean }

interface Row { id: string; kind: string; title: string; body: string; href: string; created_at: Date; read_at: Date | null; permission: string | null; branch_id: string | null }

/** True while the member still holds what the notification was sent for. One with no known permission is not shown. */
function stillAllowed(access: Access, x: Pick<Row, "kind" | "permission" | "branch_id">): boolean {
  const permission = x.permission && isPermission(x.permission) ? x.permission : LEGACY_PERMISSION[x.kind];
  return !!permission && mayHave(access, permission, x.branch_id);
}

async function own(tx: Tx, ctx: Ctx, where: string, limit: number): Promise<Row[]> {
  const r = await tx.query<Row>(
    `SELECT id, kind, title, body, href, created_at, read_at, permission, branch_id FROM notifications
      WHERE membership_id = $1 ${where} ORDER BY created_at DESC LIMIT $2`,
    [ctx.access.membershipId, limit],
  );
  return r.rows.filter((x) => stillAllowed(ctx.access, x));
}

export async function listNotifications(tx: Tx, ctx: Ctx, limit = 50): Promise<NotificationView[]> {
  // Read more than asked, since some may be hidden by today's access.
  const rows = await own(tx, ctx, "", Math.min(500, limit * 4));
  return rows.slice(0, limit).map((x) => ({ id: x.id, kind: x.kind, title: x.title, body: x.body, href: x.href, createdAt: x.created_at.toISOString(), read: !!x.read_at }));
}

export async function unreadCount(tx: Tx, ctx: Ctx): Promise<number> {
  return (await own(tx, ctx, "AND read_at IS NULL", 500)).length;
}

/** Marks one notification (or all of this member's) as read. */
export async function markRead(tx: Tx, ctx: Ctx, id?: string): Promise<number> {
  const r = await tx.query(
    "UPDATE notifications SET read_at = now() WHERE membership_id = $1 AND read_at IS NULL AND ($2::uuid IS NULL OR id = $2)",
    [ctx.access.membershipId, id ?? null],
  );
  return r.rowCount ?? 0;
}
