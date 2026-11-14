// ERP phase 2, slice B: one receipt for what a customer pays, split over what they owe.
// The split is suggested (due first, then issued first; no due date = the issue date), the person
// may change it, and the server holds the rules: this customer's open invoices only, no invoice
// over its debt, the split equal to the amount, one receipt per key, and no double collection
// when two people collect at once.
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem, createWarehouse } from "@/modules/inventory/service";
import { closeSession, createRegister, listRegisters, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { createBranch } from "@/modules/orgs/service";
import { createCustomer } from "@/modules/catalog/service";
import { addException } from "@/modules/orgs/exceptions";
import { collectionOrder, effectiveDue, suggestAllocation, type OpenInvoice } from "@/modules/collections/allocate";
import { customerDebt, debtors, getReceiptRecord, recordReceipt } from "@/modules/collections/service";
import { trialBalance } from "@/modules/ledger/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg, type TestOrg } from "./helpers";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");
const inv = (id: string, issueDate: string, dueDate: string | null, due: number, number = id): OpenInvoice => ({ id, number, issueDate, dueDate, total: due, paid: 0, due });

describe("the suggested order and split (pure)", () => {
  it("due first; no due date counts from the issue date; equal due dates go by the earlier issue date; then a fixed order", () => {
    const list = [
      inv("d", "2026-03-01", "2026-06-01", 100),   // due June
      inv("a", "2026-01-10", null, 100),           // no due date: counts as 10 January
      inv("c", "2026-02-01", "2026-03-15", 100),   // due 15 March, issued February
      inv("b", "2026-01-05", "2026-03-15", 100),   // due 15 March, issued January: before c
      inv("f", "2026-01-10", "2026-01-10", 100, "INV-2"), // same day as a in every way: the number decides
      inv("e", "2026-01-10", null, 100, "INV-1"),
    ];
    expect(collectionOrder(list).map((i) => i.id)).toEqual(["e", "f", "a", "b", "c", "d"]);
    expect(effectiveDue(list[1]!)).toBe("2026-01-10");
    expect(collectionOrder([...list].reverse()).map((i) => i.id)).toEqual(["e", "f", "a", "b", "c", "d"]); // the same whatever order they arrive in
  });

  it("each invoice in order takes what it is owed until the money runs out; more than everything owed is an excess, never put on an invoice", () => {
    const list = [inv("late", "2026-01-01", "2026-05-01", 50000), inv("soon", "2026-02-01", "2026-03-01", 70000), inv("none", "2026-02-15", null, 30000)];
    expect(suggestAllocation(list, 80000)).toEqual({ allocations: [{ invoiceId: "none", amount: 30000 }, { invoiceId: "soon", amount: 50000 }], excess: 0 });
    expect(suggestAllocation(list, 150000)).toEqual({ allocations: [{ invoiceId: "none", amount: 30000 }, { invoiceId: "soon", amount: 70000 }, { invoiceId: "late", amount: 50000 }], excess: 0 });
    expect(suggestAllocation(list, 150001).excess).toBe(1);
    expect(suggestAllocation(list, 1)).toEqual({ allocations: [{ invoiceId: "none", amount: 1 }], excess: 0 });
    for (const bad of [0, -5, 1.5, Number.NaN]) expect(suggestAllocation(list, bad)).toEqual({ allocations: [], excess: 0 });
  });
});

/** A shop with a customer who owes three invoices on credit: 500 (no due date), 700 (due sooner), 300 (due later). */
async function debts(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  const base = await as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "صنف", salePrice: 1000, refCost: 600 }); // 10 a unit
    await addOpeningStock(tx, ctx, { itemId, qty: 500, unitCost: 600 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل مديون", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    const sessionId = await openSession(tx, ctx, registerId, 0);
    return { itemId, customerId, sessionId };
  });
  const credit = (qty: number, dueDate: string | null, customerId = base.customerId) =>
    as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: base.sessionId, method: "credit", customerId, dueDate, lines: [{ itemId: base.itemId, qty }] })).then((s) => s.credit!.invoiceId);
  const noDue = await credit(50, null);            // 500, no due date (counts from today)
  const soon = await credit(70, "2099-01-10");     // 700
  const later = await credit(30, "2099-06-01");    // 300
  return { org, ...base, credit, noDue, soon, later };
}
const ar = async (org: TestOrg) => {
  const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
  expect(tb.reduce((a, r) => a + r.debit, 0)).toBe(tb.reduce((a, r) => a + r.credit, 0));
  const of = (c: string) => { const r = tb.find((x) => x.code === c)!; return r.debit - r.credit; };
  return { receivable: of("1201"), cash: of("1101"), bank: of("1102"), revenue: -of("4102") };
};
const paidOf = async (org: TestOrg, id: string) => (await q<{ paid: string; status: string }>(org.owner, org.orgId, "SELECT paid::text, status FROM invoices WHERE id = $1", [id]))[0]!;

