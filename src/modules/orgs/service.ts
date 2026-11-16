// Organizations, branches, members and their roles.
import { authorize } from "@/server/kernel/authorize";
import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { requirePermission, requireToGive } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { isPermission, SYSTEM_ROLES } from "@/server/kernel/permissions";
import { createUser, findUserByEmail } from "@/modules/identity/service";
import { seedChart } from "@/modules/ledger/service";
import { assertWithinPlan, startTrial } from "@/modules/plans/service";
import { effectiveAdmins, effectiveOwners, guardSenior, SENSITIVE } from "./exceptions";

import { ACTIVITIES, type Activity } from "./activities";
export { ACTIVITIES, type Activity };
const activity = z.enum(Object.keys(ACTIVITIES) as [Activity, ...Activity[]]);

export const newOrgSchema = z.object({
  name: z.string().trim().min(2).max(120),
  businessType: activity,
  secondaryActivities: z.array(activity).max(8).default([]),
  // Branches are optional (decision D-ORG-005): no branch is made unless a name is given.
  branchName: z.string().trim().max(120).nullish().transform((v) => (v ? v : null)),
});

export const newOrgId = () => randomUUID();

/**
 * Creates an organization with everything it needs to work: system roles,
 * the starter chart of accounts, its activities, and the creator as owner.
 * A first branch is made only when its name is given. Must run inside
 * withNewOrg(userId, orgId).
 */
export async function createOrganization(
  tx: Tx,
  userId: string,
  orgId: string,
  input: z.input<typeof newOrgSchema>,
): Promise<{ orgId: string; branchId: string | null }> {
  const data = newOrgSchema.parse(input);
  await tx.query("INSERT INTO organizations (id, name, business_type) VALUES ($1, $2, $3)", [
    orgId,
    data.name,
    data.businessType,
  ]);

  const roleIds = new Map<string, string>();
  for (const role of SYSTEM_ROLES) {
    const r = await tx.query<{ id: string }>(
      `INSERT INTO roles (org_id, key, name_ar, name_en, is_system) VALUES ($1, $2, $3, $4, true) RETURNING id`,
      [orgId, role.key, role.nameAr, role.nameEn],
    );
    const roleId = r.rows[0]!.id;
    roleIds.set(role.key, roleId);
    for (const p of role.permissions) {
      await tx.query("INSERT INTO role_permissions (org_id, role_id, permission) VALUES ($1, $2, $3)", [orgId, roleId, p]);
    }
  }

  let branchId: string | null = null;
  if (data.branchName) {
    const b = await tx.query<{ id: string }>("INSERT INTO branches (org_id, name) VALUES ($1, $2) RETURNING id", [orgId, data.branchName]);
    branchId = b.rows[0]!.id;
  }
  for (const a of new Set(data.secondaryActivities)) {
    if (a !== data.businessType) await tx.query("INSERT INTO org_activities (org_id, activity) VALUES ($1, $2)", [orgId, a]);
  }

  const m = await tx.query<{ id: string }>(
    "INSERT INTO memberships (org_id, user_id, status) VALUES ($1, $2, 'active') RETURNING id",
    [orgId, userId],
  );
  await tx.query("INSERT INTO role_assignments (org_id, membership_id, role_id) VALUES ($1, $2, $3)", [
    orgId,
    m.rows[0]!.id,
    roleIds.get("owner"),
  ]);

  await seedChart(tx, orgId);
  if (branchId) await tx.query("INSERT INTO warehouses (org_id, branch_id, name) VALUES ($1, $2, 'المخزن الرئيسي')", [orgId, branchId]);
  await startTrial(tx, orgId);
  await audit(tx, { orgId, userId }, "org.create", "organization", orgId, { name: data.name });
  return { orgId, branchId };
}

export interface OrgSummary {
  id: string;
  name: string;
  businessType: string;
}

/** Organizations the user is an active member of. Runs inside withUser(). */
export async function listMyOrganizations(tx: Tx, userId: string): Promise<OrgSummary[]> {
  const r = await tx.query<{ id: string; name: string; business_type: string }>(
    `SELECT o.id, o.name, o.business_type FROM organizations o
       JOIN memberships m ON m.org_id = o.id
      WHERE m.user_id = $1 AND m.status = 'active'
      ORDER BY o.created_at`,
    [userId],
  );
  return r.rows.map((x) => ({ id: x.id, name: x.name, businessType: x.business_type }));
}

