// Account lifecycle: changing a password, recovering an account, and
// inviting team members. Links expire, work once, are stored only as hashes,
// and recovery never tells whether an email has an account.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { withUser } from "@/server/kernel/db";
import { createSession, signIn, userForSession } from "@/modules/identity/service";
import {
  acceptInvitation, changePassword, invitationStates, inviteMember, openInvitation, requestPasswordReset, resendInvitation,
  resetLinkUsable, resetPassword, revokeInvitation,
} from "@/modules/identity/accounts";
import { LIMITS } from "@/server/kernel/rate-limit";
import { addTeamMember, as, newOrg, newUser, ownerPool, uniqueEmail } from "./helpers";

let dir = "";
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "lafta-mail-"));
  process.env.LAFTA_MAIL_DIR = dir;
});

const ip = () => `172.16.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

/** Messages written to the local mail folder for this address, oldest first. */
function mailsTo(email: string): string[] {
  return readdirSync(dir).sort().map((f) => readFileSync(path.join(dir, f), "utf8")).filter((m) => m.includes(`To: ${email}`));
}
function linkIn(mail: string, kind: "reset" | "invite"): string {
  const m = mail.match(new RegExp(`/${kind}/([A-Za-z0-9_-]{43})`));
  if (!m) throw new Error("no link in mail");
  return m[1]!;
}
const signInWorks = (email: string, password: string) =>
  withUser(null, (tx) => signIn(tx, email, password)).then(() => true, () => false);

describe("account recovery", () => {
  it("sends a one-time link that expires, ends every session, and is kept only as a hash", async () => {
    const user = await newUser();
    const oldSession = await withUser(null, (tx) => createSession(tx, user.id));
    await requestPasswordReset(user.email, ip());
    const mails = mailsTo(user.email);
    expect(mails).toHaveLength(1);
    const token = linkIn(mails[0]!, "reset");
    expect(await resetLinkUsable(token)).toBe(true);

    // Only the hash is in the database, and the outbox keeps no message body.
    const stored = await ownerPool.query("SELECT token_hash FROM password_resets pr JOIN users u ON u.id = pr.user_id WHERE u.email = $1", [user.email]);
    expect(stored.rows[0].token_hash).not.toContain(token);
    const outbox = await ownerPool.query("SELECT * FROM mail_outbox WHERE to_email = $1", [user.email]);
    expect(JSON.stringify(outbox.rows)).not.toContain(token);
    expect(outbox.rows[0]).toMatchObject({ template: "password_reset", driver: "file", status: "delivered" });

    await resetPassword(token, "brand-new-pass-2", ip());
    expect(await signInWorks(user.email, "brand-new-pass-2")).toBe(true);
    expect(await signInWorks(user.email, "correct-horse-1")).toBe(false);
    expect(await withUser(null, (tx) => userForSession(tx, oldSession))).toBeNull();

    // Used once: the same link now gets the general answer.
    await expect(resetPassword(token, "another-pass-3", ip())).rejects.toMatchObject({ code: "invalid_link" });
    expect(await resetLinkUsable(token)).toBe(false);
  });

  it("answers the same for an unknown email and sends nothing", async () => {
    const email = uniqueEmail("ghost");
    await expect(requestPasswordReset(email, ip())).resolves.toBeUndefined();
    expect(mailsTo(email)).toHaveLength(0);
    await expect(requestPasswordReset("not-an-email", ip())).resolves.toBeUndefined();
  });

  it("refuses an expired link, and a newer link cancels the older one", async () => {
    const user = await newUser();
    await requestPasswordReset(user.email, ip());
    const first = linkIn(mailsTo(user.email)[0]!, "reset");
    await requestPasswordReset(user.email, ip());
    const second = linkIn(mailsTo(user.email)[1]!, "reset");
    await expect(resetPassword(first, "brand-new-pass-2", ip())).rejects.toMatchObject({ code: "invalid_link" });
    await ownerPool.query(
      "UPDATE password_resets SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' WHERE user_id = $1", [user.id]);
    await expect(resetPassword(second, "brand-new-pass-2", ip())).rejects.toMatchObject({ code: "invalid_link" });
    expect(await signInWorks(user.email, "correct-horse-1")).toBe(true);
    await expect(resetPassword("x".repeat(43), "brand-new-pass-2", ip())).rejects.toMatchObject({ code: "invalid_link" });
    await expect(resetPassword("short", "brand-new-pass-2", ip())).rejects.toMatchObject({ code: "invalid_link" });
  });

  it("lets only one of two uses of the same link at the same moment through", async () => {
    const user = await newUser();
    await requestPasswordReset(user.email, ip());
    const token = linkIn(mailsTo(user.email)[0]!, "reset");
    const r = await Promise.allSettled([resetPassword(token, "first-pass-11", ip()), resetPassword(token, "second-pass-22", ip())]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const winner = r[0]!.status === "fulfilled" ? "first-pass-11" : "second-pass-22";
    expect(await signInWorks(user.email, winner)).toBe(true);
  });

  it("stops sending after a few requests for one email, without telling the visitor", async () => {
    const user = await newUser();
    for (let i = 0; i < LIMITS.resetEmail.max + 2; i++) await requestPasswordReset(user.email, ip());
    expect(mailsTo(user.email)).toHaveLength(LIMITS.resetEmail.max);
  });

  it("rejects a weak new password and leaves the link usable", async () => {
    const user = await newUser();
    await requestPasswordReset(user.email, ip());
    const token = linkIn(mailsTo(user.email)[0]!, "reset");
    await expect(resetPassword(token, "short", ip())).rejects.toBeTruthy();
    expect(await resetLinkUsable(token)).toBe(true);
  });
});

describe("changing the password", () => {
  it("needs the current password, keeps this session and signs out the others", async () => {
    const user = await newUser();
    const here = await withUser(null, (tx) => createSession(tx, user.id));
    const elsewhere = await withUser(null, (tx) => createSession(tx, user.id));
    await expect(changePassword(user.id, here, { current: "wrong", next: "brand-new-pass-2" })).rejects.toMatchObject({ code: "wrong_password" });
    const r = await changePassword(user.id, here, { current: "correct-horse-1", next: "brand-new-pass-2" });
    expect(r.otherSessionsEnded).toBe(1);
    expect(await withUser(null, (tx) => userForSession(tx, here))).toMatchObject({ id: user.id });
    expect(await withUser(null, (tx) => userForSession(tx, elsewhere))).toBeNull();
    expect(await signInWorks(user.email, "brand-new-pass-2")).toBe(true);
    expect(mailsTo(user.email).some((m) => m.includes("X-Lafta-Template: password_changed"))).toBe(true);
    await expect(changePassword(user.id, here, { current: "brand-new-pass-2", next: "brand-new-pass-2" })).rejects.toMatchObject({ code: "same_password" });
  });

  it("stops guessing the current password after a few wrong tries", async () => {
    const user = await newUser();
    const here = await withUser(null, (tx) => createSession(tx, user.id));
    for (let i = 0; i < LIMITS.passwordChange.max; i++) {
      await expect(changePassword(user.id, here, { current: `wrong-${i}`, next: "brand-new-pass-2" })).rejects.toMatchObject({ code: "wrong_password" });
    }
    await expect(changePassword(user.id, here, { current: "correct-horse-1", next: "brand-new-pass-2" })).rejects.toMatchObject({ code: "rate_limited" });
  });
});

describe("team invitations", () => {
  it("invites a new person with a one-time link; accepting sets the password, activates the membership and signs in", async () => {
    const org = await newOrg("دعوات");
    const email = uniqueEmail("cashier");
    const inv = await inviteMember(org.owner.id, org.orgId, { email, name: "كاشير جديد", roleKey: "receptionist", branchId: org.branchId });
    expect(inv.status).toBe("invited");
    // No mail service is approved, so the inviter gets the link to pass on by hand; the local outbox has it too.
    expect(inv.link).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
    const token = linkIn(mailsTo(email)[0]!, "invite");
    expect(inv.link).toContain(token);

    expect(await signInWorks(email, "anything-123")).toBe(false); // no password before accepting
    expect(await openInvitation(token)).toEqual({ orgName: "دعوات", email, name: "كاشير جديد" });
    const states = await as(org.owner, org.orgId, (tx, ctx) => invitationStates(tx, ctx));
    expect(states.get(inv.membershipId)?.state).toBe("pending");

    const accepted = await acceptInvitation(token, { password: "cashier-pass-1" }, ip());
    expect(accepted.orgId).toBe(org.orgId);
    expect(await withUser(null, (tx) => userForSession(tx, accepted.sessionToken))).toMatchObject({ email });
    expect(await signInWorks(email, "cashier-pass-1")).toBe(true);
    const status = await ownerPool.query("SELECT status FROM memberships WHERE id = $1", [inv.membershipId]);
    expect(status.rowCount).toBe(0); // owner pool sees nothing without an organization set (FORCE RLS)
    const active = await as(org.owner, org.orgId, (tx) => tx.query("SELECT status FROM memberships WHERE id = $1", [inv.membershipId]));
    expect(active.rows[0].status).toBe("active");

    await expect(acceptInvitation(token, { password: "other-pass-12" }, ip())).rejects.toMatchObject({ code: "invalid_link" });
    expect(await openInvitation(token)).toBeNull();
    const log = await as(org.owner, org.orgId, (tx) => tx.query("SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY id", [inv.membershipId]));
    expect(log.rows.map((r) => r.action)).toEqual(["member.add", "member.invite", "member.invite_accept"]);
  });

  it("a person who already has a LAFTA account is added directly, with no link", async () => {
    const org = await newOrg("دعوات 2");
    const existing = await newUser();
    const inv = await inviteMember(org.owner.id, org.orgId, { email: existing.email, name: existing.name, roleKey: "accountant", branchId: null });
    expect(inv).toMatchObject({ status: "active", link: null, mail: null });
  });

  it("a new link cancels the old one; a cancelled or expired link does not work", async () => {
    const org = await newOrg("دعوات 3");
    const email = uniqueEmail("late");
    const inv = await inviteMember(org.owner.id, org.orgId, { email, name: "متأخر", roleKey: "receptionist", branchId: null });
    const first = linkIn(mailsTo(email)[0]!, "invite");
    await resendInvitation(org.owner.id, org.orgId, inv.membershipId);
    const second = linkIn(mailsTo(email)[1]!, "invite");
    await expect(acceptInvitation(first, { password: "late-pass-123" }, ip())).rejects.toMatchObject({ code: "invalid_link" });

    // The app role may not move dates; the table owner (with the org set) does it for the test.
    const owner = await ownerPool.connect();
    try {
      await owner.query("BEGIN");
      await owner.query("SELECT set_config('app.org_id', $1, true)", [org.orgId]);
      await owner.query("UPDATE invitations SET created_at = now() - interval '2 hours' WHERE membership_id = $1 AND revoked_at IS NOT NULL", [inv.membershipId]);
      await owner.query("UPDATE invitations SET expires_at = now() - interval '1 second', created_at = now() - interval '1 hour' WHERE membership_id = $1 AND revoked_at IS NULL", [inv.membershipId]);
      await owner.query("COMMIT");
    } finally {
      owner.release();
    }
    expect(await openInvitation(second)).toBeNull();
    await expect(acceptInvitation(second, { password: "late-pass-123" }, ip())).rejects.toMatchObject({ code: "invalid_link" });
    const states = await as(org.owner, org.orgId, (tx, ctx) => invitationStates(tx, ctx));
    expect(states.get(inv.membershipId)?.state).toBe("expired");

    // A fresh link, then revoked.
    await resendInvitation(org.owner.id, org.orgId, inv.membershipId);
    const third = linkIn(mailsTo(email)[2]!, "invite");
    await as(org.owner, org.orgId, (tx, ctx) => revokeInvitation(tx, ctx, inv.membershipId));
    await expect(acceptInvitation(third, { password: "late-pass-123" }, ip())).rejects.toMatchObject({ code: "invalid_link" });
  });

  it("only people who manage members can invite; another company cannot touch the invitation", async () => {
    const org = await newOrg("دعوات 4");
    const cashier = await addTeamMember(org, "receptionist");
    await expect(inviteMember(cashier.id, org.orgId, { email: uniqueEmail(), name: "x", roleKey: "receptionist", branchId: null }))
      .rejects.toMatchObject({ code: "forbidden" });
    const inv = await inviteMember(org.owner.id, org.orgId, { email: uniqueEmail("p"), name: "p", roleKey: "receptionist", branchId: null });
    await expect(resendInvitation(cashier.id, org.orgId, inv.membershipId)).rejects.toMatchObject({ code: "forbidden" });

    const other = await newOrg("شركة تانية");
    await expect(resendInvitation(other.owner.id, other.orgId, inv.membershipId)).rejects.toMatchObject({ code: "not_found" });
    await expect(as(other.owner, other.orgId, (tx, ctx) => revokeInvitation(tx, ctx, inv.membershipId))).rejects.toMatchObject({ code: "not_found" });
    // And the owner of the other company cannot use this company's organization id at all.
    await expect(resendInvitation(other.owner.id, org.orgId, inv.membershipId)).rejects.toMatchObject({ code: "not_member" });
    // An owner cannot be invited by someone without org.manage.
    const admin = await addTeamMember(org, "admin");
    await expect(inviteMember(admin.id, org.orgId, { email: uniqueEmail(), name: "x", roleKey: "owner", branchId: null }))
      .rejects.toMatchObject({ code: "forbidden" });
  });

  it("an invited person who set a password through recovery must give that password to accept", async () => {
    const org = await newOrg("دعوات 5");
    const email = uniqueEmail("both");
    await inviteMember(org.owner.id, org.orgId, { email, name: "الاتنين", roleKey: "receptionist", branchId: null });
    const invite = linkIn(mailsTo(email)[0]!, "invite");
    await requestPasswordReset(email, ip());
    await resetPassword(linkIn(mailsTo(email).find((m) => m.includes("/reset/"))!, "reset"), "chosen-pass-77", ip());
    await expect(acceptInvitation(invite, { password: "someone-else-1" }, ip())).rejects.toMatchObject({ code: "invalid_link" });
    const ok = await acceptInvitation(invite, { password: "chosen-pass-77" }, ip());
    expect(ok.orgId).toBe(org.orgId);
  });
});

describe("no real mail without approval (D-COST-001)", () => {
  it("in production with no approved mail service, nothing leaves the server and the mail is held", async () => {
    const { mailDriver, mailLeavesServer, appBaseUrl } = await import("@/modules/mail/outbox");
    expect(mailDriver({ NODE_ENV: "production" } as never)).toBe("off");
    expect(mailLeavesServer({ NODE_ENV: "production", LAFTA_MAIL_DRIVER: "smtp" } as never)).toBe(false);
    expect(mailLeavesServer({ NODE_ENV: "production", LAFTA_MAIL_DRIVER: "smtp", LAFTA_PAID_SERVICES: "ai" } as never)).toBe(false);
    // Links never come from the request's Host header; production needs LAFTA_APP_URL.
    expect(appBaseUrl({ NODE_ENV: "production" } as never)).toBeNull();
    expect(appBaseUrl({ NODE_ENV: "production", LAFTA_APP_URL: "https://app.lafta.example/" } as never)).toBe("https://app.lafta.example");
    expect(randomUUID()).toBeTruthy();
  });
});
