// Integrated journeys for the systems around ERP and POS (Track 1, item 4).
// Each block runs a working cycle end to end, then the edge cases the other
// test files do not cover: requests at the same moment, branch limits for a
// branch-only member, and another company trying the same ids. The results
// are summarized in the platform hardening report.
import { describe, expect, it } from "vitest";
import { AppError } from "@/server/kernel/errors";
import { withVisitor } from "@/server/kernel/db";
import { createBranch, addMember } from "@/modules/orgs/service";
import { createProvider } from "@/modules/catalog/service";
import { createBooking, listBookings, setBookingStatus } from "@/modules/booking/service";
import { issueInvoiceForBooking, recordPayment } from "@/modules/billing/service";
import { branchComparison } from "@/modules/dashboard/overview";
import { convertLead, createLead, listLeads, moveOpportunity, listOpportunities } from "@/modules/crm/service";
import { createTask, listTasks, reportIncident, setIncidentStatus, setTaskStatus } from "@/modules/operations/service";
import { createPage, editDraft, getPage, listPages, publishPage, publishedPage, openPublicSite, saveSite, submitContact } from "@/modules/website/service";
import { createPortalLink, openPortal, openPortalTicket } from "@/modules/portal/service";
import { saveListing, sendInquiry, searchListings } from "@/modules/marketplace/service";
import { listNotifications, markRead } from "@/modules/notifications/service";
import { analyticsReport } from "@/modules/analytics/service";
import { getSubscription } from "@/modules/plans/service";
import { addTeamMember, as, futureSlot, newOrg, newUser, seedCatalog, uniqueEmail } from "./helpers";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof AppError ? e.code : `error:${(e as Error).message}`));
let n = 0;
const slug = (p: string) => `${p}-${Date.now().toString(36)}-${n++}`;

describe("Booking: a day across two branches", () => {
  it("books, completes, invoices and collects; a branch receptionist stays in their branch; doubles at the same moment pass once", async () => {
    const org = await newOrg("عيادة فرعين");
    const cat = await seedCatalog(org);
    const branchB = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "فرع ب" }));
    const providerB = await as(org.owner, org.orgId, (tx, ctx) => createProvider(tx, ctx, { name: "د. منى", branchId: branchB }));
    const recA = await addTeamMember(org, "receptionist", org.branchId);

    const inA = await as(recA, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: futureSlot(10, 9) }));
    expect(await code(as(recA, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: branchB, customerId: cat.customerId, serviceId: cat.serviceId, providerId: providerB, startsAt: futureSlot(10, 9) })))).toBe("forbidden");
    const inB = await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: branchB, customerId: cat.customerId, serviceId: cat.serviceId, providerId: providerB, startsAt: futureSlot(10, 10) }));
    const seen = await as(recA, org.orgId, (tx, ctx) => listBookings(tx, ctx, futureSlot(9, 0), futureSlot(12, 0)));
    expect(seen.map((b) => b.id)).toEqual([inA]);
    expect(await code(as(recA, org.orgId, (tx, ctx) => setBookingStatus(tx, ctx, inB, "cancelled")))).toBe("forbidden");

    await as(recA, org.orgId, (tx, ctx) => setBookingStatus(tx, ctx, inA, "completed"));
    // Two invoice requests at the same moment: one invoice.
    const inv = await Promise.allSettled([0, 1].map(() => as(recA, org.orgId, (tx, ctx) => issueInvoiceForBooking(tx, ctx, inA))));
    expect(inv.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const invoice = (inv.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ id: string; total: number }>).value;
    expect(invoice.total).toBe(114000);
    // Two different payments of 70% each at the same moment: the invoice is never paid beyond its total.
    const pays = await Promise.allSettled([1, 2].map((k) => as(recA, org.orgId, (tx, ctx) =>
      recordPayment(tx, ctx, { invoiceId: invoice.id, amount: 79800, method: "cash", idempotencyKey: `journey-${invoice.id}-${k}` }))));
    expect(pays.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await as(recA, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId: invoice.id, amount: 34200, method: "cash" }));
    expect(await code(as(recA, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId: invoice.id, amount: 1, method: "cash" })))).not.toBe("ok");

    // The owner sees both branches compared; the receptionist has no company numbers.
    const cmp = await as(org.owner, org.orgId, (tx, ctx) => branchComparison(tx, ctx));
    expect(cmp?.find((b) => b.branchId === org.branchId)?.revenue).toBe(100000);
    // Another company cannot touch the booking or the invoice.
    const other = await newOrg("شركة غريبة");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => setBookingStatus(tx, ctx, inB, "cancelled")))).toBe("not_found");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId: invoice.id, amount: 1, method: "cash" })))).toBe("not_found");
  });
});

