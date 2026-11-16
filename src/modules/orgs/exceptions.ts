// Individual permission exceptions and the effective-permissions view
// (decisions D-ORG-016, D-ORG-017, D-ORG-021, D-ORG-022).
//
// Rules applied here:
// - Only someone who manages members may add or remove exceptions, and never
//   for themselves (no self-elevation).
// - A grantor can only allow or deny a permission they hold themselves in the
//   same place (company-wide or that branch).
// - Sensitive permissions (managing the company, members, integrations and
//   approvals) need the company-management permission. The final list of
//   sensitive permissions and who holds that authority are still open; this is
//   the careful default.
// - The company must keep at least one effective access administrator: a deny
//   that would leave none is refused.
import { authorize } from "@/server/kernel/authorize";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { accessForMembership, can, requirePermission, requireToGive } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { PERMISSIONS, type Permission } from "@/server/kernel/permissions";

export const SENSITIVE: readonly Permission[] = [
  "org.manage", "members.manage", "integrations.manage", "journal.approve", "payroll.approve", "purchase.approve", "audit.view",
  "price.override", "discount.give", "price.manage", "return.approve", "return.refund", "payment.overdraw", "sale.credit", "receipt.reverse", "invoice.adjust",
];

export const exceptionSchema = z.object({
  membershipId: z.uuid(),
  permission: z.enum(PERMISSIONS),
  effect: z.enum(["allow", "deny"]),
  branchId: z.uuid().nullable().default(null),
  reason: z.string().trim().max(300).default(""),
  expiresAt: z.iso.datetime({ offset: true }).nullable().default(null),
});

/** Members who can still manage access for the whole company. */
export async function effectiveAdmins(tx: Tx): Promise<number> {
  const m = await tx.query<{ id: string }>("SELECT id FROM memberships WHERE org_id = app_current_org() AND status = 'active'");
  let n = 0;
  for (const x of m.rows) if (can(await accessForMembership(tx, x.id), "members.manage")) n++;
  return n;
}

/** Active members who can still manage the company itself (org.manage for the whole company). */
export async function effectiveOwners(tx: Tx): Promise<number> {
  const m = await tx.query<{ id: string }>("SELECT id FROM memberships WHERE org_id = app_current_org() AND status = 'active'");
  let n = 0;
  for (const x of m.rows) if (can(await accessForMembership(tx, x.id), "org.manage")) n++;
  return n;
}

/** Someone who manages the company (an owner) is only changed by another such person, never by a lower manager. */
export async function guardSenior(tx: Tx, ctx: Ctx, membershipId: string): Promise<void> {
  const target = await accessForMembership(tx, membershipId);
  const rolesGive = await tx.query(
    `SELECT 1 FROM role_assignments ra JOIN role_permissions rp ON rp.role_id = ra.role_id
      WHERE ra.membership_id = $1 AND rp.permission = 'org.manage' LIMIT 1`, [membershipId]);
  if (target.grants.has("org.manage") || rolesGive.rowCount) requirePermission(ctx.access, "org.manage");
}

export async function addException(tx: Tx, ctx: Ctx, input: z.input<typeof exceptionSchema>): Promise<string> {
  await authorize(tx, ctx, "change"); // the decision point first: the exclusive access lock, then the grantor's access (kernel/authorize.ts)
  requirePermission(ctx.access, "members.manage");
  const data = exceptionSchema.parse(input);
  if (data.membershipId === ctx.access.membershipId) throw new AppError(403, "self_change", "you cannot change your own permissions");
  if (SENSITIVE.includes(data.permission)) requirePermission(ctx.access, "org.manage");
  // The grantor must hold the permission in that place.
  requireToGive(ctx.access, data.permission, data.branchId ?? undefined);
  if (data.expiresAt && Date.parse(data.expiresAt) <= Date.now()) throw invalid("the end date must be in the future");
  const m = await tx.query("SELECT 1 FROM memberships WHERE id = $1", [data.membershipId]);
  if (!m.rowCount) throw notFound("membership");
  await guardSenior(tx, ctx, data.membershipId);
  const r = await tx.query<{ id: string }>(
    `INSERT INTO permission_exceptions (org_id, membership_id, permission, effect, branch_id, reason, expires_at, granted_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (org_id, membership_id, permission, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid))
     DO UPDATE SET effect = EXCLUDED.effect, reason = EXCLUDED.reason, expires_at = EXCLUDED.expires_at,
                   granted_by = EXCLUDED.granted_by, created_at = now()
     RETURNING id`,
    [ctx.orgId, data.membershipId, data.permission, data.effect, data.branchId, data.reason, data.expiresAt, ctx.userId],
  );
  if (data.effect === "deny" && (await effectiveAdmins(tx)) === 0) {
    throw new AppError(409, "last_admin", "the company must keep at least one person who manages access");
  }
  await audit(tx, ctx, `permission.${data.effect}`, "membership", data.membershipId, {
    permission: data.permission, branchId: data.branchId, reason: data.reason, expiresAt: data.expiresAt,
  });
  return r.rows[0]!.id;
}

