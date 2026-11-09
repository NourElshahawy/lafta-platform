"use server";

// Form actions for the company settings screens (integrations).
import { redirect } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { removeIntegration, saveWhatsApp, savePaymob, verifyIntegration, type Provider } from "@/modules/integrations/service";
import { errorMessage, requireSession } from "../lib";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (kind: "ok" | "error", msg: string) => `/app/settings/integrations?${kind}=${encodeURIComponent(msg)}`;
const provider = (f: FormData): Provider => (text(f, "provider") === "paymob" ? "paymob" : "whatsapp");

export async function saveWhatsAppAction(f: FormData) {
  const { user, org } = await requireSession();
  let target = back("ok", "اتحفظ. دوس «جرّب الربط» عشان نتأكد إنه شغال.");
  try {
    await withOrg(user.id, org.id, (tx, ctx) => saveWhatsApp(tx, ctx, {
      phoneNumberId: text(f, "phoneNumberId"), token: text(f, "token"), reminderTemplate: text(f, "reminderTemplate"),
      language: text(f, "language") || "ar", bookingReminders: f.get("bookingReminders") === "on",
    }));
  } catch (e) {
    target = back("error", errorMessage(e));
  }
  redirect(target);
}

export async function savePaymobAction(f: FormData) {
  const { user, org } = await requireSession();
  let target = back("ok", "اتحفظ. دوس «جرّب الربط» عشان نتأكد إنه شغال.");
  try {
    await withOrg(user.id, org.id, (tx, ctx) => savePaymob(tx, ctx, {
      apiKey: text(f, "apiKey"), hmacSecret: text(f, "hmacSecret"), integrationId: text(f, "integrationId"), iframeId: text(f, "iframeId"),
    }));
  } catch (e) {
    target = back("error", errorMessage(e));
  }
  redirect(target);
}

export async function verifyIntegrationAction(f: FormData) {
  const { user, org } = await requireSession();
  const p = provider(f);
  let target: string;
  try {
    const status = await verifyIntegration(user.id, org.id, p);
    target = status === "connected" ? back("ok", "الربط شغال.") : back("error", "الربط مانجحش. شوف السبب تحت.");
  } catch (e) {
    target = back("error", errorMessage(e));
  }
  redirect(target);
}

export async function removeIntegrationAction(f: FormData) {
  const { user, org } = await requireSession();
  let target = back("ok", "اتشال الربط ومسحنا المفتاح.");
  try {
    await withOrg(user.id, org.id, (tx, ctx) => removeIntegration(tx, ctx, provider(f)));
  } catch (e) {
    target = back("error", errorMessage(e));
  }
  redirect(target);
}
