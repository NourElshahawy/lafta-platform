"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import {
  addActivity, completeActivity, convertLead, createLead, createOpportunity, loseLead, moveOpportunity,
  openTicket, qualifyLead, setTicketStatus, type Stage,
} from "@/modules/crm/service";
import { errorMessage, poundsToPiasters, requireSession, zonedToIso } from "../lib";
import { getOrganization } from "@/modules/orgs/service";
import { createPortalLink, revokePortalLinks } from "@/modules/portal/service";

async function run(back: string, ok: string | ((r: unknown) => string), fn: (tx: Tx, ctx: Ctx) => Promise<unknown>): Promise<never> {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const r = await withOrg(user.id, org.id, fn);
    target = `${back}${back.includes("?") ? "&" : "?"}ok=${encodeURIComponent(typeof ok === "function" ? ok(r) : ok)}`;
  } catch (e) {
    target = `${back}${back.includes("?") ? "&" : "?"}error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (f: FormData, fallback: string) => {
  const b = text(f, "back");
  return b.startsWith("/app/") ? b : fallback;
};

export async function addLeadAction(f: FormData) {
  await run("/app/crm", (r) => ((r as { duplicate: boolean }).duplicate ? "العميل المحتمل ده متسجّل قبل كده، مااتكررش." : "اتسجّل العميل المحتمل."), (tx, ctx) =>
    createLead(tx, ctx, {
      name: text(f, "name"),
      phone: text(f, "phone") || null,
      source: (text(f, "source") || "other") as never,
      interest: text(f, "interest"),
    }),
  );
}

export async function qualifyLeadAction(f: FormData) {
  await run("/app/crm", "العميل المحتمل بقى مؤهل.", (tx, ctx) => qualifyLead(tx, ctx, text(f, "leadId")));
}

export async function loseLeadAction(f: FormData) {
  await run("/app/crm", "اتقفل العميل المحتمل.", (tx, ctx) => loseLead(tx, ctx, text(f, "leadId"), text(f, "reason")));
}

export async function convertLeadAction(f: FormData) {
  const title = text(f, "title");
  await run("/app/crm", "اتحوّل لعميل" + (title ? " واتفتحت فرصة بيع." : "."), (tx, ctx) =>
    convertLead(tx, ctx, text(f, "leadId"), title ? { title, value: poundsToPiasters(f.get("value") || "0") } : undefined),
  );
}

export async function addOpportunityAction(f: FormData) {
  await run(back(f, "/app/crm"), "اتفتحت فرصة البيع.", (tx, ctx) =>
    createOpportunity(tx, ctx, {
      customerId: text(f, "customerId"),
      title: text(f, "title"),
      value: poundsToPiasters(f.get("value")),
      expectedClose: text(f, "expectedClose") || null,
    }),
  );
}

export async function moveOpportunityAction(f: FormData) {
  await run(back(f, "/app/crm"), "اتحدّثت المرحلة.", (tx, ctx) =>
    moveOpportunity(tx, ctx, text(f, "opportunityId"), text(f, "stage") as Stage, text(f, "reason") || undefined),
  );
}

export async function addActivityAction(f: FormData) {
  await run(back(f, "/app/crm"), "اتسجّلت المتابعة.", async (tx, ctx) => {
    const org = await getOrganization(tx);
    const date = text(f, "dueDate");
    return addActivity(tx, ctx, {
      customerId: text(f, "customerId"),
      kind: text(f, "kind") as never,
      subject: text(f, "subject"),
      dueAt: date ? zonedToIso(date, text(f, "dueTime") || "10:00", org.timezone) : null,
    });
  });
}

export async function completeActivityAction(f: FormData) {
  await run(back(f, "/app/crm"), "تمام، اتقفلت المتابعة.", (tx, ctx) => completeActivity(tx, ctx, text(f, "activityId")));
}

export async function openTicketAction(f: FormData) {
  await run(back(f, "/app/crm/tickets"), "اتفتحت التذكرة.", (tx, ctx) =>
    openTicket(tx, ctx, {
      customerId: text(f, "customerId"),
      subject: text(f, "subject"),
      body: text(f, "body"),
      channel: (text(f, "channel") || "phone") as never,
      priority: (text(f, "priority") || "normal") as never,
    }),
  );
}

export async function ticketStatusAction(f: FormData) {
  await run(back(f, "/app/crm/tickets"), "اتحدّثت التذكرة.", (tx, ctx) =>
    setTicketStatus(tx, ctx, text(f, "ticketId"), text(f, "status") as never, text(f, "resolution") || undefined),
  );
}

export async function portalLinkAction(f: FormData) {
  const customerId = String(f.get("customerId") ?? "");
  const back = `/app/crm/customers/${customerId}`;
  const { user, org } = await requireSession();
  let target = back;
  try {
    const link = await withOrg(user.id, org.id, (tx, ctx) => createPortalLink(tx, ctx, customerId));
    // Shown once on the customer page, then the cookie expires; the secret never goes in a URL here.
    (await cookies()).set("portal_link_once", link.token, { httpOnly: true, sameSite: "strict", path: back, maxAge: 120, secure: process.env.NODE_ENV === "production" });
    target = `${back}?ok=${encodeURIComponent("اتعمل لينك البوابة. انسخه وابعته للعميل، صالح 30 يوم.")}`;
  } catch (e) {
    target = `${back}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

export async function revokePortalAction(f: FormData) {
  const customerId = String(f.get("customerId") ?? "");
  const back = `/app/crm/customers/${customerId}`;
  const { user, org } = await requireSession();
  let target = back;
  try {
    const n = await withOrg(user.id, org.id, (tx, ctx) => revokePortalLinks(tx, ctx, customerId));
    target = `${back}?ok=${encodeURIComponent(n ? "اتلغت كل لينكات البوابة للعميل ده." : "مفيش لينكات شغالة.")}`;
  } catch (e) {
    target = `${back}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}