describe("recording a receipt", () => {
  it("one receipt of 800 over three invoices in the suggested order: one record, one entry, each invoice credited once", async () => {
    const s = await debts("محل التحصيل الموزّع");
    const debt = await as(s.org.owner, s.org.orgId, (tx, ctx) => customerDebt(tx, ctx, s.customerId));
    expect(debt.branches).toHaveLength(1);
    expect(debt.branches[0]!.due).toBe(150000);
    // No due date counts from the issue date (today), which is before both due dates.
    expect(debt.branches[0]!.invoices.map((i) => i.id)).toEqual([s.noDue, s.soon, s.later]);
    const suggested = suggestAllocation(debt.branches[0]!.invoices, 80000);
    expect(suggested).toEqual({ allocations: [{ invoiceId: s.noDue, amount: 50000 }, { invoiceId: s.soon, amount: 30000 }], excess: 0 });

    const key = `rec-${randomUUID()}`;
    const input = { customerId: s.customerId, amount: 80000, method: "cash" as const, allocations: suggested.allocations, idempotencyKey: key };
    const before = await ar(s.org);
    const r = await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, input));
    expect(r.number).toMatch(/^REC-\d{4}-000001$/);

    expect(await q(s.org.owner, s.org.orgId, "SELECT amount::text, method, customer_id FROM receipts")).toEqual([{ amount: "80000", method: "cash", customer_id: s.customerId }]);
    const rows = await q<{ invoice_id: string; amount: string; same_entry: boolean }>(s.org.owner, s.org.orgId,
      "SELECT p.invoice_id, p.amount::text, p.journal_entry_id = r.journal_entry_id AS same_entry FROM payments p JOIN receipts r ON r.id = p.receipt_id ORDER BY p.amount DESC");
    expect(rows).toEqual([{ invoice_id: s.noDue, amount: "50000", same_entry: true }, { invoice_id: s.soon, amount: "30000", same_entry: true }]);
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM journal_entries WHERE source_type = 'payment'")).toEqual([{ n: 1 }]); // ONE entry for the receipt
    expect(await paidOf(s.org, s.noDue)).toEqual({ paid: "50000", status: "paid" });
    expect(await paidOf(s.org, s.soon)).toEqual({ paid: "30000", status: "issued" });
    expect(await paidOf(s.org, s.later)).toEqual({ paid: "0", status: "issued" });
    const after = await ar(s.org);
    expect(after).toEqual({ receivable: before.receivable - 80000, cash: before.cash + 80000, bank: before.bank, revenue: before.revenue }); // Dr الصندوق 800 / Cr العملاء 800; no revenue
    expect(after.receivable).toBe(70000);

    // The same request again: the first receipt, nothing added. The same key with another split: refused.
    const again = await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, input));
    expect(again).toEqual(r);
    expect(await ar(s.org)).toEqual(after);
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { ...input, allocations: [{ invoiceId: s.soon, amount: 40000 }, { invoiceId: s.later, amount: 40000 }] })))).toBe("idempotency_conflict");

    const view = await as(s.org.owner, s.org.orgId, (tx, ctx) => getReceiptRecord(tx, ctx, r.id));
    expect(view).toMatchObject({ amount: 80000, changedFromSuggestion: false, customer: { name: "عميل مديون" } });
    expect(view.lines.map((l) => [l.invoiceId, l.amount, l.dueNow])).toEqual([[s.noDue, 50000, 0], [s.soon, 30000, 40000]]);
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => debtors(tx, ctx)))[0]).toMatchObject({ customerId: s.customerId, due: 70000, invoices: 2 });
  });

  it("the person may change the split: the confirmed one is recorded, and the receipt remembers it was changed", async () => {
    const s = await debts("محل التوزيع اليدوي");
    const r = await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, {
      customerId: s.customerId, amount: 60000, method: "transfer", allocations: [{ invoiceId: s.later, amount: 30000 }, { invoiceId: s.soon, amount: 30000 }],
    }));
    expect(await paidOf(s.org, s.later)).toEqual({ paid: "30000", status: "paid" });
    expect(await paidOf(s.org, s.soon)).toEqual({ paid: "30000", status: "issued" });
    expect(await paidOf(s.org, s.noDue)).toEqual({ paid: "0", status: "issued" });
    expect((await ar(s.org)).bank).toBe(60000);
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getReceiptRecord(tx, ctx, r.id))).changedFromSuggestion).toBe(true);
    const log = await q<{ meta: { changedFromSuggestion: boolean; suggested: unknown[] } }>(s.org.owner, s.org.orgId, "SELECT data AS meta FROM audit_log WHERE action = 'receipt.record'");
    expect(log[0]!.meta.changedFromSuggestion).toBe(true);
    expect(log[0]!.meta.suggested).toEqual([{ invoiceId: s.noDue, amount: 50000 }, { invoiceId: s.soon, amount: 10000 }]);
  });

  it("refuses: more than an invoice is owed, a split that does not add up, an excess, an invoice twice, a paid invoice, another customer's invoice, bad amounts", async () => {
    const s = await debts("محل رفض التحصيل");
    const otherCustomer = await as(s.org.owner, s.org.orgId, (tx, ctx) => createCustomer(tx, ctx, { name: "عميل تاني", phone: null }));
    const theirs = await s.credit(10, null, otherCustomer);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 30000, method: "cash", allocations: [{ invoiceId: s.later, amount: 30000 }] })); // `later` is now paid
    const before = await ar(s.org);
    const base = { customerId: s.customerId, method: "cash" as const };
    const tries: [Record<string, unknown>, string][] = [
      [{ ...base, amount: 50001, allocations: [{ invoiceId: s.noDue, amount: 50001 }] }, "over_allocation"],
      [{ ...base, amount: 80000, allocations: [{ invoiceId: s.noDue, amount: 50000 }] }, "allocation_mismatch"],          // 300 left over
      [{ ...base, amount: 50000, allocations: [{ invoiceId: s.noDue, amount: 50000 }, { invoiceId: s.soon, amount: 1 }] }, "allocation_mismatch"],
      [{ ...base, amount: 125000, allocations: [{ invoiceId: s.noDue, amount: 50000 }, { invoiceId: s.soon, amount: 75000 }] }, "over_allocation"], // the excess is not hidden on an invoice
      [{ ...base, amount: 20000, allocations: [{ invoiceId: s.noDue, amount: 10000 }, { invoiceId: s.noDue, amount: 10000 }] }, "invalid"],
      [{ ...base, amount: 100, allocations: [{ invoiceId: s.later, amount: 100 }] }, "already_paid"],
      [{ ...base, amount: 100, allocations: [{ invoiceId: theirs, amount: 100 }] }, "invoice_other_customer"],
      [{ ...base, amount: 100, allocations: [{ invoiceId: randomUUID(), amount: 100 }] }, "not_found"],
      [{ ...base, amount: 100, allocations: [] }, "ZodError"],
      [{ ...base, amount: -100, allocations: [{ invoiceId: s.noDue, amount: -100 }] }, "ZodError"],
      [{ ...base, amount: 100.5, allocations: [{ invoiceId: s.noDue, amount: 100.5 }] }, "ZodError"],
      [{ ...base, amount: 0, allocations: [{ invoiceId: s.noDue, amount: 0 }] }, "ZodError"],
      [{ ...base, method: "cheque", amount: 100, allocations: [{ invoiceId: s.noDue, amount: 100 }] }, "ZodError"],
      [{ ...base, method: "transfer", posSessionId: s.sessionId, amount: 100, allocations: [{ invoiceId: s.noDue, amount: 100 }] }, "invalid"], // a transfer is not in a drawer
    ];
    for (const [input, expected] of tries) expect([JSON.stringify(input).slice(40, 130), await code(as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, input as never)))]).toEqual([JSON.stringify(input).slice(40, 130), expected]);
    expect(await ar(s.org)).toEqual(before);
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM receipts")).toEqual([{ n: 1 }]);
  });

  it("two people collecting the same invoice at the same moment: exactly one receipt is recorded", async () => {
    const s = await debts("محل التحصيل المتزامن");
    const pay = () => as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 70000, method: "cash", allocations: [{ invoiceId: s.soon, amount: 70000 }] }));
    const results = await Promise.all(Array.from({ length: 6 }, () => code(pay())));
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(results.filter((r) => r !== "ok").every((r) => r === "already_paid")).toBe(true);
    expect(await paidOf(s.org, s.soon)).toEqual({ paid: "70000", status: "paid" });
    expect((await ar(s.org)).cash).toBe(70000);
    // Two overlapping partial receipts: each fits alone, together they would overpay. One wins.
    const part = () => as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 40000, method: "cash", allocations: [{ invoiceId: s.noDue, amount: 40000 }] }));
    const two = await Promise.all([code(part()), code(part())]);
    expect(two.sort()).toEqual(["ok", "over_allocation"]);
    expect(await paidOf(s.org, s.noDue)).toEqual({ paid: "40000", status: "issued" });
  });

  it("cash put in a till's drawer is expected by that shift; cash kept elsewhere is not", async () => {
    const s = await debts("محل درج التحصيل");
    await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 20000, method: "cash", posSessionId: s.sessionId, allocations: [{ invoiceId: s.noDue, amount: 20000 }] }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 5000, method: "cash", allocations: [{ invoiceId: s.noDue, amount: 5000 }] }));
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => listRegisters(tx, ctx)))[0]!.openSession).toMatchObject({ cashCollected: 20000, cashSales: 0, creditSales: 150000 });
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 20000))).toEqual({ expected: 20000, counted: 20000, difference: 0 });
    expect((await ar(s.org)).cash).toBe(25000);
    // A closed shift takes no more cash.
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 100, method: "cash", posSessionId: s.sessionId, allocations: [{ invoiceId: s.noDue, amount: 100 }] })))).toBe("session_closed");
  });
});

