// In-app notifications. Something happens in one system (an online order, a
// message from the website, a serious incident) and the people who handle it
// get a notification: every active member holding the permission, for the
// whole company or for that branch. Each member sees only their own.
import type { Ctx, Tx } from "@/server/kernel/db";
import type { Permission } from "@/server/kernel/permissions";

export interface NotifyInput {
  kind: string;
  permission: Permission;
  /** Only members who hold the permission for this branch (or company-wide). Null means any branch. */
  branchId?: string | null;
  title: string;
  body?: string;
  href?: string;
}

/** Works for members and for visitors (inside the organization they entered). Returns how many people got it. */
export async function notify(tx: Tx, n: NotifyInput): Promise<number> {
  const r = await tx.query(
    `INSERT INTO notifications (org_id, membership_id, kind, title, body, href)
     SELECT DISTINCT m.org_id, m.id, $1, $2, $3, $4
       FROM memberships m
       JOIN role_assignments ra ON ra.membership_id = m.id
       JOIN role_permissions rp ON rp.role_id = ra.role_id
      WHERE m.org_id = app_current_org() AND m.status = 'active' AND rp.permission = $5
        AND ($6::uuid IS NULL OR ra.branch_id IS NULL OR ra.branch_id = $6)`,
    [n.kind, n.title.slice(0, 200), (n.body ?? "").slice(0, 1000), n.href ?? "", n.permission, n.branchId ?? null],
  );
  return r.rowCount ?? 0;
}

export interface NotificationView { id: string; kind: string; title: string; body: string; href: string; createdAt: string; read: boolean }

export async function listNotifications(tx: Tx, ctx: Ctx, limit = 50): Promise<NotificationView[]> {
  const r = await tx.query<{ id: string; kind: string; title: string; body: string; href: string; created_at: Date; read_at: Date | null }>(
    "SELECT id, kind, title, body, href, created_at, read_at FROM notifications WHERE membership_id = $1 ORDER BY created_at DESC LIMIT $2",
    [ctx.access.membershipId, limit],
  );
  return r.rows.map((x) => ({ id: x.id, kind: x.kind, title: x.title, body: x.body, href: x.href, createdAt: x.created_at.toISOString(), read: !!x.read_at }));
}

export async function unreadCount(tx: Tx, ctx: Ctx): Promise<number> {
  const r = await tx.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM notifications WHERE membership_id = $1 AND read_at IS NULL", [ctx.access.membershipId],
  );
  return r.rows[0]!.n;
}

/** Marks one notification (or all of this member's) as read. */
export async function markRead(tx: Tx, ctx: Ctx, id?: string): Promise<number> {
  const r = await tx.query(
    "UPDATE notifications SET read_at = now() WHERE membership_id = $1 AND read_at IS NULL AND ($2::uuid IS NULL OR id = $2)",
    [ctx.access.membershipId, id ?? null],
  );
  return r.rowCount ?? 0;
}