export async function getOrganization(tx: Tx) {
  const r = await tx.query<{ id: string; name: string; business_type: string; currency: string; timezone: string; default_tax_bp: number }>(
    "SELECT id, name, business_type, currency, timezone, default_tax_bp FROM organizations WHERE id = app_current_org()",
  );
  const o = r.rows[0];
  if (!o) throw notFound("organization");
  return { id: o.id, name: o.name, businessType: o.business_type, currency: o.currency, timezone: o.timezone, defaultTaxBp: o.default_tax_bp };
}

// --------------------------------------------------------------- activities

export interface Activities { primary: Activity; secondary: Activity[] }

export async function getActivities(tx: Tx): Promise<Activities> {
  const o = await tx.query<{ business_type: Activity }>("SELECT business_type FROM organizations WHERE id = app_current_org()");
  const r = await tx.query<{ activity: Activity }>("SELECT activity FROM org_activities ORDER BY activity");
  return { primary: o.rows[0]!.business_type, secondary: r.rows.map((x) => x.activity).filter((a) => a !== o.rows[0]!.business_type) };
}

export const activitiesSchema = z.object({ primary: activity, secondary: z.array(activity).max(8).default([]) });

/** Sets the primary activity and replaces the secondary ones. */
export async function setActivities(tx: Tx, ctx: Ctx, input: z.input<typeof activitiesSchema>): Promise<Activities> {
  requirePermission(ctx.access, "org.manage");
  const data = activitiesSchema.parse(input);
  const before = await getActivities(tx);
  await tx.query("UPDATE organizations SET business_type = $1 WHERE id = app_current_org()", [data.primary]);
  await tx.query("DELETE FROM org_activities");
  for (const a of new Set(data.secondary)) {
    if (a !== data.primary) await tx.query("INSERT INTO org_activities (org_id, activity) VALUES ($1, $2)", [ctx.orgId, a]);
  }
  const after = await getActivities(tx);
  await audit(tx, ctx, "org.activities", "organization", ctx.orgId, { before, after });
  return after;
}

// ----------------------------------------------------------------- branches

export const branchSchema = z.object({
  name: z.string().trim().min(1).max(120),
  address: z.string().trim().max(300).nullable().default(null),
});

export async function createBranch(tx: Tx, ctx: Ctx, input: z.input<typeof branchSchema>): Promise<string> {
  requirePermission(ctx.access, "branches.manage");
  const data = branchSchema.parse(input);
  await assertWithinPlan(tx, "branches");
  const r = await tx.query<{ id: string }>(
    "INSERT INTO branches (org_id, name, address) VALUES ($1, $2, $3) RETURNING id",
    [ctx.orgId, data.name, data.address],
  );
  const id = r.rows[0]!.id;
  // A company that started without branches gets its first stock place with its first branch.
  const wh = await tx.query("SELECT 1 FROM warehouses LIMIT 1");
  if (!wh.rowCount) await tx.query("INSERT INTO warehouses (org_id, branch_id, name) VALUES ($1, $2, 'المخزن الرئيسي')", [ctx.orgId, id]);
  await audit(tx, ctx, "branch.create", "branch", id, { name: data.name });
  return id;
}

export async function listBranches(tx: Tx) {
  const r = await tx.query<{ id: string; name: string; address: string | null; is_active: boolean }>(
    "SELECT id, name, address, is_active FROM branches ORDER BY created_at",
  );
  return r.rows.map((b) => ({ id: b.id, name: b.name, address: b.address, isActive: b.is_active }));
}

// ------------------------------------------------------------------ members

export const addMemberSchema = z.object({
  email: z.email(),
  name: z.string().trim().min(1).max(120),
  roleKey: z.string(),
  branchId: z.uuid().nullable().default(null),
});

/**
 * Adds a person to the organization with one role, org-wide or for one
 * branch. If the person has no LAFTA account yet, one is created without a
 * password and the membership starts as "invited".
 */
