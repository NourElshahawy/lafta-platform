// Rate limits for public and sensitive entry points (sign in, sign up, account
// recovery, store orders, contact forms, uploads). Counters live in Postgres
// (rate_limit_counters), not in this process's memory, so several app servers
// share them. Each check runs in its own short transaction, before the work.
//
// A limit counts hits per key in a fixed window. Keys are hashed before they
// are stored, so an email or an IP address is never kept in clear.
//
// The numbers below are security defaults chosen by engineering, not product
// or pricing decisions. They can be tuned per environment (see LIMITS).
import { createHash, createHmac } from "node:crypto";
import { withUser } from "./db";
import { AppError } from "./errors";

export interface Limit {
  /** Stable name of what is limited, such as "login.email". */
  bucket: string;
  /** Hits allowed in one window. */
  max: number;
  /** Window length in seconds. */
  windowSec: number;
}

const m = (min: number) => min * 60;

/** Every limit the app applies, in one place. */
export const LIMITS = {
  /** Failed sign-ins for one email, from anywhere. Slows password guessing on one account. */
  loginEmail: { bucket: "login.email", max: 10, windowSec: m(15) },
  /** Sign-in attempts from one address, any account. Slows spraying many accounts. */
  loginIp: { bucket: "login.ip", max: 40, windowSec: m(15) },
  /** New accounts from one address. */
  signupIp: { bucket: "signup.ip", max: 5, windowSec: m(60) },
  /** Recovery emails asked for one email. */
  resetEmail: { bucket: "reset.email", max: 3, windowSec: m(60) },
  /** Recovery requests from one address. */
  resetIp: { bucket: "reset.ip", max: 10, windowSec: m(60) },
  /** Using a recovery or invitation link (wrong or right) from one address. */
  tokenIp: { bucket: "token.ip", max: 20, windowSec: m(15) },
  /** Wrong current password when changing it, per account. */
  passwordChange: { bucket: "password.change", max: 5, windowSec: m(15) },
  /** Store orders from one address to one store. */
  storeOrderIp: { bucket: "store.order.ip", max: 10, windowSec: m(10) },
  /** Store orders from one address to all stores together. */
  storeOrderIpAll: { bucket: "store.order.ip.all", max: 30, windowSec: m(10) },
  /** Store orders with one phone number in one store. */
  storeOrderPhone: { bucket: "store.order.phone", max: 5, windowSec: m(10) },
  /** Store orders to one store from everyone together: a ceiling that a forged or missing address cannot get around. */
  storeOrderStore: { bucket: "store.order.store", max: 60, windowSec: m(10) },
  /** Public forms to one company from everyone together (same reason). */
  formTarget: { bucket: "form.target", max: 40, windowSec: m(10) },
  /** Website contact forms, directory questions and portal requests from one address to one company. */
  formIp: { bucket: "form.ip", max: 5, windowSec: m(10) },
  /** The same, from one address to all companies together. */
  formIpAll: { bucket: "form.ip.all", max: 20, windowSec: m(10) },
  /** Invoice or receipt uploads by one person in one company (the daily company cap stays in the service). */
  uploadUser: { bucket: "upload.user", max: 30, windowSec: m(10) },
  /** Invitations sent by one person in one company. */
  inviteUser: { bucket: "invite.user", max: 30, windowSec: m(60) },
} as const satisfies Record<string, Limit>;

function keyHash(bucket: string, key: string): string {
  const secret = process.env.LAFTA_SECRET_KEY;
  const k = `${bucket}\u0000${key.trim().toLowerCase()}`;
  return secret
    ? createHmac("sha256", secret).update(k).digest("hex")
    : createHash("sha256").update(k).digest("hex");
}

function windowStart(now: number, windowSec: number): Date {
  return new Date(Math.floor(now / 1000 / windowSec) * windowSec * 1000);
}

export interface LimitState {
  allowed: boolean;
  hits: number;
  retryAfterSec: number;
}

/** Counts one hit for the key and says whether it is still within the limit. */
export async function hit(limit: Limit, key: string, now = Date.now()): Promise<LimitState> {
  const start = windowStart(now, limit.windowSec);
  const end = start.getTime() + limit.windowSec * 1000;
  const r = await withUser(null, (tx) =>
    tx.query<{ hits: number }>(
      `INSERT INTO rate_limit_counters (bucket, key_hash, window_start, hits, expires_at)
       VALUES ($1, $2, $3, 1, $4)
       ON CONFLICT (bucket, key_hash, window_start) DO UPDATE SET hits = rate_limit_counters.hits + 1
       RETURNING hits`,
      [limit.bucket, keyHash(limit.bucket, key), start, new Date(end)],
    ),
  );
  const hits = r.rows[0]!.hits;
  return { allowed: hits <= limit.max, hits, retryAfterSec: Math.max(1, Math.ceil((end - now) / 1000)) };
}

