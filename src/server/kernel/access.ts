// What the current member may do, and where. A grant is either for the whole
// organization or for one branch.
//
// Grants come from roles and from individual exceptions (D-ORG-016). An
// explicit deny (an exception) always wins over any allow for the same
// permission and place (D-ORG-017); with no valid allow the answer is no.
// A deny for one branch removes that branch from a company-wide allow, so the
// member keeps the other branches but no longer passes company-wide checks for
// that permission (the careful reading while scope-overlap rules are open).
import type { PoolClient } from "pg";
import { AppError, forbidden } from "./errors";
import { permissionPassed } from "./lock-order";
import type { Permission } from "./permissions";

export interface Access {
  membershipId: string;
  /** Products the company switched off, and products the platform does not offer now; their permissions are already removed from grants. */
  disabledProducts: Set<string>;
  /** permission -> "*" for the whole organization, or the set of branch ids (after denies) */
  grants: Map<string, "*" | Set<string>>;
  /** permission -> "*" denied everywhere, or the denied branch ids */
  denied: Map<string, "*" | Set<string>>;
  /**
   * The grants as they would be with every product on (denies applied). Only for giving access to
   * someone else (D-ORG-021: the grantor holds the permission in that place): a product switched off,
   * or deferred on the platform, takes its permissions from everyone, and that must not stop an owner
   * from giving a role that includes them. Never use it to decide what this member may do.
   */
  held: Map<string, "*" | Set<string>>;
}

type Grants = Map<string, "*" | Set<string>>;
const add = (m: Grants, permission: string, branchId: string | null) => {
  const cur = m.get(permission);
  if (branchId === null || cur === "*") m.set(permission, "*");
  else m.set(permission, (cur ?? new Set<string>()).add(branchId));
};

/** The access of one membership (active or not), with exceptions applied. */
export async function accessForMembership(tx: PoolClient, membershipId: string): Promise<Access> {
  const rows = await tx.query<{ permission: string; branch_id: string | null; effect: "allow" | "deny" }>(
    `SELECT rp.permission, ra.branch_id, 'allow' AS effect
       FROM role_assignments ra JOIN role_permissions rp ON rp.role_id = ra.role_id
      WHERE ra.membership_id = $1
     UNION ALL
     SELECT permission, branch_id, effect FROM permission_exceptions
      WHERE membership_id = $1 AND (expires_at IS NULL OR expires_at > app_decision_time())`,
    [membershipId],
  );
  const grants: Grants = new Map();
  const denied: Grants = new Map();
  for (const r of rows.rows) add(r.effect === "deny" ? denied : grants, r.permission, r.branch_id);
  // A product the company switched off takes its permissions away from everyone (products/activation.ts).
  const off = await tx.query<{ product: string }>("SELECT product FROM product_directory WHERE org_id = app_current_org() AND NOT enabled");
  const disabledProducts = new Set(off.rows.map((x) => x.product));
  // A product the platform does not offer now is closed for every company the same way.
  const { PRODUCT_PERMISSIONS, PRODUCT_KEYS, isOffered } = await import("@/modules/products/activation");
  for (const p of PRODUCT_KEYS) if (!isOffered(p)) disabledProducts.add(p);
  const held: Grants = new Map([...grants].map(([k, v]) => [k, v === "*" ? "*" : new Set(v)] as const));
  if (disabledProducts.size) {
    for (const p of disabledProducts) for (const perm of PRODUCT_PERMISSIONS[p as keyof typeof PRODUCT_PERMISSIONS] ?? []) grants.delete(perm);
  }
  let allBranches: string[] | null = null;
  for (const m of [grants, held]) {
    for (const [permission, d] of denied) {
      const g = m.get(permission);
      if (!g) continue;
      if (d === "*") { m.delete(permission); continue; }
      if (g === "*") {
        allBranches ??= (await tx.query<{ id: string }>("SELECT id FROM branches")).rows.map((b) => b.id);
        m.set(permission, new Set(allBranches.filter((b) => !d.has(b))));
      } else {
        for (const b of d) g.delete(b);
      }
      const left = m.get(permission);
      if (left !== "*" && left && left.size === 0) m.delete(permission);
    }
  }
  return { membershipId, grants, denied, disabledProducts, held };
}

