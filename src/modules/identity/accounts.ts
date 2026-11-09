// The account lifecycle: changing a password, recovering an account, and
// inviting someone to a company.
//
// Rules kept by this file:
// - A link carries 32 random bytes; the database keeps only the sha256.
// - Every link expires (recovery 30 minutes, invitation 7 days) and works once.
//   A newer link of the same kind cancels the older one.
// - Asking for recovery always answers the same, whether the email has an
//   account or not, and whether a limit was reached or not.
// - A wrong, used, expired or cancelled link gets one and the same answer.
// - Changing or resetting a password signs the account out everywhere else.
// - Mail goes through the local outbox (src/modules/mail/outbox.ts) after the
//   transaction; no real mail service is used without approval (D-COST-001).
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { withOrg, withUser, withVisitor, type Ctx, type Tx } from "@/server/kernel/db";
import { requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, notFound } from "@/server/kernel/errors";
import { assertNotLimited, enforce, hit, keyOf, LIMITS } from "@/server/kernel/rate-limit";
import { appBaseUrl, mailLeavesServer, sendMail, type MailResult } from "@/modules/mail/outbox";
import { addMember, addMemberSchema } from "@/modules/orgs/service";
import { createSession, emailSchema, hashPassword, hashToken, passwordSchema, verifyPassword } from "./service";

export const RESET_MINUTES = 30;
export const INVITE_DAYS = 7;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const newToken = () => randomBytes(32).toString("base64url");
const invalidLink = () => new AppError(400, "invalid_link", "this link is not valid or has expired");

// ---------------------------------------------------------- change password

/**
 * Changes the signed-in person's password after checking the current one.
 * Every other session of the account ends; the one in use stays.
 */