export async function addMember(tx: Tx, ctx: Ctx, input: z.input<typeof addMemberSchema>): Promise<string> {
  await authorize(tx, ctx, "change"); // the decision point first: the exclusive access lock, then the grantor's access (kernel/authorize.ts)
  requirePermission(ctx.access, "members.manage");
  const data = addMemberSchema.parse(input);
  const roleId = await roleIdByKey(tx, data.roleKey);
  if (data.roleKey === "owner") requirePermission(ctx.access, "org.manage");
  // A role is a bundle of permissions, so giving one follows the same rules as
  // giving a single permission (D-ORG-021): the grantor holds each of them in
  // that place, and sensitive ones need the company-management permission.
  const perms = await tx.query<{ permission: string }>("SELECT permission FROM role_permissions WHERE role_id = $1", [roleId]);
  for (const { permission } of perms.rows) {
    if (!isPermission(permission)) continue;
    if (SENSITIVE.includes(permission)) requirePermission(ctx.access, "org.manage");
    requireToGive(ctx.access, permission, data.branchId ?? undefined);
  }

  let user = await findUserByEmail(tx, data.email);
  // Nobody adds a role to themselves.
  if (user && user.id === ctx.userId) throw new AppError(403, "self_change", "you cannot change your own permissions");
  const isNew = !user;
  if (!user) user = await createUser(tx, { email: data.email, name: data.name, password: null });
  const already = await tx.query("SELECT 1 FROM memberships WHERE org_id = $1 AND user_id = $2", [ctx.orgId, user.id]);
  if (!already.rowCount) await assertWithinPlan(tx, "members");

  const m = await tx.query<{ id: string }>(
    `INSERT INTO memberships (org_id, user_id, status) VALUES ($1, $2, $3)
     ON CONFLICT (org_id, user_id) DO UPDATE SET status = memberships.status
     RETURNING id`,
    [ctx.orgId, user.id, isNew ? "invited" : "active"],
  );
  const membershipId = m.rows[0]!.id;
  await tx.query(
    `INSERT INTO role_assignments (org_id, membership_id, role_id, branch_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT DO NOTHING`,
    [ctx.orgId, membershipId, roleId, data.branchId],
  );
  await audit(tx, ctx, "member.add", "membership", membershipId, { roleKey: data.roleKey, branchId: data.branchId });
  return membershipId;
}

export async function removeRole(
  tx: Tx,
  ctx: Ctx,
  input: { membershipId: string; roleKey: string; branchId?: string | null },
): Promise<void> {
  await authorize(tx, ctx, "change"); // the decision point first: the exclusive access lock, then the grantor's access (kernel/authorize.ts)
  requirePermission(ctx.access, "members.manage");
  const roleId = await roleIdByKey(tx, input.roleKey);
  if (input.roleKey === "owner") {
    requirePermission(ctx.access, "org.manage");
    // Lock the owner assignments so two removals at once cannot both pass.
    const owners = await tx.query(
      `SELECT ra.id FROM role_assignments ra JOIN memberships m ON m.id = ra.membership_id
        WHERE ra.role_id = $1 AND ra.branch_id IS NULL AND m.status = 'active' FOR UPDATE OF ra`,
      [roleId],
    );
    if ((owners.rowCount ?? 0) <= 1) {
      throw new AppError(409, "last_owner", "an organization must keep at least one owner");
    }
  }
  const r = await tx.query(
    "DELETE FROM role_assignments WHERE membership_id = $1 AND role_id = $2 AND branch_id IS NOT DISTINCT FROM $3",
    [input.membershipId, roleId, input.branchId ?? null],
  );
  if (!r.rowCount) throw notFound("role assignment");
  // Never leave the company without someone who manages access (D-ORG-022).
  if ((await effectiveAdmins(tx)) === 0) throw new AppError(409, "last_admin", "the company must keep at least one person who manages access");
  await audit(tx, ctx, "member.remove_role", "membership", input.membershipId, { roleKey: input.roleKey });
}

export async function setMemberStatus(tx: Tx, ctx: Ctx, membershipId: string, status: "active" | "suspended"): Promise<void> {
  await authorize(tx, ctx, "change"); // the decision point first: the exclusive access lock, then the grantor's access (kernel/authorize.ts)
  requirePermission(ctx.access, "members.manage");
  if (membershipId === ctx.access.membershipId) throw invalid("you cannot change your own status");
  const exists = await tx.query("SELECT 1 FROM memberships WHERE id = $1", [membershipId]);
  if (!exists.rowCount) throw notFound("membership");
  // Someone who manages the company is only suspended or brought back by another such person.
  await guardSenior(tx, ctx, membershipId);
  const r = await tx.query("UPDATE memberships SET status = $2 WHERE id = $1", [membershipId, status]);
  if (!r.rowCount) throw notFound("membership");
  if (status === "suspended" && (await effectiveAdmins(tx)) === 0) {
    throw new AppError(409, "last_admin", "the company must keep at least one person who manages access");
  }
  if (status === "suspended" && (await effectiveOwners(tx)) === 0) {
    throw new AppError(409, "last_owner", "an organization must keep at least one owner");
  }
  await audit(tx, ctx, `member.${status === "active" ? "activate" : "suspend"}`, "membership", membershipId);
}

