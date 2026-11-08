// What the current member may do, and where. A grant is either for the whole
// organization or for one branch.
import type { PoolClient } from "pg";
import { forbidden } from "./errors";
import type { Permission } from "./permissions";

export interface Access {
  membershipId: string;
  /** permission -> "*" for the whole organization, or the set of branch ids */
  grants: Map<string, "*" | Set<string>>;
}

export async function loadAccess(tx: PoolClient, userId: string): Promise<Access | null> {
  const m = await tx.query<{ id: string }>(
    "SELECT id FROM memberships WHERE org_id = app_current_org() AND user_id = $1 AND status = 'active'",
    [userId],
  );
  const membership = m.rows[0];
  if (!membership) return null;

  const rows = await tx.query<{ permission: string; branch_id: string | null }>(
    `SELECT rp.permission, ra.branch_id
       FROM role_assignments ra
       JOIN role_permissions rp ON rp.role_id = ra.role_id
      WHERE ra.membership_id = $1`,
    [membership.id],
  );
  const grants = new Map<string, "*" | Set<string>>();
  for (const r of rows.rows) {
    const cur = grants.get(r.permission);
    if (r.branch_id === null || cur === "*") {
      grants.set(r.permission, "*");
    } else {
      const set = cur ?? new Set<string>();
      set.add(r.branch_id);
      grants.set(r.permission, set);
    }
  }
  return { membershipId: membership.id, grants };
}

/** True when the member has the permission for this branch (or org-wide when branchId is omitted). */
export function can(access: Access, permission: Permission, branchId?: string): boolean {
  const g = access.grants.get(permission);
  if (!g) return false;
  if (g === "*") return true;
  return branchId !== undefined && g.has(branchId);
}

export function requirePermission(access: Access, permission: Permission, branchId?: string): void {
  if (!can(access, permission, branchId)) throw forbidden(permission);
}

/** For organization-wide records (like customers) used from any branch: the permission in at least one branch is enough. */
export function requireInAnyBranch(access: Access, permission: Permission): void {
  if (!access.grants.has(permission)) throw forbidden(permission);
}

/**
 * Branches where the member has the permission: "*" for all, or a list.
 * Used to filter lists (a receptionist in one branch sees only that branch).
 */
export function branchesFor(access: Access, permission: Permission): "*" | string[] {
  const g = access.grants.get(permission);
  if (!g) return [];
  return g === "*" ? "*" : [...g];
}
