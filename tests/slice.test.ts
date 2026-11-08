// The first vertical slice end to end:
// booking -> invoice -> payment -> journal entries -> dashboard number.
import { describe, expect, it } from "vitest";
import { addTeamMember, as, futureSlot, newOrg, seedCatalog } from "./helpers";
import { createBooking, setBookingStatus } from "@/modules/booking/service";
import { issueInvoiceForBooking, recordPayment } from "@/modules/billing/service";
import { listEntries, trialBalance } from "@/modules/ledger/service";
import { todaySummary } from "@/modules/dashboard/service";
import { listAudit } from "@/modules/orgs/service";

const nowSlot = () => {
  const d = new Date();
  d.setUTCSeconds(0, 0);
  return d.toISOString();
};

describe("clinic slice: booking to dashboard", () => {
  it("a 1,000 EGP visit at 14% shows 1,000 revenue and 1,140 collected", async () => {
    const org = await newOrg("عيادة د. سارة");
    const cat = await seedCatalog(org);
    const reception = await addTeamMember(org, "receptionist", org.branchId);

    // 1. booking (today, so it counts on today's dashboard)
    const bookingId = await as(reception, org.orgId, (tx, ctx) =>
      createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: nowSlot() }),
    );
    await as(reception, org.orgId, (tx, ctx) => setBookingStatus(tx, ctx, bookingId, "completed"));

    // 2. invoice
    const invoice = await as(reception, org.orgId, (tx, ctx) => issueInvoiceForBooking(tx, ctx, bookingId));
    expect(invoice).toMatchObject({ subtotal: 100000, tax: 14000, total: 114000, paid: 0, status: "issued", currency: "EGP" });
    expect(invoice.number).toMatch(/^INV-\d{4}-000001$/);

    // 3. payment in two parts: card then cash
    const first = await as(reception, org.orgId, (tx, ctx) =>
      recordPayment(tx, ctx, { invoiceId: invoice.id, amount: 40000, method: "card" }),
    );
    expect(first.invoice).toMatchObject({ paid: 40000, status: "issued" });
    const second = await as(reception, org.orgId, (tx, ctx) =>
      recordPayment(tx, ctx, { invoiceId: invoice.id, amount: 74000, method: "cash" }),
    );
    expect(second.invoice).toMatchObject({ paid: 114000, status: "paid" });

    // 4. journal entries
    const entries = await as(org.owner, org.orgId, (tx, ctx) => listEntries(tx, ctx));
    const bySource = (t: string) => entries.filter((e) => e.sourceType === t);
    expect(bySource("invoice")).toHaveLength(1);
    expect(bySource("invoice")[0]!.lines).toEqual([
      { accountCode: "1201", debit: 114000, credit: 0 },
      { accountCode: "2201", debit: 0, credit: 14000 },
      { accountCode: "4101", debit: 0, credit: 100000 },
    ]);
    expect(bySource("payment")).toHaveLength(2);

    const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    const sum = (k: "debit" | "credit") => tb.reduce((s, r) => s + r[k], 0);
    expect(sum("debit")).toBe(sum("credit"));
    const acct = (code: string) => tb.find((r) => r.code === code)!;
    expect(acct("1101").debit).toBe(74000); // cash
    expect(acct("1102").debit).toBe(40000); // bank (card)
    expect(acct("1201").debit - acct("1201").credit).toBe(0); // nothing left to collect

    // 5. dashboard
    const today = await as(org.owner, org.orgId, (tx, ctx) => todaySummary(tx, ctx));
    expect(today).toMatchObject({ revenue: 100000, collected: 114000, bookings: 1, currency: "EGP" });
    expect(Date.parse(today.asOf)).not.toBeNaN();

    // every step is in the audit log
    const log = await as(org.owner, org.orgId, (tx, ctx) => listAudit(tx, ctx));
    const actions = log.map((l: { action: string }) => l.action);
    for (const a of ["booking.create", "booking.completed", "invoice.issue", "payment.record"]) {
      expect(actions).toContain(a);
    }
  });

  it("refuses a second booking that overlaps the same provider", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org);
    await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: futureSlot(5, 10) }));
    await expect(
      as(org.owner, org.orgId, (tx, ctx) =>
        createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: futureSlot(5, 10, 15) }),
      ),
    ).rejects.toMatchObject({ code: "slot_taken" });
    // right after the first one ends (30 min) is fine
    await as(org.owner, org.orgId, (tx, ctx) =>
      createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: futureSlot(5, 10, 30) }),
    );
  });

  it("refuses overlapping bookings sent at the same moment", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org);
    const attempts = await Promise.allSettled(
      [0, 1, 2].map(() =>
        as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: futureSlot(6, 9) })),
      ),
    );
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
  });

  it("a cancelled booking frees its slot and cannot be invoiced", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org);
    const id = await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: futureSlot(7, 9) }));
    await as(org.owner, org.orgId, (tx, ctx) => setBookingStatus(tx, ctx, id, "cancelled"));
    await expect(as(org.owner, org.orgId, (tx, ctx) => issueInvoiceForBooking(tx, ctx, id))).rejects.toMatchObject({ code: "not_billable" });
    await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: futureSlot(7, 9) }));
  });

  it("numbers invoices without gaps, separately for each organization", async () => {
    const a = await newOrg("Org A");
    const b = await newOrg("Org B");
    const catA = await seedCatalog(a);
    const catB = await seedCatalog(b);
    const numbers: string[] = [];
    for (let i = 0; i < 3; i++) {
      const id = await as(a.owner, a.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: a.branchId, ...catA, startsAt: futureSlot(8, 9 + i) }));
      numbers.push((await as(a.owner, a.orgId, (tx, ctx) => issueInvoiceForBooking(tx, ctx, id))).number.slice(-6));
    }
    expect(numbers).toEqual(["000001", "000002", "000003"]);
    const idB = await as(b.owner, b.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: b.branchId, ...catB, startsAt: futureSlot(8, 9) }));
    expect((await as(b.owner, b.orgId, (tx, ctx) => issueInvoiceForBooking(tx, ctx, idB))).number.slice(-6)).toBe("000001");
  });

  it("does not invoice a booking twice, overcharge, or record a retried payment twice", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org);
    const id = await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, ...cat, startsAt: futureSlot(9, 9) }));
    const inv = await as(org.owner, org.orgId, (tx, ctx) => issueInvoiceForBooking(tx, ctx, id));
    await expect(as(org.owner, org.orgId, (tx, ctx) => issueInvoiceForBooking(tx, ctx, id))).rejects.toMatchObject({ code: "already_invoiced" });

    await expect(
      as(org.owner, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId: inv.id, amount: 114001, method: "cash" })),
    ).rejects.toMatchObject({ status: 400 });

    const key = "retry-key-123";
    const p1 = await as(org.owner, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId: inv.id, amount: 50000, method: "cash", idempotencyKey: key }));
    const p2 = await as(org.owner, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId: inv.id, amount: 50000, method: "cash", idempotencyKey: key }));
    expect(p2.paymentId).toBe(p1.paymentId);
    expect(p2.invoice.paid).toBe(50000);
  });

  it("a 0% service (e.g. exempt medical service) posts no tax line", async () => {
    const org = await newOrg();
    const cat = await seedCatalog(org);
    const { createService } = await import("@/modules/catalog/service");
    const exempt = await as(org.owner, org.orgId, (tx, ctx) => createService(tx, ctx, { name: "متابعة", durationMin: 15, price: 30000, taxBp: 0 }));
    const id = await as(org.owner, org.orgId, (tx, ctx) =>
      createBooking(tx, ctx, { branchId: org.branchId, ...cat, serviceId: exempt, startsAt: futureSlot(10, 9) }),
    );
    const inv = await as(org.owner, org.orgId, (tx, ctx) => issueInvoiceForBooking(tx, ctx, id));
    expect(inv).toMatchObject({ subtotal: 30000, tax: 0, total: 30000 });
    const entries = await as(org.owner, org.orgId, (tx, ctx) => listEntries(tx, ctx));
    expect(entries[0]!.lines.map((l) => l.accountCode)).toEqual(["1201", "4101"]);
  });
});