/** Reads the count without adding to it (used to stop sign-in before checking a password). */
export async function peek(limit: Limit, key: string, now = Date.now()): Promise<LimitState> {
  const start = windowStart(now, limit.windowSec);
  const end = start.getTime() + limit.windowSec * 1000;
  const r = await withUser(null, (tx) =>
    tx.query<{ hits: number }>(
      "SELECT hits FROM rate_limit_counters WHERE bucket = $1 AND key_hash = $2 AND window_start = $3",
      [limit.bucket, keyHash(limit.bucket, key), start],
    ),
  );
  const hits = r.rows[0]?.hits ?? 0;
  return { allowed: hits < limit.max, hits, retryAfterSec: Math.max(1, Math.ceil((end - now) / 1000)) };
}

export class RateLimitedError extends AppError {
  constructor(public readonly retryAfterSec: number) {
    super(429, "rate_limited", "too many attempts, try again later");
  }
}

/** Counts a hit on every limit given and throws 429 when any is over. */
export async function enforce(checks: { limit: Limit; key: string | null | undefined }[]): Promise<void> {
  let retry = 0;
  for (const c of checks) {
    if (!c.key) continue;
    const s = await hit(c.limit, c.key);
    if (!s.allowed) retry = Math.max(retry, s.retryAfterSec);
  }
  if (retry) throw new RateLimitedError(retry);
}

/** Throws 429 when any of the limits is already used up, without counting. */
export async function assertNotLimited(checks: { limit: Limit; key: string | null | undefined }[]): Promise<void> {
  let retry = 0;
  for (const c of checks) {
    if (!c.key) continue;
    const s = await peek(c.limit, c.key);
    if (!s.allowed) retry = Math.max(retry, s.retryAfterSec);
  }
  if (retry) throw new RateLimitedError(retry);
}

/** Deletes windows that have ended (called by the scheduled job). */
export async function pruneRateLimits(): Promise<number> {
  const r = await withUser(null, (tx) => tx.query("DELETE FROM rate_limit_counters WHERE expires_at < now() - interval '1 hour'"));
  return r.rowCount ?? 0;
}

/**
 * The visitor's address, from the proxy header. On a host such as Vercel the
 * first x-forwarded-for entry is set by the platform. Without a trusted proxy
 * it can be forged, which is why every public limit is paired with one that
 * does not depend on the address (per account, per phone, per company).
 * LAFTA_CLIENT_IP_HEADER picks another header (for example cf-connecting-ip).
 */
export function clientIp(headers: Pick<Headers, "get">): string | null {
  const name = (process.env.LAFTA_CLIENT_IP_HEADER ?? "x-forwarded-for").toLowerCase();
  const raw = headers.get(name) ?? headers.get("x-real-ip") ?? "";
  const first = raw.split(",")[0]!.trim();
  // No address: the address limits are skipped (all unknown visitors would
  // otherwise share one counter); the other limits still apply.
  return first && first.length <= 64 ? first : null;
}

/** "scope:value" keys, or null when the value is missing (that limit is then skipped). */
export const keyOf = (...parts: (string | null | undefined)[]): string | null =>
  parts.every((p) => p) ? parts.join(":") : null;

// ------------------------------------------------- the public entry points --

/** A visitor's order in an online store: per address and store, per address overall, per phone and store. */
export function limitStoreOrder(headers: Pick<Headers, "get">, slug: string, phone: unknown): Promise<void> {
  const ip = clientIp(headers);
  const digits = typeof phone === "string" ? phone.replace(/\D/g, "") : "";
  return enforce([
    { limit: LIMITS.storeOrderIp, key: keyOf(slug, ip) },
    { limit: LIMITS.storeOrderIpAll, key: ip },
    { limit: LIMITS.storeOrderPhone, key: keyOf(slug, digits || null) },
    { limit: LIMITS.storeOrderStore, key: slug },
  ]);
}

/** A visitor's form (website contact, directory question, portal request): per address and target, per address overall. */
export function limitPublicForm(headers: Pick<Headers, "get">, target: string): Promise<void> {
  const ip = clientIp(headers);
  return enforce([
    { limit: LIMITS.formIp, key: keyOf(target, ip) },
    { limit: LIMITS.formIpAll, key: ip },
    { limit: LIMITS.formTarget, key: target },
  ]);
}

/** One person uploading invoice or receipt files in one company. */
export function limitUpload(orgId: string, userId: string): Promise<void> {
  return enforce([{ limit: LIMITS.uploadUser, key: keyOf(orgId, userId) }]);
}