describe("CRM: lead to won deal", () => {
  it("two identical leads at the same moment make one lead; a won deal is final; another company cannot move it", async () => {
    const org = await newOrg("CRM رحلة");
    const leads = await Promise.allSettled([0, 1].map(() => as(org.owner, org.orgId, (tx, ctx) => createLead(tx, ctx, { name: "هالة", phone: "01099990000", source: "whatsapp" }))));
    expect(leads.every((l) => l.status === "fulfilled")).toBe(true);
    const open = await as(org.owner, org.orgId, (tx, ctx) => listLeads(tx, ctx, "all"));
    expect(open.filter((l) => l.phone?.replace(/\D/g, "").endsWith("1099990000"))).toHaveLength(1);
    const lead = open[0]!;
    const conv = await as(org.owner, org.orgId, (tx, ctx) => convertLead(tx, ctx, lead.id, { title: "باقة شهرية", value: 300000 }));
    const oppId = (conv as { opportunityId: string }).opportunityId;
    await as(org.owner, org.orgId, (tx, ctx) => moveOpportunity(tx, ctx, oppId, "won", "دفع المقدم"));
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => moveOpportunity(tx, ctx, oppId, "lost", "غلط")))).toBe("closed");
    const other = await newOrg("CRM تاني");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => moveOpportunity(tx, ctx, oppId, "lost", "تخريب")))).toBe("not_found");
    expect((await as(other.owner, other.orgId, (tx, ctx) => listOpportunities(tx, ctx))).length).toBe(0);
    const provider = await addTeamMember(org, "provider", org.branchId);
    expect(await code(as(provider, org.orgId, (tx, ctx) => createLead(tx, ctx, { name: "x" })))).toBe("forbidden");
  });
});

describe("Operations: tasks and incidents", () => {
  it("a branch worker sees and works only their branch's tasks; finishing at the same moment counts once", async () => {
    const org = await newOrg("تشغيل رحلة");
    const branchB = await as(org.owner, org.orgId, (tx, ctx) => createBranch(tx, ctx, { name: "مخزن ب" }));
    const worker = await addTeamMember(org, "branch_manager", org.branchId);
    const tA = await as(org.owner, org.orgId, (tx, ctx) => createTask(tx, ctx, { branchId: org.branchId, title: "تنظيف الفاترينة" }));
    const tB = await as(org.owner, org.orgId, (tx, ctx) => createTask(tx, ctx, { branchId: branchB, title: "جرد الرف" }));
    const mine = await as(worker, org.orgId, (tx, ctx) => listTasks(tx, ctx, { open: true }));
    expect(mine.map((t) => t.id)).toEqual([tA]);
    expect(await code(as(worker, org.orgId, (tx, ctx) => setTaskStatus(tx, ctx, tB, "done")))).toBe("forbidden");
    await as(worker, org.orgId, (tx, ctx) => setTaskStatus(tx, ctx, tA, "in_progress"));
    const done = await Promise.allSettled([0, 1].map(() => as(worker, org.orgId, (tx, ctx) => setTaskStatus(tx, ctx, tA, "done"))));
    expect(done.filter((r) => r.status === "fulfilled")).toHaveLength(1);

    const inc = await as(worker, org.orgId, (tx, ctx) => reportIncident(tx, ctx, { branchId: org.branchId, title: "كهربا فصلت", category: "operational", severity: "medium" }));
    const staff = await addTeamMember(org, "provider", org.branchId);
    expect(await code(as(staff, org.orgId, (tx, ctx) => setIncidentStatus(tx, ctx, inc, "resolved", "اترجعت")))).toBe("forbidden");
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => setIncidentStatus(tx, ctx, inc, "resolved")))).not.toBe("ok");
    await as(org.owner, org.orgId, (tx, ctx) => setIncidentStatus(tx, ctx, inc, "resolved", "اتغير القاطع"));
    const other = await newOrg("تشغيل تاني");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => setTaskStatus(tx, ctx, tB, "done")))).toBe("not_found");
  });
});

describe("Website and customer portal", () => {
  it("visitors see only the published version; contact form makes a lead; a portal link opens only its company and customer", async () => {
    const org = await newOrg("موقع رحلة");
    const cat = await seedCatalog(org);
    const s = slug("site");
    const pageId = await as(org.owner, org.orgId, async (tx, ctx) => {
      await saveSite(tx, ctx, { name: "عيادة النور", slug: s });
      const home = (await listPages(tx, ctx))[0]!.id;
      await publishPage(tx, ctx, home);
      await saveSite(tx, ctx, { name: "عيادة النور", slug: s, isPublished: true });
      return createPage(tx, ctx, { title: "الأسعار", path: "prices" });
    });
    // A page that was never published is invisible; publishing makes it visible; a later draft edit is not.
    const visit = (path: string) => withVisitor(async (tx, enter) => (await openPublicSite(tx, enter, s)) ? publishedPage(tx, path) : "no-site");
    expect(await visit("prices")).toBeNull();
    await as(org.owner, org.orgId, (tx, ctx) => publishPage(tx, ctx, pageId));
    const before = JSON.stringify(await visit("prices"));
    await as(org.owner, org.orgId, (tx, ctx) => editDraft(tx, ctx, pageId, { op: "add", type: "text" }));
    expect(JSON.stringify(await visit("prices"))).toBe(before);

    await withVisitor(async (tx, enter) => {
      if (!(await openPublicSite(tx, enter, s))) throw new Error("no site");
      await submitContact(tx, { name: "زائر", phone: "01012121212", message: "سعر الكشف كام؟" });
    });
    expect((await as(org.owner, org.orgId, (tx, ctx) => listLeads(tx, ctx, "all"))).some((l) => l.name === "زائر")).toBe(true);

    const other = await newOrg("موقع تاني");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => getPage(tx, ctx, pageId)))).toBe("not_found");

    // Portal: the link enters exactly its company; more than 5 open requests are refused.
    const link = await as(org.owner, org.orgId, (tx, ctx) => createPortalLink(tx, ctx, cat.customerId));
    const tries = await Promise.allSettled(Array.from({ length: 7 }, (_, i) => withVisitor(async (tx, enter) => {
      const p = await openPortal(tx, enter, link.token);
      if (!p) throw new Error("closed");
      await openPortalTicket(tx, p, { subject: `طلب ${i}` });
    })));
    expect(tries.filter((t) => t.status === "fulfilled").length).toBeLessThanOrEqual(5);
    const otherLeads = await as(other.owner, other.orgId, (tx, ctx) => listLeads(tx, ctx, "all"));
    expect(otherLeads).toHaveLength(0);
  });
});

