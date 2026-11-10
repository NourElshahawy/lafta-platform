// A company's own accounts with outside services. WhatsApp Business sends
// booking reminders to customers; Paymob credentials are kept and checked so
// card payments can be switched on. Secrets are encrypted before they reach
// the database and are never shown again, only their last four characters.
import { z } from "zod";
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import { requireInAnyBranch } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, notFound } from "@/server/kernel/errors";
import { decryptSecret, encryptSecret } from "@/server/kernel/secrets";
import { paidServiceApproved, type PaidService } from "@/server/kernel/cost-policy";
import { paymobCheck, ProviderError, whatsappCheck, type Http } from "./providers";

export type Provider = "whatsapp" | "paymob";

/** The approval each provider needs before this server may call it at all (decision D-COST-001). */
export const PROVIDER_SERVICE: Record<Provider, PaidService> = { whatsapp: "whatsapp", paymob: "payments" };

const ctxOf = (orgId: string, p: Provider) => `${orgId}:${p}`;
const hint = (s: string) => (s.length > 4 ? `…${s.slice(-4)}` : "…");

export const whatsappSchema = z.object({
  phoneNumberId: z.string().trim().regex(/^\d{5,25}$/),
  /** Leave empty to keep the saved token. */
  token: z.string().trim().max(1000).default(""),
  reminderTemplate: z.string().trim().regex(/^[a-z0-9_]{1,512}$/).or(z.literal("")).default(""),
  language: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/).default("ar"),
  bookingReminders: z.boolean().default(false),
});

export const paymobSchema = z.object({
  apiKey: z.string().trim().max(2000).default(""),
  hmacSecret: z.string().trim().max(200).default(""),
  integrationId: z.string().trim().regex(/^\d{1,12}$/),
  iframeId: z.string().trim().regex(/^\d{1,12}$/).or(z.literal("")).default(""),
});

async function existingSecret(tx: Tx, p: Provider): Promise<string | null> {
  const r = await tx.query<{ secret_enc: string | null }>("SELECT secret_enc FROM integrations WHERE provider = $1", [p]);
  return r.rows[0]?.secret_enc ?? null;
}

