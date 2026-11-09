// Users, passwords and sessions. A session cookie holds a random token; the
// database holds only its sha256, so a leaked database cannot sign anyone in.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import type { Tx } from "@/server/kernel/db";
import { AppError, conflict } from "@/server/kernel/errors";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_DAYS = 30;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, saltB64, keyB64] = stored.split("$");
  if (algo !== "scrypt" || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, "base64");
  const actual = await scrypt(password, Buffer.from(saltB64, "base64"), expected.length);
  return timingSafeEqual(expected, actual);
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export const passwordSchema = z.string().min(8, "password must be at least 8 characters").max(200);
export const emailSchema = z.email().transform((e) => e.trim().toLowerCase());

export interface User {
  id: string;
  email: string;
  name: string;
}

export async function createUser(
  tx: Tx,
  input: { email: string; name: string; password: string | null; phone?: string | null },
): Promise<User> {
  const email = emailSchema.parse(input.email.trim().toLowerCase());
  if (input.password !== null) passwordSchema.parse(input.password);
  const existing = await tx.query("SELECT 1 FROM users WHERE email = $1", [email]);
  if (existing.rowCount) throw conflict("email_taken", "an account with this email already exists");
  const hash = input.password === null ? null : await hashPassword(input.password);
  const r = await tx.query<User>(
    `INSERT INTO users (email, name, phone, password_hash) VALUES ($1, $2, $3, $4)
     RETURNING id, email, name`,
    [email, input.name.trim(), input.phone ?? null, hash],
  );
  return r.rows[0]!;
}

export async function findUserByEmail(tx: Tx, email: string): Promise<User | null> {
  const r = await tx.query<User>("SELECT id, email, name FROM users WHERE email = $1", [
    email.trim().toLowerCase(),
  ]);
  return r.rows[0] ?? null;
}

export async function signIn(tx: Tx, email: string, password: string): Promise<{ user: User; token: string }> {
  const r = await tx.query<User & { password_hash: string | null }>(
    "SELECT id, email, name, password_hash FROM users WHERE email = $1",
    [email.trim().toLowerCase()],
  );
  const row = r.rows[0];
  // Same answer for "no such user" and "wrong password".
  if (!row || !row.password_hash || !(await verifyPassword(password, row.password_hash))) {
    throw new AppError(401, "bad_credentials", "wrong email or password");
  }
  const token = await createSession(tx, row.id);
  return { user: { id: row.id, email: row.email, name: row.name }, token };
}

export async function createSession(tx: Tx, userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await tx.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(days => $3))`,
    [userId, hashToken(token), SESSION_DAYS],
  );
  return token;
}

export async function userForSession(tx: Tx, token: string): Promise<User | null> {
  if (!token) return null;
  const r = await tx.query<User>(
    `SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  return r.rows[0] ?? null;
}

export async function signOut(tx: Tx, token: string): Promise<void> {
  await tx.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
}

/** Deletes ended sessions and recovery links that ended more than a day ago (called by the scheduled job). */
export async function pruneExpiredAuth(): Promise<{ sessions: number; resetLinks: number }> {
  const { withUser } = await import("@/server/kernel/db");
  return withUser(null, async (tx) => {
    const sessions = await tx.query("DELETE FROM sessions WHERE expires_at < now()");
    const links = await tx.query("DELETE FROM password_resets WHERE expires_at < now() - interval '1 day'");
    return { sessions: sessions.rowCount ?? 0, resetLinks: links.rowCount ?? 0 };
  });
}
