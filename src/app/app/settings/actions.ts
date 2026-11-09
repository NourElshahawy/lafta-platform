"use server";

// Form actions for the company settings screens (integrations).
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withNewOrg, withOrg } from "@/server/kernel/db";
import { addMember, createBranch, createOrganization, newOrgId, setActivities, setMemberStatus, type Activity } from "@/modules/orgs/service";
import { addException, removeException } from "@/modules/orgs/exceptions";
import { activateBranch, assignBranch, deactivateBranch, isBranchProduct, unassignBranch } from "@/modules/products/branches";
import { invalid } from "@/server/kernel/errors";
import { removeIntegration, saveWhatsApp, savePaymob, verifyIntegration, type Provider } from "@/modules/integrations/service";
import { errorMessage, ORG_COOKIE, requireSession } from "../lib";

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

const company = (kind: "ok" | "error", msg: string) => `/app/settings/company?${kind}=${encodeURIComponent(msg)}`;

export async function saveActivitiesAction(f: FormData) {
  const { user, org } = await requireSession();
  let target = company("ok", "اتحفظت الأنشطة.");
  try {
    await withOrg(user.id, org.id, (tx, ctx) => setActivities(tx, ctx, {
      primary: text(f, "primary") as Activity, secondary: f.getAll("secondary").map(String) as Activity[],
    }));
  } catch (e) {
    target = company("error", errorMessage(e));
  }
  redirect(target);
}

/** Creates another company with the person as its owner and switches to it. */
export async function createCompanyAction(f: FormData) {
  const { user } = await requireSession();
  const orgId = newOrgId();
  try {
    await withNewOrg(user.id, orgId, (tx) => createOrganization(tx, user.id, orgId, {
      name: text(f, "name"), businessType: text(f, "businessType") as Activity, branchName: text(f, "branchName") || null,
    }));
  } catch (e) {
    redirect(company("error", errorMessage(e)));
  }
  (await cookies()).set(ORG_COOKIE, orgId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  redirect("/app?ok=" + encodeURIComponent("اتعملت الشركة الجديدة وفتحناها."));
}

async function runIn(back: string, ok: string, fn: Parameters<typeof withOrg>[2]): Promise<never> {
  const { user, org } = await requireSession();
  let target = `${back}?ok=${encodeURIComponent(ok)}`;
  try {
    await withOrg(user.id, org.id, fn);
  } catch (e) {
    target = `${back}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

export async function addBranchAction(f: FormData) {
  await runIn("/app/settings/company", "اتضاف الفرع.", (tx, ctx) => createBranch(tx, ctx, { name: text(f, "name"), address: text(f, "address") || null }));
}

export async function addMemberAction(f: FormData) {
  await runIn("/app/settings/team", "اتضاف للفريق.", (tx, ctx) => addMember(tx, ctx, {
    name: text(f, "name"), email: text(f, "email"), roleKey: text(f, "roleKey"), branchId: text(f, "branchId") || null,
  }));
}

export async function addExceptionAction(f: FormData) {
  const m = text(f, "membershipId");
  const until = text(f, "until");
  await runIn(`/app/settings/team/${m}`, "اتحفظ الاستثناء.", (tx, ctx) => addException(tx, ctx, {
    membershipId: m, permission: text(f, "permission") as never, effect: text(f, "effect") === "allow" ? "allow" : "deny",
    branchId: text(f, "branchId") || null, reason: text(f, "reason"), expiresAt: until ? new Date(`${until}T23:59:59Z`).toISOString() : null,
  }));
}

export async function removeExceptionAction(f: FormData) {
  await runIn(`/app/settings/team/${text(f, "membershipId")}`, "اتشال الاستثناء.", (tx, ctx) => removeException(tx, ctx, text(f, "id")));
}

export async function setMemberStatusAction(f: FormData) {
  const m = text(f, "membershipId");
  const status = text(f, "status") === "active" ? "active" : "suspended";
  await runIn(`/app/settings/team/${m}`, status === "active" ? "رجع للشغل." : "اتوقف عن الشغل.", (tx, ctx) => setMemberStatus(tx, ctx, m, status));
}

export async function productBranchAction(f: FormData) {
  const product = text(f, "product");
  const branchId = text(f, "branchId");
  const op = text(f, "op");
  const ok = { assign: "اتربط الفرع. لسه مش ظاهر للعملاء.", activate: "الفرع بقى ظاهر للعملاء.", deactivate: "الفرع اتخفى عن العملاء.", unassign: "اتشال الربط." }[op] ?? "تمام.";
  await runIn("/app/settings/products", ok, async (tx, ctx) => {
    if (!isBranchProduct(product)) throw invalid("unknown product");
    if (op === "assign") await assignBranch(tx, ctx, product, branchId);
    else if (op === "activate") await activateBranch(tx, ctx, product, branchId);
    else if (op === "deactivate") await deactivateBranch(tx, ctx, product, branchId);
    else if (op === "unassign") await unassignBranch(tx, ctx, product, branchId);
    else throw invalid("unknown step");
  });
}