export async function removeException(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  await authorize(tx, ctx, "change"); // the decision point first: the exclusive access lock, then the grantor's access (kernel/authorize.ts)
  requirePermission(ctx.access, "members.manage");
  const r = await tx.query<{ membership_id: string; permission: Permission; branch_id: string | null; effect: string }>(
    "SELECT membership_id, permission, branch_id, effect FROM permission_exceptions WHERE id = $1", [id]);
  const x = r.rows[0];
  if (!x) throw notFound("exception");
  if (x.membership_id === ctx.access.membershipId) throw new AppError(403, "self_change", "you cannot change your own permissions");
  if (SENSITIVE.includes(x.permission)) requirePermission(ctx.access, "org.manage");
  await guardSenior(tx, ctx, x.membership_id);
  requireToGive(ctx.access, x.permission, x.branch_id ?? undefined);
  await tx.query("DELETE FROM permission_exceptions WHERE id = $1", [id]);
  if (x.effect === "allow" && (await effectiveAdmins(tx)) === 0) {
    throw new AppError(409, "last_admin", "the company must keep at least one person who manages access");
  }
  await audit(tx, ctx, "permission.remove_exception", "membership", x.membership_id, { permission: x.permission, branchId: x.branch_id, effect: x.effect });
}

export interface EffectiveRow {
  permission: Permission;
  /** From roles: "*" or branch ids. */
  fromRoles: "*" | string[] | null;
  allows: { id: string; branchId: string | null; expiresAt: string | null; reason: string }[];
  denies: { id: string; branchId: string | null; expiresAt: string | null; reason: string }[];
  /** The result after denies: "*" company-wide, branch ids, or null for no access. */
  result: "*" | string[] | null;
}

/** What a member can actually do, and why: roles, exceptions, and the result (D-ORG-016). */
export async function effectivePermissions(tx: Tx, ctx: Ctx, membershipId: string): Promise<EffectiveRow[]> {
  requirePermission(ctx.access, "members.manage");
  const m = await tx.query("SELECT 1 FROM memberships WHERE id = $1", [membershipId]);
  if (!m.rowCount) throw notFound("membership");
  const roles = await tx.query<{ permission: Permission; branch_id: string | null }>(
    `SELECT rp.permission, ra.branch_id FROM role_assignments ra JOIN role_permissions rp ON rp.role_id = ra.role_id WHERE ra.membership_id = $1`,
    [membershipId],
  );
  const ex = await tx.query<{ id: string; permission: Permission; effect: "allow" | "deny"; branch_id: string | null; expires_at: Date | null; reason: string }>(
    `SELECT id, permission, effect, branch_id, expires_at, reason FROM permission_exceptions
      WHERE membership_id = $1 AND (expires_at IS NULL OR expires_at > now()) ORDER BY created_at`,
    [membershipId],
  );
  const access = await accessForMembership(tx, membershipId);
  return PERMISSIONS.map((p) => {
    const rr = roles.rows.filter((r) => r.permission === p);
    const fromRoles = rr.length === 0 ? null : rr.some((r) => r.branch_id === null) ? "*" : [...new Set(rr.map((r) => r.branch_id!))];
    const pick = (effect: "allow" | "deny") => ex.rows.filter((e) => e.permission === p && e.effect === effect)
      .map((e) => ({ id: e.id, branchId: e.branch_id, expiresAt: e.expires_at?.toISOString() ?? null, reason: e.reason }));
    const g = access.grants.get(p);
    return { permission: p, fromRoles, allows: pick("allow"), denies: pick("deny"), result: g === undefined ? null : g === "*" ? "*" : [...g] };
  });
}