export async function changePassword(
  userId: string,
  currentSessionToken: string,
  input: { current: string; next: string },
): Promise<{ otherSessionsEnded: number }> {
  const next = passwordSchema.parse(input.next);
  if (next === input.current) throw new AppError(400, "same_password", "the new password is the same as the old one");
  await assertNotLimited([{ limit: LIMITS.passwordChange, key: userId }]);
  const result = await withUser(userId, async (tx) => {
    const r = await tx.query<{ password_hash: string | null; email: string }>(
      "SELECT password_hash, email FROM users WHERE id = $1 FOR UPDATE", [userId]);
    const row = r.rows[0];
    if (!row?.password_hash || !(await verifyPassword(input.current, row.password_hash))) return { ok: false as const };
    await tx.query("UPDATE users SET password_hash = $2, password_changed_at = now() WHERE id = $1", [userId, await hashPassword(next)]);
    const ended = await tx.query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2", [userId, hashToken(currentSessionToken)]);
    await tx.query("UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [userId]);
    return { ok: true as const, email: row.email, ended: ended.rowCount ?? 0 };
  });
  if (!result.ok) {
    await hit(LIMITS.passwordChange, userId);
    throw new AppError(400, "wrong_password", "the current password is wrong");
  }
  await sendMail({
    to: result.email,
    template: "password_changed",
    subject: "اتغيرت كلمة السر بتاعة حسابك في لفتة",
    text: "كلمة السر بتاعة حسابك في لفتة اتغيرت دلوقتي، وكل الأجهزة التانية اتعملها خروج.\nلو مش إنت اللي غيرتها، استخدم «نسيت كلمة السر» فورًا.",
  });
  return { otherSessionsEnded: result.ended };
}

// --------------------------------------------------------- account recovery

/**
 * Sends a recovery link when the email has an account. Answers nothing either
 * way, so the caller shows the same message to everyone.
 */
export async function requestPasswordReset(email: string, ip: string | null): Promise<void> {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return;
  const address = parsed.data;
  try {
    await enforce([{ limit: LIMITS.resetEmail, key: address }, { limit: LIMITS.resetIp, key: ip }]);
  } catch {
    return; // over the limit: nothing is sent, and the answer stays the same
  }
  const base = appBaseUrl();
  const token = newToken();
  const user = await withUser(null, async (tx) => {
    const r = await tx.query<{ id: string }>("SELECT id FROM users WHERE email = $1", [address]);
    const u = r.rows[0];
    if (!u || !base) return null;
    await tx.query("UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [u.id]);
    await tx.query(
      `INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))`,
      [u.id, hashToken(token), RESET_MINUTES],
    );
    return u;
  });
  if (!user) return;
  await sendMail({
    to: address,
    template: "password_reset",
    subject: "رابط تغيير كلمة السر في لفتة",
    text: `حد طلب تغيير كلمة السر لحسابك في لفتة.\nافتح الرابط ده خلال ${RESET_MINUTES} دقيقة (بيشتغل مرة واحدة بس):\n${base}/reset/${token}\n\nلو مش إنت اللي طلبت، تجاهل الرسالة دي؛ كلمة السر مش هتتغير.`,
  });
}

/** True when a recovery link can still be used (for the page that asks for the new password). */
export async function resetLinkUsable(token: string): Promise<boolean> {
  if (!TOKEN.test(token)) return false;
  const r = await withUser(null, (tx) =>
    tx.query("SELECT 1 FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()", [hashToken(token)]));
  return (r.rowCount ?? 0) > 0;
}

/** Sets a new password from a recovery link. The link stops working, and every session of the account ends. */
export async function resetPassword(token: string, password: string, ip: string | null): Promise<void> {
  await enforce([{ limit: LIMITS.tokenIp, key: ip }]);
  const next = passwordSchema.parse(password);
  if (!TOKEN.test(token)) throw invalidLink();
  const hash = await hashPassword(next);
  await withUser(null, async (tx) => {
    // Taking the row with FOR UPDATE and marking it used in the same transaction:
    // two uses of the same link at the same moment cannot both pass.
    const r = await tx.query<{ id: string; user_id: string }>(
      `SELECT id, user_id FROM password_resets
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE`,
      [hashToken(token)],
    );
    const row = r.rows[0];
    if (!row) throw invalidLink();
    await tx.query("UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [row.user_id]);
    await tx.query("UPDATE users SET password_hash = $2, password_changed_at = now() WHERE id = $1", [row.user_id, hash]);
    await tx.query("DELETE FROM sessions WHERE user_id = $1", [row.user_id]);
  });
}

// --------------------------------------------------------------- invitations

export interface InviteResult {
  membershipId: string;
  /** "invited": a new person who must accept the link; "active": they already had a LAFTA account. */
  status: "invited" | "active";
  /**
   * The link, only while mail does not leave this server (no approved mail
   * service), so the inviter can pass it on by hand. Shown once; never stored.
   */
  link: string | null;
  mail: MailResult | null;
}

async function issueInvitation(tx: Tx, ctx: Ctx, membershipId: string): Promise<string> {
  const token = newToken();
  const h = hashToken(token);
  // A newer invitation cancels the older ones of the same person.
  const old = await tx.query<{ token_hash: string }>(
    "UPDATE invitations SET revoked_at = now() WHERE membership_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING token_hash",
    [membershipId],
  );
  for (const o of old.rows) await tx.query("DELETE FROM invitation_directory WHERE token_hash = $1", [o.token_hash]);
  await tx.query(
    `INSERT INTO invitations (org_id, membership_id, token_hash, invited_by, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(days => $5))`,
    [ctx.orgId, membershipId, h, ctx.userId, INVITE_DAYS],
  );
  await tx.query("INSERT INTO invitation_directory (token_hash, org_id) VALUES ($1, $2)", [h, ctx.orgId]);
  await audit(tx, ctx, "member.invite", "membership", membershipId, { expiresInDays: INVITE_DAYS });
  return token;
}

async function deliverInvitation(to: string, orgName: string, token: string): Promise<{ link: string | null; mail: MailResult | null }> {
  const base = appBaseUrl();
  if (!base) return { link: null, mail: null };
  const link = `${base}/invite/${token}`;
  const mail = await sendMail({
    to,
    template: "invitation",
    subject: `دعوة للانضمام لفريق ${orgName} في لفتة`,
    text: `اتدعيت تنضم لفريق «${orgName}» على لفتة.\nافتح الرابط ده واختار كلمة سر (الرابط شغال ${INVITE_DAYS} أيام ومرة واحدة بس):\n${link}`,
  });
  return { link: mailLeavesServer() ? null : link, mail };
}

/** Adds a member (same rules as addMember) and, for a person without a LAFTA account, an invitation link. */
export async function inviteMember(userId: string, orgId: string, input: z.input<typeof addMemberSchema>): Promise<InviteResult> {
  await enforce([{ limit: LIMITS.inviteUser, key: keyOf(orgId, userId) }]);
  const r = await withOrg(userId, orgId, async (tx, ctx) => {
    const membershipId = await addMember(tx, ctx, input);
    const m = await tx.query<{ status: string; email: string; has_password: boolean; org: string }>(
      `SELECT m.status, u.email, u.password_hash IS NOT NULL AS has_password, o.name AS org
         FROM memberships m JOIN users u ON u.id = m.user_id JOIN organizations o ON o.id = m.org_id WHERE m.id = $1`,
      [membershipId],
    );
    const row = m.rows[0]!;
    const token = row.status === "invited" && !row.has_password ? await issueInvitation(tx, ctx, membershipId) : null;
    return { membershipId, status: row.status as "invited" | "active", token, email: row.email, org: row.org };
  });
  const sent = r.token ? await deliverInvitation(r.email, r.org, r.token) : { link: null, mail: null };
  return { membershipId: r.membershipId, status: r.status, ...sent };
}

/** A new link for someone still invited (the old link stops working). */
export async function resendInvitation(userId: string, orgId: string, membershipId: string): Promise<{ link: string | null; mail: MailResult | null }> {
  await enforce([{ limit: LIMITS.inviteUser, key: keyOf(orgId, userId) }]);
  const r = await withOrg(userId, orgId, async (tx, ctx) => {
    requirePermission(ctx.access, "members.manage");
    const m = await tx.query<{ status: string; email: string; has_password: boolean; org: string }>(
      `SELECT m.status, u.email, u.password_hash IS NOT NULL AS has_password, o.name AS org
         FROM memberships m JOIN users u ON u.id = m.user_id JOIN organizations o ON o.id = m.org_id WHERE m.id = $1`,
      [membershipId],
    );
    const row = m.rows[0];
    if (!row) throw notFound("membership");
    if (row.status !== "invited") throw new AppError(409, "not_invited", "this person is not waiting for an invitation");
    return { token: await issueInvitation(tx, ctx, membershipId), email: row.email, org: row.org };
  });
  return deliverInvitation(r.email, r.org, r.token);
}

/** Cancels the open invitation of a member. */
export async function revokeInvitation(tx: Tx, ctx: Ctx, membershipId: string): Promise<void> {
  requirePermission(ctx.access, "members.manage");
  const r = await tx.query<{ token_hash: string }>(
    "UPDATE invitations SET revoked_at = now() WHERE membership_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING token_hash",
    [membershipId],
  );
  if (!r.rowCount) throw notFound("open invitation");
  for (const o of r.rows) await tx.query("DELETE FROM invitation_directory WHERE token_hash = $1", [o.token_hash]);
  await audit(tx, ctx, "member.invite_revoke", "membership", membershipId);
}

export type InvitationState = "pending" | "expired" | "accepted" | "revoked";

/** The latest invitation of each member, for the team page. */
export async function invitationStates(tx: Tx, ctx: Ctx): Promise<Map<string, { state: InvitationState; expiresAt: string }>> {
  requirePermission(ctx.access, "members.manage");
  const r = await tx.query<{ membership_id: string; accepted_at: Date | null; revoked_at: Date | null; expires_at: Date }>(
    `SELECT DISTINCT ON (membership_id) membership_id, accepted_at, revoked_at, expires_at
       FROM invitations ORDER BY membership_id, created_at DESC`,
  );
  const out = new Map<string, { state: InvitationState; expiresAt: string }>();
  for (const i of r.rows) {
    const state: InvitationState = i.accepted_at ? "accepted" : i.revoked_at ? "revoked" : i.expires_at < new Date() ? "expired" : "pending";
    out.set(i.membership_id, { state, expiresAt: i.expires_at.toISOString() });
  }
  return out;
}

export interface OpenInvitation { orgName: string; email: string; name: string }

async function findInvitation(tx: Tx, enterOrg: (orgId: string) => Promise<void>, token: string, lock: boolean) {
  if (!TOKEN.test(token)) return null;
  const h = hashToken(token);
  const dir = await tx.query<{ org_id: string }>("SELECT org_id FROM invitation_directory WHERE token_hash = $1", [h]);
  if (!dir.rows[0]) return null;
  await enterOrg(dir.rows[0].org_id);
  const r = await tx.query<{ id: string; membership_id: string; user_id: string; email: string; name: string; password_hash: string | null; org: string; status: string }>(
    `SELECT i.id, i.membership_id, m.user_id, u.email, u.name, u.password_hash, o.name AS org, m.status
       FROM invitations i JOIN memberships m ON m.id = i.membership_id JOIN users u ON u.id = m.user_id
       JOIN organizations o ON o.id = i.org_id
      WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
      ${lock ? "FOR UPDATE OF i" : ""}`,
    [h],
  );
  return r.rows[0] ?? null;
}

/** What the invitation page shows, or null for a link that cannot be used. */
export async function openInvitation(token: string): Promise<OpenInvitation | null> {
  return withVisitor(async (tx, enter) => {
    const i = await findInvitation(tx, enter, token, false);
    return i && i.status === "invited" ? { orgName: i.org, email: i.email, name: i.name } : null;
  });
}

/**
 * Accepts an invitation: the person chooses a password, the membership
 * becomes active, the link stops working, and they are signed in. If the
 * account got a password meanwhile (for example through recovery), that
 * password must be given instead.
 */
export async function acceptInvitation(
  token: string,
  input: { password: string; name?: string },
  ip: string | null,
): Promise<{ sessionToken: string; orgId: string; userId: string }> {
  await enforce([{ limit: LIMITS.tokenIp, key: ip }]);
  const password = passwordSchema.parse(input.password);
  const name = input.name?.trim().slice(0, 120);
  const hash = await hashPassword(password);
  return withVisitor(async (tx, enter) => {
    const i = await findInvitation(tx, enter, token, true);
    if (!i || i.status !== "invited") throw invalidLink();
    if (i.password_hash) {
      if (!(await verifyPassword(password, i.password_hash))) throw invalidLink();
    } else {
      await tx.query("UPDATE users SET password_hash = $2, password_changed_at = now(), name = coalesce(nullif($3, ''), name) WHERE id = $1",
        [i.user_id, hash, name ?? ""]);
    }
    await tx.query("UPDATE invitations SET accepted_at = now() WHERE id = $1", [i.id]);
    await tx.query("DELETE FROM invitation_directory WHERE token_hash = $1", [hashToken(token)]);
    await tx.query("UPDATE memberships SET status = 'active' WHERE id = $1 AND status = 'invited'", [i.membership_id]);
    const orgId = (await tx.query<{ id: string }>("SELECT app_current_org() AS id")).rows[0]!.id;
    await audit(tx, { orgId, userId: i.user_id }, "member.invite_accept", "membership", i.membership_id);
    return { sessionToken: await createSession(tx, i.user_id), orgId, userId: i.user_id };
  });
}
