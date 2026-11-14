"use server";

// Form actions for the company settings screens (integrations).
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withNewOrg, withOrg } from "@/server/kernel/db";
import { inviteMember, resendInvitation, revokeInvitation } from "@/modules/identity/accounts";
import { createBranch, createOrganization, newOrgId, setActivities, setMemberStatus, type Activity, setCompanyLogo } from "@/modules/orgs/service";
import { addException, removeException, setSellingRights } from "@/modules/orgs/exceptions";
import { setProductEnabled } from "@/modules/products/activation";
import { saveSystemsSelection } from "@/modules/products/catalog";
import { activateBranch, assignBranch, deactivateBranch, isBranchProduct, unassignBranch } from "@/modules/products/branches";
import { invalid } from "@/server/kernel/errors";
import { setVatStatus } from "@/modules/tax/status";
import { removeIntegration, saveWhatsApp, savePaymob, verifyIntegration, type Provider } from "@/modules/integrations/service";
import { errorMessage, INVITE_LINK_COOKIE, ORG_COOKIE, requireSession } from "../lib";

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

/** The owner's answer to «مسجّل في القيمة المضافة؟», from the selling page or the company's settings. */
export async function vatStatusAction(f: FormData) {
  const back = ({ pos: "/app/erp/pos", company: "/app/settings/company", sales: "/app/erp/sales" } as Record<string, string>)[text(f, "back")] ?? "/app/settings/company";
  const status = text(f, "status");
  await runIn(back, status === "registered" ? "اتسجّل: المحل مسجّل في القيمة المضافة." : "اتسجّل: المحل مش مسجّل في القيمة المضافة، وفواتيرك من غير ضريبة.", (tx, ctx) => setVatStatus(tx, ctx, status));
}

export async function addBranchAction(f: FormData) {
  await runIn("/app/settings/company", "اتضاف الفرع.", (tx, ctx) => createBranch(tx, ctx, { name: text(f, "name"), address: text(f, "address") || null }));
}

async function showLinkOnce(link: string | null) {
  if (!link) return;
  (await cookies()).set(INVITE_LINK_COOKIE, link, { httpOnly: true, sameSite: "strict", path: "/app/settings/team", maxAge: 120, secure: process.env.NODE_ENV === "production" });
}

export async function addMemberAction(f: FormData) {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const r = await inviteMember(user.id, org.id, {
      name: text(f, "name"), email: text(f, "email"), roleKey: text(f, "roleKey"), branchId: text(f, "branchId") || null,
    });
    await showLinkOnce(r.link);
    target = `/app/settings/team?ok=${encodeURIComponent(r.status === "invited" ? "اتعملتله دعوة. ابعتله الرابط اللي تحت." : "اتضاف للفريق (عنده حساب في لفتة بالفعل).")}`;
  } catch (e) {
    target = `/app/settings/team?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

export async function invitationAction(f: FormData) {
  const { user, org } = await requireSession();
  const m = text(f, "membershipId");
  let target: string;
  try {
    if (text(f, "action") === "revoke") {
      await withOrg(user.id, org.id, (tx, ctx) => revokeInvitation(tx, ctx, m));
      target = `/app/settings/team?ok=${encodeURIComponent("الدعوة اتلغت، والرابط القديم بطّل يشتغل.")}`;
    } else {
      const r = await resendInvitation(user.id, org.id, m);
      await showLinkOnce(r.link);
      target = `/app/settings/team?ok=${encodeURIComponent("اتعمل رابط دعوة جديد، والقديم بطّل يشتغل.")}`;
    }
  } catch (e) {
    target = `/app/settings/team?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

export async function addExceptionAction(f: FormData) {
  const m = text(f, "membershipId");
  const until = text(f, "until");
  await runIn(`/app/settings/team/${m}`, "اتحفظ الاستثناء.", (tx, ctx) => addException(tx, ctx, {
    membershipId: m, permission: text(f, "permission") as never, effect: text(f, "effect") === "allow" ? "allow" : "deny",
    branchId: text(f, "branchId") || null, reason: text(f, "reason"), expiresAt: until ? new Date(`${until}T23:59:59Z`).toISOString() : null,
  }));
}

/** The shop's logo on its printed documents: a new picture, or none. */
export async function companyLogoAction(f: FormData) {
  const remove = f.get("remove") === "1";
  await runIn("/app/settings/company", remove ? "اتشال اللوجو." : "اتحفظ اللوجو. هيظهر على الفواتير والإيصالات المطبوعة.", (tx, ctx) =>
    setCompanyLogo(tx, ctx, remove ? null : text(f, "logo")));
}

/** The two selling rights of a member, each as its own box was left (P2-PERM-01/02). */
export async function sellingRightsAction(f: FormData) {
  const m = text(f, "membershipId");
  await runIn(`/app/settings/team/${m}`, "اتحفظت صلاحيات البيع بالآجل والتحصيل.", (tx, ctx) =>
    setSellingRights(tx, ctx, { membershipId: m, credit: f.get("credit") === "on", collect: f.get("collect") === "on" }));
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

/** Switches one product on or off for the company (org.manage; data is kept). */
/** The owner's choice of systems, saved in one go (D-SYSTEMS-CATALOG-001). */
export async function saveSystemsAction(f: FormData) {
  const { user, org } = await requireSession();
  const welcome = text(f, "welcome") === "1";
  let target: string;
  try {
    const r = await withOrg(user.id, org.id, (tx, ctx) => saveSystemsSelection(tx, ctx, { products: f.getAll("product").map(String) as never }));
    const msg = `اتحفظ اختيارك: ${r.on} نظام مفعّل. تقدر تغيّره في أي وقت من الإعدادات.`;
    // The side menu lists the company's systems: draw it again now, not on the next full load.
    revalidatePath("/app", "layout");
    target = `${welcome ? "/app" : "/app/settings/systems"}?ok=${encodeURIComponent(msg)}`;
  } catch (e) {
    target = `/app/settings/systems?${welcome ? "welcome=1&" : ""}error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

export async function productSwitchAction(f: FormData) {
  const { user, org } = await requireSession();
  const enabled = text(f, "enabled") === "1";
  const go = (kind: "ok" | "error", msg: string) => `/app/settings/systems?${kind}=${encodeURIComponent(msg)}`;
  let target = go("ok", enabled ? "المنتج اتفعّل." : "المنتج اتقفل. بياناته محفوظة.");
  try {
    await withOrg(user.id, org.id, (tx, ctx) => setProductEnabled(tx, ctx, { product: text(f, "product") as never, enabled }));
    revalidatePath("/app", "layout");
  } catch (e) {
    target = go("error", errorMessage(e));
  }
  redirect(target);
}
