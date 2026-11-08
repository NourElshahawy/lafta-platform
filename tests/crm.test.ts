import { describe, expect, it } from "vitest";
import { addTeamMember, as, futureSlot, newOrg, seedCatalog } from "./helpers";
import {
  addActivity, completeActivity, convertLead, createLead, createOpportunity, crmSummary, customerTimeline,
  listLeads, loseLead, moveOpportunity, openTicket, qualifyLead, setTicketStatus,
} from "@/modules/crm/service";
import { createBooking } from "@/modules/booking/service";

describe("CRM", () => {
  it("a repeated lead with the same phone does not create a second lead", async () => {
    const org = await newOrg();
    const a = await as(org.owner, org.orgId, (tx, ctx) => createLead(tx, ctx, { name: "منى", phone: "0100 123 4567", source: "whatsapp" }));
    const b = await as(org.owner, org.orgId, (tx, ctx) => createLead(tx, ctx, { name: "منى ع.", phone: "01001234567" }));
    expect(a.duplicate).toBe(false);
    expect(b).toEqual({ id: a.id, duplicate: true });
    const leads = await as(org.owner, org.orgId, (tx, ctx) => listLeads(tx, ctx));
    expect(leads).toHaveLength(1);
  });

  it("converts a lead into a customer and a deal, reusing an existing customer with the same phone", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org); // customer "أحمد" 01000000000
    const lead = await as(org.owner, org.orgId, (tx, ctx) => createLead(tx, ctx, { name: "أحمد محمد", phone: "01000000000" }));
    await as(org.owner, org.orgId, (tx, ctx) => qualifyLead(tx, ctx, lead.id));
    const res = await as(org.owner, org.orgId, (tx, ctx) =>
      convertLead(tx, ctx, lead.id, { title: "باقة 10 جلسات", value: 500000 }),
    );
    expect(res.customerId).toBe(cat.customerId);
    expect(res.opportunityId).not.toBeNull();
    await expect(as(org.owner, org.orgId, (tx, ctx) => convertLead(tx, ctx, lead.id))).rejects.toMatchObject({ code: "bad_transition" });
  });

  it("a lost lead needs a reason", async () => {
    const org = await newOrg();
    const lead = await as(org.owner, org.orgId, (tx, ctx) => createLead(tx, ctx, { name: "x" }));
    await expect(as(org.owner, org.orgId, (tx, ctx) => loseLead(tx, ctx, lead.id, " "))).rejects.toMatchObject({ status: 400 });
    await as(org.owner, org.orgId, (tx, ctx) => loseLead(tx, ctx, lead.id, "السعر"));
  });

  it("closing a deal needs a reason, is final, and never creates an invoice", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org);
    const id = await as(org.owner, org.orgId, (tx, ctx) => createOpportunity(tx, ctx, { customerId: cat.customerId, title: "عقد سنوي", value: 1200000 }));
    await as(org.owner, org.orgId, (tx, ctx) => moveOpportunity(tx, ctx, id, "quoted"));
    await expect(as(org.owner, org.orgId, (tx, ctx) => moveOpportunity(tx, ctx, id, "won"))).rejects.toMatchObject({ status: 400 });
    await as(org.owner, org.orgId, (tx, ctx) => moveOpportunity(tx, ctx, id, "won", "وافق على العرض"));
    await expect(as(org.owner, org.orgId, (tx, ctx) => moveOpportunity(tx, ctx, id, "quoted"))).rejects.toMatchObject({ code: "closed" });

    const invoices = await as(org.owner, org.orgId, (tx) => tx.query("SELECT count(*)::int AS n FROM invoices"));
    expect(invoices.rows[0].n).toBe(0);
    const s = await as(org.owner, org.orgId, (tx, ctx) => crmSummary(tx, ctx));
    expect(s.wonThisMonth).toBe(1200000);
    expect(s.pipelineValue).toBe(0);
  });

  it("a ticket cannot be resolved without saying how", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org);
    const t = await as(org.owner, org.orgId, (tx, ctx) => openTicket(tx, ctx, { customerId: cat.customerId, subject: "الفاتورة غلط", priority: "high" }));
    await expect(as(org.owner, org.orgId, (tx, ctx) => setTicketStatus(tx, ctx, t, "resolved"))).rejects.toMatchObject({ status: 400 });
    await as(org.owner, org.orgId, (tx, ctx) => setTicketStatus(tx, ctx, t, "resolved", "اتعمل إشعار دائن"));
    await as(org.owner, org.orgId, (tx, ctx) => setTicketStatus(tx, ctx, t, "closed"));
    await expect(as(org.owner, org.orgId, (tx, ctx) => setTicketStatus(tx, ctx, t, "in_progress"))).rejects.toMatchObject({ code: "bad_transition" });
  });

  it("the customer timeline shows bookings, activities and tickets together", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org);
    await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: futureSlot(20, 9) }));
    const act = await as(org.owner, org.orgId, (tx, ctx) =>
      addActivity(tx, ctx, { customerId: cat.customerId, kind: "call", subject: "تأكيد الميعاد", dueAt: new Date(Date.now() - 3600_000).toISOString() }),
    );
    await as(org.owner, org.orgId, (tx, ctx) => openTicket(tx, ctx, { customerId: cat.customerId, subject: "سؤال" }));
    expect((await as(org.owner, org.orgId, (tx, ctx) => crmSummary(tx, ctx))).overdueActivities).toBe(1);
    await as(org.owner, org.orgId, (tx, ctx) => completeActivity(tx, ctx, act));
    const tl = await as(org.owner, org.orgId, (tx, ctx) => customerTimeline(tx, ctx, cat.customerId));
    expect(new Set(tl.map((e) => e.kind))).toEqual(new Set(["booking", "activity", "ticket"]));
  });

  it("an accountant has no CRM access; another organization cannot see the leads", async () => {
    const org = await newOrg();
    const other = await newOrg("Org Other");
    await as(org.owner, org.orgId, (tx, ctx) => createLead(tx, ctx, { name: "سر" }));
    const accountant = await addTeamMember(org, "accountant");
    await expect(as(accountant, org.orgId, (tx, ctx) => listLeads(tx, ctx))).rejects.toMatchObject({ status: 403 });
    expect(await as(other.owner, other.orgId, (tx, ctx) => listLeads(tx, ctx, "all"))).toEqual([]);
  });
});