// ------------------------------------------- selling on credit and collecting --

/** The two rights of ERP phase 2 that the owner gives a seller, each on its own (P2-PERM-01). */
export const SELLING_RIGHTS = ["sale.credit", "payment.collect"] as const;
export type SellingRight = (typeof SELLING_RIGHTS)[number];

export interface SellingRightsView {
  /** Where the rights are given: the branches the member sells in, or the whole company. */
  places: (string | null)[];
  /** Whether the member holds each right in every one of those places now. */
  credit: boolean; collect: boolean;
}

function placesOf(access: { grants: Map<string, "*" | Set<string>> }): (string | null)[] {
  const g = access.grants.get("pos.sell");
  return g === undefined || g === "*" ? [null] : [...g].sort();
}
const holds = (access: { grants: Map<string, "*" | Set<string>> }, p: Permission, place: string | null) => {
  const g = access.grants.get(p);
  return g === "*" || (g !== undefined && place !== null && g.has(place));
};

export async function sellingRights(tx: Tx, ctx: Ctx, membershipId: string): Promise<SellingRightsView> {
  requirePermission(ctx.access, "members.manage");
  const m = await tx.query("SELECT 1 FROM memberships WHERE id = $1", [membershipId]);
  if (!m.rowCount) throw notFound("membership");
  const access = await accessForMembership(tx, membershipId);
  const places = placesOf(access);
  return { places, credit: places.every((p) => holds(access, "sale.credit", p)), collect: places.every((p) => holds(access, "payment.collect", p)) };
}

/**
 * Sets the two rights for a member, each exactly as asked. «Grant both» is this call with both
 * true: it is a shortcut over two separate changes (P2-PERM-02). Each right is turned on or off
 * by its own exception, with its own audit record; turning one on never turns the other on,
 * and taking one back leaves the other as it is. The usual rules of giving a permission apply
 * (addException: the grantor holds it there, sensitive ones need the owner, nobody changes their own).
 */
export async function setSellingRights(tx: Tx, ctx: Ctx, input: { membershipId: string; credit: boolean; collect: boolean }): Promise<SellingRightsView> {
  await authorize(tx, ctx, "change"); // the decision point first: the exclusive access lock, then the grantor's access (kernel/authorize.ts)
  requirePermission(ctx.access, "members.manage");
  if (!z.uuid().safeParse(input.membershipId).success) throw notFound("membership");
  const want: Record<SellingRight, boolean> = { "sale.credit": input.credit === true, "payment.collect": input.collect === true };
  for (const p of SELLING_RIGHTS) {
    const access = await accessForMembership(tx, input.membershipId);
    for (const place of placesOf(access)) {
      const now = holds(await accessForMembership(tx, input.membershipId), p, place);
      if (now === want[p]) continue;
      // Exceptions of this right that work against what is wanted, here or company-wide.
      const against = await tx.query<{ id: string }>(
        `SELECT id FROM permission_exceptions WHERE membership_id = $1 AND permission = $2 AND effect = $3
            AND (branch_id IS NOT DISTINCT FROM $4 OR branch_id IS NULL)`,
        [input.membershipId, p, want[p] ? "deny" : "allow", place],
      );
      for (const x of against.rows) await removeException(tx, ctx, x.id);
      if (holds(await accessForMembership(tx, input.membershipId), p, place) === want[p]) continue;
      // Still not as wanted (a role gives it, or nothing gives it): one explicit exception.
      await addException(tx, ctx, { membershipId: input.membershipId, permission: p, effect: want[p] ? "allow" : "deny", branchId: place, reason: "صلاحيات البيع بالآجل والتحصيل" });
    }
  }
  return sellingRights(tx, ctx, input.membershipId);
}