/**
 * The member's access read again now, inside the transaction: for the last check of an operation
 * that waited for a lock, so a right taken away (or a membership ended) while it waited counts.
 */
export async function currentAccess(tx: PoolClient, userId: string): Promise<Access> {
  const a = await loadAccess(tx, userId);
  if (!a) throw new AppError(403, "not_member", "you are not an active member of this organization");
  return a;
}

export async function loadAccess(tx: PoolClient, userId: string): Promise<Access | null> {
  const m = await tx.query<{ id: string }>(
    "SELECT id FROM memberships WHERE org_id = app_current_org() AND user_id = $1 AND status = 'active'",
    [userId],
  );
  const membership = m.rows[0];
  if (!membership) return null;
  return accessForMembership(tx, membership.id);
}

/** True when the member has the permission for this branch (or org-wide when branchId is omitted). */
export function can(access: Access, permission: Permission, branchId?: string): boolean {
  const g = access.grants.get(permission);
  if (!g) return false;
  const yes = g === "*" || (branchId !== undefined && g.has(branchId));
  if (yes) permissionPassed(permission); // the lock-order contract: shared locks come after a passed check
  return yes;
}

/**
 * A manager's approval of ONE operation, as the money functions receive it (ERP phase 2, slice D).
 * It is made only by modules/approvals after it has checked the request, the draft and the
 * approver, inside the same transaction that runs the operation. It never comes from a request
 * body, it is not stored on the member, and it gives nothing beyond the call it is passed to.
 */
export interface OneOffGrant { readonly requestId: string; readonly permissions: readonly Permission[] }

/** The member holds the permission there, or this very operation was approved for it. */
export function canOrApproved(access: Access, permission: Permission, branchId: string, grant?: OneOffGrant): boolean {
  if (can(access, permission, branchId)) return true;
  const approved = grant?.permissions.includes(permission) ?? false;
  if (approved) permissionPassed(permission);
  return approved;
}

export function requirePermission(access: Access, permission: Permission, branchId?: string): void {
  if (!can(access, permission, branchId)) throw forbidden(permission);
}

/**
 * For giving (or taking back) a permission or a role: the grantor holds the permission in that place
 * (D-ORG-021), counting permissions of products that are switched off or deferred (Access.held). What
 * the person receives stays closed while the product is off, because it is removed from everyone.
 */
export function requireToGive(access: Access, permission: Permission, branchId?: string): void {
  const g = access.held.get(permission);
  if (!g || (g !== "*" && (branchId === undefined || !g.has(branchId)))) throw forbidden(permission);
  permissionPassed(permission);
}

/** For organization-wide records (like customers) used from any branch: the permission in at least one branch is enough. */
export function requireInAnyBranch(access: Access, permission: Permission): void {
  if (!access.grants.has(permission)) throw forbidden(permission);
  permissionPassed(permission);
}

/** The permission in at least one branch, for any one of these permissions. */
export function requireAnyOf(access: Access, permissions: readonly Permission[]): void {
  if (!permissions.some((p) => access.grants.has(p))) throw forbidden(permissions[0]!);
  permissionPassed(...permissions.filter((p) => access.grants.has(p)));
}

/**
 * The branch filter for a list or a total: null when the member holds the
 * permission company-wide, otherwise the branches where they hold it (403
 * when there are none). Use it as `($n::uuid[] IS NULL OR x.branch_id = ANY ($n))`
 * so a branch-limited member never gets rows or sums of other branches.
 */
export function branchFilter(access: Access, permission: Permission): string[] | null {
  const g = access.grants.get(permission);
  if (!g) throw forbidden(permission);
  permissionPassed(permission);
  return g === "*" ? null : [...g].sort();
}

/**
 * Branch filter over several permissions (any one of them is enough to read
 * the record): null when one is held company-wide, otherwise the union of
 * their branches, which may be empty (then the query matches nothing).
 */
export function branchFilterAnyOf(access: Access, permissions: readonly Permission[]): string[] | null {
  const ids = new Set<string>();
  for (const p of permissions) {
    const g = access.grants.get(p);
    if (g === "*") return null;
    g?.forEach((b) => ids.add(b));
  }
  return [...ids].sort();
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