export async function listMembers(tx: Tx, ctx: Ctx) {
  requirePermission(ctx.access, "members.manage");
  const r = await tx.query<{ id: string; status: string; name: string; email: string; roles: { key: string; branchId: string | null }[] }>(
    `SELECT m.id, m.status, u.name, u.email,
            coalesce(json_agg(json_build_object('key', r.key, 'branchId', ra.branch_id)) FILTER (WHERE r.id IS NOT NULL), '[]') AS roles
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN role_assignments ra ON ra.membership_id = m.id
       LEFT JOIN roles r ON r.id = ra.role_id
      WHERE m.org_id = app_current_org()
      GROUP BY m.id, u.id
      ORDER BY m.created_at`,
  );
  return r.rows;
}

async function roleIdByKey(tx: Tx, key: string): Promise<string> {
  const r = await tx.query<{ id: string }>("SELECT id FROM roles WHERE key = $1", [key]);
  if (!r.rows[0]) throw invalid(`unknown role ${key}`);
  return r.rows[0].id;
}

export async function listAudit(tx: Tx, ctx: Ctx, limit = 100) {
  requirePermission(ctx.access, "audit.view");
  const r = await tx.query(
    "SELECT id, actor_user_id, action, entity_type, entity_id, data, at FROM audit_log ORDER BY id DESC LIMIT $1",
    [limit],
  );
  return r.rows;
}

// ------------------------------------------------------------ the shop's logo --

const LOGO_MAX_BYTES = 200 * 1024;
const LOGO_KINDS: Record<string, (b: Buffer) => boolean> = {
  "image/png": (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/webp": (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
};

/** The company's logo as a data URL, or null. Readable by every member (it is printed on their documents). */
export async function companyLogo(tx: Tx): Promise<string | null> {
  const r = await tx.query<{ logo: string | null }>("SELECT logo FROM organizations WHERE id = app_current_org()");
  return r.rows[0]?.logo ?? null;
}

/**
 * Sets or removes the logo shown on the company's printed documents (org.manage, audited).
 * A small PNG, JPEG or WebP, checked by its own bytes and not by the name it claims; no SVG
 * (it can carry scripts). Kept in the company's own row: no outside storage, no outside call.
 */
export async function setCompanyLogo(tx: Tx, ctx: Ctx, dataUrl: string | null): Promise<void> {
  requirePermission(ctx.access, "org.manage");
  if (dataUrl === null || dataUrl === "") {
    // The versions already used stay (documents issued with them still show them); none is in use now.
    await tx.query("UPDATE organizations SET logo = NULL, logo_id = NULL WHERE id = app_current_org()");
    await audit(tx, ctx, "org.logo", "organization", ctx.orgId, { removed: true });
    return;
  }
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl);
  if (!m) throw new AppError(400, "bad_logo", "the logo must be a PNG, JPEG or WebP picture");
  const bytes = Buffer.from(m[2]!, "base64");
  if (bytes.length === 0 || bytes.length > LOGO_MAX_BYTES) throw new AppError(400, "logo_too_big", "the logo must be 200 KB or smaller");
  if (!LOGO_KINDS[m[1]!]!(bytes)) throw new AppError(400, "bad_logo", "the file is not the kind of picture it says it is");
  // Every logo the company uses is kept as a version of its own, so a document issued with it
  // still shows it after the logo changes. The same picture again is the same version.
  const sha = createHash("sha256").update(dataUrl, "utf8").digest("hex");
  const had = await tx.query<{ id: string }>("SELECT id FROM company_logos WHERE sha256 = $1", [sha]);
  const versionId = had.rows[0]?.id
    ?? (await tx.query<{ id: string }>("INSERT INTO company_logos (org_id, sha256, logo, created_by) VALUES ($1, $2, $3, $4) RETURNING id", [ctx.orgId, sha, dataUrl, ctx.userId])).rows[0]!.id;
  await tx.query("UPDATE organizations SET logo = $1, logo_id = $2 WHERE id = app_current_org()", [dataUrl, versionId]);
  await audit(tx, ctx, "org.logo", "organization", ctx.orgId, { type: m[1], bytes: bytes.length });
}