describe("who may collect, and where", () => {
  it("needs payment.collect: a cashier who only sells on credit may not; another company sees and touches nothing", async () => {
    const s = await debts("محل صلاحيات التحصيل");
    const input = { customerId: s.customerId, amount: 10000, method: "cash" as const, allocations: [{ invoiceId: s.noDue, amount: 10000 }] };
    const creditOnly = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const m = (await q<{ id: string }>(s.org.owner, s.org.orgId, "SELECT id FROM memberships WHERE user_id = $1", [creditOnly.id]))[0]!.id;
    await as(s.org.owner, s.org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "sale.credit", effect: "allow" }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "payment.collect", effect: "deny" }));
    expect(await code(as(creditOnly, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, input)))).toBe("forbidden");
    expect(await code(as(creditOnly, s.org.orgId, (tx, ctx) => debtors(tx, ctx)))).toBe("forbidden");
    expect(await code(as(creditOnly, s.org.orgId, (tx, ctx) => customerDebt(tx, ctx, s.customerId)))).toBe("forbidden");

    const collector = await addTeamMember(s.org, "receptionist", s.org.branchId); // collects by the role; no credit right
    const r = await as(collector, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, input));
    expect(await as(collector, s.org.orgId, (tx, ctx) => getReceiptRecord(tx, ctx, r.id))).toMatchObject({ amount: 10000, collector: collector.name });

    const other = await newOrg("شركة غريبة عن التحصيل");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => recordReceipt(tx, ctx, input)))).toBe("not_found");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => customerDebt(tx, ctx, s.customerId)))).toBe("not_found");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => getReceiptRecord(tx, ctx, r.id)))).toBe("not_found");
    expect(await as(other.owner, other.orgId, (tx, ctx) => debtors(tx, ctx))).toEqual([]);
    expect(await q(other.owner, other.orgId, "SELECT count(*)::int AS n FROM receipts")).toEqual([{ n: 0 }]);
  });

  it("a collector of one branch sees and collects that branch's invoices only; a receipt never mixes branches", async () => {
    const s = await debts("محل فرعين");
    // A second branch with its own till, and a debt of the same customer there.
    const second = await as(s.org.owner, s.org.orgId, async (tx, ctx) => {
      const branchId = await createBranch(tx, ctx, { name: "الفرع التاني" });
      const warehouseId = await createWarehouse(tx, ctx, { name: "مخزن الفرع التاني", branchId });
      const registerId = await createRegister(tx, ctx, { name: "كاشير الفرع التاني", warehouseId });
      const itemId = await createItem(tx, ctx, { name: "صنف الفرع التاني", salePrice: 20000, refCost: 10000 });
      await addOpeningStock(tx, ctx, { itemId, qty: 5, unitCost: 10000, warehouseId });
      const sessionId = await openSession(tx, ctx, registerId, 0);
      const sale = await sell(tx, ctx, { sessionId, method: "credit", customerId: s.customerId, lines: [{ itemId, qty: 1 }] });
      return { branchId, invoiceId: sale.credit!.invoiceId };
    });
    const debt = await as(s.org.owner, s.org.orgId, (tx, ctx) => customerDebt(tx, ctx, s.customerId));
    expect(debt.branches).toHaveLength(2);
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, {
      customerId: s.customerId, amount: 30000, method: "cash", allocations: [{ invoiceId: s.noDue, amount: 10000 }, { invoiceId: second.invoiceId, amount: 20000 }],
    })))).toBe("receipt_one_branch");

    const local = await addTeamMember(s.org, "receptionist", s.org.branchId); // the first branch only
    const seen = await as(local, s.org.orgId, (tx, ctx) => customerDebt(tx, ctx, s.customerId));
    expect(seen.branches.map((b) => b.branchId)).toEqual([s.org.branchId]);
    expect((await as(local, s.org.orgId, (tx, ctx) => debtors(tx, ctx)))[0]!.due).toBe(150000); // not the other branch's 200
    expect(await code(as(local, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 20000, method: "cash", allocations: [{ invoiceId: second.invoiceId, amount: 20000 }] })))).toBe("forbidden");
    expect(await paidOf(s.org, second.invoiceId)).toEqual({ paid: "0", status: "issued" });
  });
});