async function upsert(tx: Tx, ctx: Ctx, p: Provider, config: object, secret: string | null, secretHint: string | null): Promise<void> {
  await tx.query(
    `INSERT INTO integrations (org_id, provider, config, secret_enc, secret_hint, status, updated_by)
     VALUES ($1, $2, $3, $4, coalesce($5, ''), 'unverified', $6)
     ON CONFLICT (org_id, provider) DO UPDATE SET config = EXCLUDED.config,
       secret_enc = coalesce($4, integrations.secret_enc), secret_hint = coalesce($5, integrations.secret_hint),
       status = 'unverified', last_error = NULL, verified_at = NULL, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [ctx.orgId, p, JSON.stringify(config), secret, secretHint, ctx.userId],
  );
  await audit(tx, ctx, "integration.save", "integration", ctx.orgId, { provider: p, newSecret: secret !== null });
}

export async function saveWhatsApp(tx: Tx, ctx: Ctx, input: z.input<typeof whatsappSchema>): Promise<void> {
  requireInAnyBranch(ctx.access, "integrations.manage");
  const d = whatsappSchema.parse(input);
  if (!d.token && !(await existingSecret(tx, "whatsapp"))) throw new AppError(400, "secret_required", "the access token is required");
  if (d.bookingReminders && !d.reminderTemplate) throw new AppError(400, "template_required", "name the approved reminder template");
  await upsert(tx, ctx, "whatsapp",
    { phoneNumberId: d.phoneNumberId, reminderTemplate: d.reminderTemplate, language: d.language, bookingReminders: d.bookingReminders },
    d.token ? encryptSecret(d.token, ctxOf(ctx.orgId, "whatsapp")) : null, d.token ? hint(d.token) : null);
}

export async function savePaymob(tx: Tx, ctx: Ctx, input: z.input<typeof paymobSchema>): Promise<void> {
  requireInAnyBranch(ctx.access, "integrations.manage");
  const d = paymobSchema.parse(input);
  const prior = await existingSecret(tx, "paymob");
  if ((!d.apiKey || !d.hmacSecret) && !prior) throw new AppError(400, "secret_required", "the API key and HMAC secret are required");
  let sealed: string | null = null;
  if (d.apiKey || d.hmacSecret) {
    const old = prior ? (JSON.parse(decryptSecret(prior, ctxOf(ctx.orgId, "paymob"))) as { apiKey: string; hmacSecret: string }) : { apiKey: "", hmacSecret: "" };
    const next = { apiKey: d.apiKey || old.apiKey, hmacSecret: d.hmacSecret || old.hmacSecret };
    if (!next.apiKey || !next.hmacSecret) throw new AppError(400, "secret_required", "the API key and HMAC secret are required");
    sealed = encryptSecret(JSON.stringify(next), ctxOf(ctx.orgId, "paymob"));
  }
  await upsert(tx, ctx, "paymob", { integrationId: d.integrationId, iframeId: d.iframeId }, sealed, d.apiKey ? hint(d.apiKey) : null);
}

export async function removeIntegration(tx: Tx, ctx: Ctx, p: Provider): Promise<void> {
  requireInAnyBranch(ctx.access, "integrations.manage");
  await tx.query("DELETE FROM integrations WHERE provider = $1", [p]);
  await audit(tx, ctx, "integration.remove", "integration", ctx.orgId, { provider: p });
}

export interface IntegrationView {
  provider: Provider; config: Record<string, unknown>; secretHint: string; status: "unverified" | "connected" | "failed";
  lastError: string | null; verifiedAt: string | null; updatedAt: string;
}

export async function listIntegrations(tx: Tx, ctx: Ctx): Promise<IntegrationView[]> {
  requireInAnyBranch(ctx.access, "integrations.manage");
  const r = await tx.query<{
    provider: Provider; config: Record<string, unknown>; secret_hint: string; status: IntegrationView["status"];
    last_error: string | null; verified_at: Date | null; updated_at: Date;
  }>("SELECT provider, config, secret_hint, status, last_error, verified_at, updated_at FROM integrations ORDER BY provider");
  return r.rows.map((x) => ({
    provider: x.provider, config: x.config, secretHint: x.secret_hint, status: x.status, lastError: x.last_error,
    verifiedAt: x.verified_at?.toISOString() ?? null, updatedAt: x.updated_at.toISOString(),
  }));
}

export interface WhatsAppAccount { phoneNumberId: string; token: string; reminderTemplate: string; language: string; bookingReminders: boolean; connected: boolean }

/** The company's WhatsApp account with its token, for sending. Server-side only; never returned to a browser. */
export async function whatsappAccount(tx: Tx): Promise<WhatsAppAccount | null> {
  const r = await tx.query<{ org_id: string; config: Omit<WhatsAppAccount, "token" | "connected">; secret_enc: string | null; status: string }>(
    "SELECT org_id, config, secret_enc, status FROM integrations WHERE provider = 'whatsapp'",
  );
  const x = r.rows[0];
  if (!x?.secret_enc) return null;
  return { ...x.config, token: decryptSecret(x.secret_enc, ctxOf(x.org_id, "whatsapp")), connected: x.status === "connected" };
}

/**
 * Checks the saved credentials with the service itself and records the
 * result. The outside call happens between two short transactions. Refused
 * with `paid_service_off` (and no outside call) until the founder approved
 * that service in LAFTA_PAID_SERVICES.
 */
export async function verifyIntegration(userId: string, orgId: string, p: Provider, http: Http = fetch): Promise<"connected" | "failed"> {
  const creds = await withOrg(userId, orgId, async (tx, ctx) => {
    requireInAnyBranch(ctx.access, "integrations.manage");
    if (!paidServiceApproved(PROVIDER_SERVICE[p])) {
      throw new AppError(403, "paid_service_off", "this outside service is switched off until its cost is approved");
    }
    const r = await tx.query<{ config: Record<string, string>; secret_enc: string | null }>(
      "SELECT config, secret_enc FROM integrations WHERE provider = $1", [p],
    );
    if (!r.rows[0]?.secret_enc) throw notFound("integration");
    return { config: r.rows[0].config, secret: decryptSecret(r.rows[0].secret_enc, ctxOf(orgId, p)) };
  });
  let error: string | null = null;
  let extra: Record<string, string> = {};
  try {
    if (p === "whatsapp") extra = { displayNumber: await whatsappCheck(http, creds.config.phoneNumberId!, creds.secret) };
    else await paymobCheck(http, (JSON.parse(creds.secret) as { apiKey: string }).apiKey);
  } catch (e) {
    if (!(e instanceof ProviderError)) throw e;
    error = e.code;
  }
  return withOrg(userId, orgId, async (tx, ctx) => {
    await tx.query(
      `UPDATE integrations SET status = $2, last_error = $3, verified_at = CASE WHEN $3::text IS NULL THEN now() END,
              config = config || $4::jsonb WHERE provider = $1`,
      [p, error ? "failed" : "connected", error, JSON.stringify(extra)],
    );
    await audit(tx, ctx, "integration.verify", "integration", orgId, { provider: p, error });
    return error ? "failed" : "connected";
  });
}
