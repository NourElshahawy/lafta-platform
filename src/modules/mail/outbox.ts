// Account mail (recovery links, invitations). Decision D-COST-001: no real
// mail service is used without the founder's approval, so the default drivers
// are local:
//
//   file  (default outside production) writes each message as a .eml file in
//         LAFTA_MAIL_DIR (default .lafta-mail/, git-ignored), readable only by
//         the server's user. For development and the local demo.
//   off   (default in production) keeps a "held" record and sends nothing.
//   smtp  is a placeholder for a future approved mail service. It only runs
//         when LAFTA_PAID_SERVICES includes "email"; it is not built yet, so
//         mail is held.
//
// The mail_outbox table records who got which kind of mail and what happened
// to it. It never stores the message body, because the body holds the link.
// Delivery runs after the database transaction (never inside one).
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { withUser } from "@/server/kernel/db";
import { logError } from "@/server/kernel/errors";
import { paidServiceApproved } from "@/server/kernel/cost-policy";

export type MailDriver = "file" | "off" | "smtp";
export type MailTemplate = "password_reset" | "invitation" | "password_changed";

export interface Mail {
  to: string;
  template: MailTemplate;
  subject: string;
  text: string;
}

export interface MailResult {
  id: string;
  status: "delivered" | "held" | "failed";
  driver: MailDriver;
}

export function mailDriver(env: NodeJS.ProcessEnv = process.env): MailDriver {
  const v = (env.LAFTA_MAIL_DRIVER ?? "").trim().toLowerCase();
  if (v === "file" || v === "off" || v === "smtp") return v;
  return env.NODE_ENV === "production" ? "off" : "file";
}

/** True when mail actually leaves this server (only after approval). Otherwise the app shows links to share by hand. */
export function mailLeavesServer(env: NodeJS.ProcessEnv = process.env): boolean {
  return mailDriver(env) === "smtp" && paidServiceApproved("email", env);
}

/**
 * The public address of the app for links in mail. Never taken from the
 * request's Host header (a forged Host would send recovery links to another
 * site). Outside production it falls back to the local address.
 */
export function appBaseUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const v = env.LAFTA_APP_URL?.trim();
  if (v && /^https?:\/\/[^/\s]+$/.test(v.replace(/\/$/, ""))) return v.replace(/\/$/, "");
  return env.NODE_ENV === "production" ? null : "http://localhost:3000";
}

function eml(id: string, m: Mail): string {
  return [
    `Message-ID: <${id}@lafta.local>`,
    `Date: ${new Date().toUTCString()}`,
    "From: LAFTA <no-reply@lafta.local>",
    `To: ${m.to}`,
    `Subject: =?UTF-8?B?${Buffer.from(m.subject, "utf8").toString("base64")}?=`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    `X-Lafta-Template: ${m.template}`,
    "",
    m.text,
    "",
  ].join("\r\n");
}

export function mailDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.resolve(/* turbopackIgnore: true */ env.LAFTA_MAIL_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), ".lafta-mail"));
}

/** Records the mail and hands it to the configured driver. Never throws for a delivery problem. */
export async function sendMail(m: Mail): Promise<MailResult> {
  const driver = mailDriver();
  const row = await withUser(null, (tx) =>
    tx.query<{ id: string }>(
      "INSERT INTO mail_outbox (to_email, template, driver, status) VALUES ($1, $2, $3, 'pending') RETURNING id",
      [m.to.toLowerCase(), m.template, driver],
    ),
  );
  const id = row.rows[0]!.id;
  let status: MailResult["status"] = "held";
  let note: string | null = null;
  try {
    if (driver === "file") {
      const dir = mailDir();
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await writeFile(path.join(dir, `${Date.now()}-${id}.eml`), eml(id, m), { mode: 0o600 });
      status = "delivered";
      note = "written to the local mail folder";
    } else if (driver === "smtp") {
      note = paidServiceApproved("email")
        ? "no outside mail service is built yet; held"
        : "outside mail is not approved (LAFTA_PAID_SERVICES has no \"email\"); held";
    } else {
      note = "mail is off on this server; held";
    }
  } catch (e) {
    status = "failed";
    note = "could not write the message";
    logError("mail delivery failed", e);
  }
  await withUser(null, (tx) =>
    tx.query("UPDATE mail_outbox SET status = $2, note = $3, delivered_at = CASE WHEN $2 = 'delivered' THEN now() END WHERE id = $1", [id, status, note]),
  );
  return { id, status, driver };
}
