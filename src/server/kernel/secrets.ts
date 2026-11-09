// Encrypts secrets the app keeps for a company (an API key for WhatsApp or
// Paymob) with AES-256-GCM. The key lives only in the server's environment
// (LAFTA_SECRET_KEY, 32 bytes in base64); the database holds ciphertext.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { AppError } from "./errors";

function key(): Buffer {
  const raw = process.env.LAFTA_SECRET_KEY ?? "";
  const k = Buffer.from(raw, "base64");
  if (k.length !== 32) throw new AppError(503, "no_secret_key", "LAFTA_SECRET_KEY is not set on the server");
  return k;
}

export function hasSecretKey(): boolean {
  try { key(); return true; } catch { return false; }
}

/** "v1.<iv>.<tag>.<ciphertext>" in base64url. `context` (company and provider) is bound in, so a value cannot be moved to another row. */
export function encryptSecret(plain: string, context: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(context));
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decryptSecret(sealed: string, context: string): string {
  const [v, iv, tag, data] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new AppError(500, "bad_secret", "stored secret is not readable");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAAD(Buffer.from(context));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}
