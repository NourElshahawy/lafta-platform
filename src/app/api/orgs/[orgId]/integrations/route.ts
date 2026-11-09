import { orgRoute } from "@/server/kernel/http";
import { invalid } from "@/server/kernel/errors";
import { listIntegrations, removeIntegration, savePaymob, saveWhatsApp } from "@/modules/integrations/service";

const providerOf = (v: unknown) => {
  if (v === "whatsapp" || v === "paymob") return v;
  throw invalid("provider must be whatsapp or paymob");
};

/** The company's integrations. Secrets are never returned, only their last four characters. */
export const GET = orgRoute(async ({ tx, ctx }) => ({ integrations: await listIntegrations(tx, ctx) }));
/** Saves one integration: { provider: "whatsapp" | "paymob", ...fields }. An empty secret keeps the saved one. */
export const POST = orgRoute(async ({ tx, ctx, body }) => {
  const p = providerOf(body.provider);
  if (p === "whatsapp") await saveWhatsApp(tx, ctx, body as never);
  else await savePaymob(tx, ctx, body as never);
  return { ok: true };
});
/** Removes one integration and its secret: { provider }. */
export const DELETE = orgRoute(async ({ tx, ctx, body }) => {
  await removeIntegration(tx, ctx, providerOf(body.provider));
  return { ok: true };
});