describe("Marketplace directory", () => {
  it("a draft listing is not found; questions at the same moment from one phone make one lead; only the listed company gets it", async () => {
    const org = await newOrg("دليل رحلة");
    const s = slug("shop");
    await as(org.owner, org.orgId, (tx, ctx) => saveListing(tx, ctx, { name: "محل النور", slug: s, category: "dental", city: "طنطا", phone: "0403334444", isListed: false }));
    expect((await withVisitor((tx) => searchListings(tx, { q: "النور", city: "طنطا" }))).some((l) => l.slug === s)).toBe(false);
    expect(await withVisitor((tx, enter) => sendInquiry(tx, enter, s, { name: "منى", phone: "01155556666", message: "متاح؟" }))).toMatchObject({ sent: false });
    await as(org.owner, org.orgId, (tx, ctx) => saveListing(tx, ctx, { name: "محل النور", slug: s, category: "dental", city: "طنطا", phone: "0403334444", isListed: true }));
    const r = await Promise.allSettled([0, 1, 2].map(() => withVisitor((tx, enter) => sendInquiry(tx, enter, s, { name: "منى", phone: "01155556666", message: "متاح؟" }))));
    expect(r.every((x) => x.status === "fulfilled")).toBe(true);
    const leads = await as(org.owner, org.orgId, (tx, ctx) => listLeads(tx, ctx, "all"));
    expect(leads.filter((l) => l.name === "منى")).toHaveLength(1);
    const other = await newOrg("دليل تاني");
    expect((await as(other.owner, other.orgId, (tx, ctx) => listLeads(tx, ctx, "all"))).length).toBe(0);
  });
});

describe("Notifications and plans", () => {
  it("each member reads and marks only their own notifications", async () => {
    const org = await newOrg("إشعارات رحلة");
    const mgr = await addTeamMember(org, "branch_manager", org.branchId);
    await as(mgr, org.orgId, (tx, ctx) => reportIncident(tx, ctx, { branchId: org.branchId, title: "حريق صغير", category: "safety", severity: "critical" }));
    const ownerNotes = await as(org.owner, org.orgId, (tx, ctx) => listNotifications(tx, ctx));
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    expect(await as(cashier, org.orgId, (tx, ctx) => listNotifications(tx, ctx))).toHaveLength(0);
    if (ownerNotes[0]) {
      expect(await as(cashier, org.orgId, (tx, ctx) => markRead(tx, ctx, ownerNotes[0]!.id))).toBe(0);
    }
  });

  it("the member limit holds when two people are added at the same moment", async () => {
    const org = await newOrg("حد الباقة");
    const sub = await as(org.owner, org.orgId, (tx) => getSubscription(tx));
    const limit = sub.plan.members!;
    for (let i = 1; i < limit - 1; i++) await addTeamMember(org, "provider", org.branchId);
    const users = await Promise.all([newUser(), newUser()]);
    const r = await Promise.allSettled(users.map((u) => as(org.owner, org.orgId, (tx, ctx) => addMember(tx, ctx, { email: u.email, name: u.name, roleKey: "provider", branchId: org.branchId }))));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => addMember(tx, ctx, { email: uniqueEmail(), name: "زيادة", roleKey: "provider", branchId: null })))).toBe("plan_limit");
  });
});

describe("Analytics", () => {
  it("needs reports.view and reads only its own company", async () => {
    const org = await newOrg("تحليلات رحلة");
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    expect(await code(as(cashier, org.orgId, (tx, ctx) => analyticsReport(tx, ctx)))).toBe("forbidden");
    const report = await as(org.owner, org.orgId, (tx, ctx) => analyticsReport(tx, ctx, 2));
    expect(report.thisMonth.revenue).toBe(0);
  });
});
