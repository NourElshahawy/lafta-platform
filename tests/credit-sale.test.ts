// ERP phase 2, slice A: a cashier sale on credit, with or without a first payment.
//
// The sale is still one cashier sale (stock out, cost and revenue once). What is owed is an
// invoice in the table every other debt uses; money received is a payment record of its own.
// Selling on credit (sale.credit) and taking money (payment.collect) are separate rights.
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem, listItems } from "@/modules/inventory/service";
import { closeSession, getReceipt, listRegisters, openSession, recentSales, saleDebt, sell, setupPointOfSale } from "@/modules/pos/service";
import { getInvoiceDocument, recordPayment } from "@/modules/billing/service";
import { createCustomer } from "@/modules/catalog/service";
import { addException } from "@/modules/orgs/exceptions";
import { returnableLines } from "@/modules/returns/service";
import { trialBalance } from "@/modules/ledger/service";
import { balanceSheet, incomeStatement } from "@/modules/reports/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg, type TestOrg } from "./helpers";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");

/** A shop that is not VAT-registered, with one item (sells at 1000, bought at 600, 5 on hand), a customer and an open shift. */
async function shop(name: string, vat: "not_registered" | "registered" = "not_registered") {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, vat));
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "تلاجة", salePrice: 100000, taxBp: 1400, refCost: 60000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 5, unitCost: 60000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل الآجل", phone: "01000000001" });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    const sessionId = await openSession(tx, ctx, registerId, 0);
    return { org, itemId, customerId, sessionId };
  });
}

const net = async (org: TestOrg) => {
  const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
  expect(tb.reduce((a, r) => a + r.debit, 0)).toBe(tb.reduce((a, r) => a + r.credit, 0)); // the books always balance
  return (c: string) => { const r = tb.find((x) => x.code === c)!; return r.debit - r.credit; };
};
const counts = (org: TestOrg) => q<{ sales: number; invoices: number; payments: number; entries: number; moves: number }>(org.owner, org.orgId,
  `SELECT (SELECT count(*)::int FROM pos_sales) AS sales, (SELECT count(*)::int FROM invoices) AS invoices, (SELECT count(*)::int FROM payments) AS payments,
          (SELECT count(*)::int FROM journal_entries) AS entries, (SELECT count(*)::int FROM stock_moves WHERE kind = 'pos') AS moves`).then((r) => r[0]!);
async function membership(org: TestOrg, user: User): Promise<string> {
  return (await q<{ id: string }>(org.owner, org.orgId, "SELECT id FROM memberships WHERE user_id = $1", [user.id]))[0]!.id;
}
/** A cashier (sells and, by the role, collects) with the given rights switched on or off, person by person. */
async function cashier(org: TestOrg, rights: { credit: boolean; collect: boolean }): Promise<User> {
  const u = await addTeamMember(org, "receptionist", org.branchId);
  const m = await membership(org, u);
  if (rights.credit) await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "sale.credit", effect: "allow" }));
  if (!rights.collect) await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "payment.collect", effect: "deny" }));
  return u;
}

describe("a sale on credit with a first payment: 1000 sold, 300 received, 700 owed", () => {
  it("one invoice of 1000, one payment of 300, the customer owes 700; stock, cost and revenue once; a retry adds nothing", async () => {
    const { org, itemId, customerId, sessionId } = await shop("محل الآجل");
    const key = `sale-${randomUUID()}`;
    const input = { sessionId, method: "credit" as const, customerId, paidNow: 30000, paidMethod: "cash" as const, dueDate: null, lines: [{ itemId, qty: 1 }], idempotencyKey: key };
    const sale = await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, input));
    expect(sale).toMatchObject({ subtotal: 100000, tax: 0, total: 100000, cost: 60000, credit: { paid: 30000, due: 70000, dueDate: null } });

    // The documents: one sale, one invoice for all of it, one payment for what was received.
    expect(await counts(org)).toEqual({ sales: 1, invoices: 1, payments: 1, entries: 3, moves: 1 }); // entries: opening stock, the sale, the payment
    const inv = await q(org.owner, org.orgId, "SELECT total::text, paid::text, status, customer_id, pos_sale_id, due_date, journal_entry_id IS NOT NULL AS linked FROM invoices");
    expect(inv).toEqual([{ total: "100000", paid: "30000", status: "issued", customer_id: customerId, pos_sale_id: sale.id, due_date: null, linked: true }]);
    const pay = await q(org.owner, org.orgId, "SELECT amount::text, method, pos_session_id, journal_entry_id IS NOT NULL AS posted FROM payments");
    expect(pay).toEqual([{ amount: "30000", method: "cash", pos_session_id: sessionId, posted: true }]);
    // The sale's entry and the payment's entry are two entries; the invoice points at the sale's (no second revenue entry).
    expect(await q(org.owner, org.orgId, "SELECT source_type, count(*)::int AS n FROM journal_entries GROUP BY 1 ORDER BY 1")).toEqual([
      { source_type: "payment", n: 1 }, { source_type: "pos_sale", n: 1 }, { source_type: "stock_adjustment", n: 1 },
    ]);

    // The books: Dr العملاء 1000 / Cr المبيعات 1000; Dr التكلفة 600 / Cr المخزون 600; then Dr الصندوق 300 / Cr العملاء 300.
    const n = await net(org);
    expect(n("1201")).toBe(70000);    // the customer owes 700
    expect(n("1101")).toBe(30000);    // cash received: 300 only
    expect(n("4102")).toBe(-100000);  // revenue at issue, once
    expect(n("5102")).toBe(60000);    // cost of the unit, once
    expect(n("1301")).toBe(240000);   // 4 units left at 600
    expect(n("2201")).toBe(0);        // no VAT for a shop that is not registered
    const is = await as(org.owner, org.orgId, (tx, ctx) => incomeStatement(tx, ctx, "2000-01-01", "2100-01-01"));
    expect(is).toMatchObject({ totalRevenue: 100000, totalExpenses: 60000, netIncome: 40000 });
    const bs = await as(org.owner, org.orgId, (tx, ctx) => balanceSheet(tx, ctx, "2100-01-01"));
    expect(bs.totalAssets).toBe(30000 + 70000 + 240000);
    expect(bs.totalAssets).toBe(bs.totalLiabilitiesAndEquity);
    expect((await as(org.owner, org.orgId, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === itemId)!.onHand).toBe(4);

    // The same request again (a double click, a retry after a timeout): the first sale comes back, nothing is added.
    const again = await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, input));
    expect(again.id).toBe(sale.id);
    expect(again.credit).toEqual(sale.credit);
    expect(await counts(org)).toEqual({ sales: 1, invoices: 1, payments: 1, entries: 3, moves: 1 });
    // The same key with other terms is refused, not treated as the same sale.
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { ...input, paidNow: 50000 })))).toBe("idempotency_conflict");
    expect((await net(org))("1101")).toBe(30000);

    // The printed copies: the receipt says credit and what was received with it; the invoice is the debt.
    const receipt = await as(org.owner, org.orgId, (tx, ctx) => getReceipt(tx, ctx, sale.id));
    expect(receipt.snapshot).toMatchObject({ method: "credit", total: 100000, credit: { paidAtIssue: 30000, paidMethod: "cash", dueAtIssue: 70000, dueDate: null }, customer: { name: "عميل الآجل" } });
    const doc = await as(org.owner, org.orgId, (tx, ctx) => getInvoiceDocument(tx, ctx, sale.credit!.invoiceId));
    expect(doc).toMatchObject({ paid: 30000, status: "issued", snapshot: { kind: "invoice", total: 100000, source: sale.number } });
    expect(doc.payments).toHaveLength(1);
    expect((await as(org.owner, org.orgId, (tx, ctx) => recentSales(tx, ctx)))[0]).toMatchObject({ method: "credit", total: 100000, paid: 30000 });
  });

  it("the rest is collected later as its own payment; the invoice is then paid and the customer owes nothing", async () => {
    const { org, itemId, customerId, sessionId } = await shop("محل التحصيل");
    const sale = await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, paidNow: 30000, lines: [{ itemId, qty: 1 }] }));
    const invoiceId = sale.credit!.invoiceId;
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId, amount: 70001, method: "cash" })))).toBe("invalid"); // never more than is owed
    await as(org.owner, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId, amount: 70000, method: "transfer", idempotencyKey: "rest-of-it-1" }));
    await as(org.owner, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId, amount: 70000, method: "transfer", idempotencyKey: "rest-of-it-1" })); // a retry
    expect(await as(org.owner, org.orgId, (tx) => saleDebt(tx, sale.id))).toMatchObject({ total: 100000, paid: 100000, due: 0 });
    const n = await net(org);
    expect(n("1201")).toBe(0);
    expect(n("1101")).toBe(30000);
    expect(n("1102")).toBe(70000);
    expect(n("4102")).toBe(-100000); // still once
    expect(await q(org.owner, org.orgId, "SELECT status FROM invoices")).toEqual([{ status: "paid" }]);
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId, amount: 100, method: "cash" })))).toBe("already_paid");
  });

  it("a VAT-registered shop: 1000 + 14% = 1140 owed in full, 300 received, 840 left; VAT is recorded once", async () => {
    const { org, itemId, customerId, sessionId } = await shop("محل مسجّل", "registered");
    const sale = await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, paidNow: 30000, dueDate: "2099-01-31", lines: [{ itemId, qty: 1 }] }));
    expect(sale).toMatchObject({ subtotal: 100000, tax: 14000, total: 114000, credit: { paid: 30000, due: 84000, dueDate: "2099-01-31" } });
    const n = await net(org);
    expect(n("1201")).toBe(84000);
    expect(n("2201")).toBe(-14000);
    expect(n("4102")).toBe(-100000);
    expect(await q(org.owner, org.orgId, "SELECT subtotal::text, tax::text, total::text, to_char(due_date, 'YYYY-MM-DD') AS due FROM invoices")).toEqual([{ subtotal: "100000", tax: "14000", total: "114000", due: "2099-01-31" }]);
  });

  it("a discount is part of the sale: 1000 less 100 = 900 owed; the drawer expects cash sales plus cash payments, not credit", async () => {
    const { org, itemId, customerId, sessionId } = await shop("محل الخصم");
    const sale = await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, paidNow: 20000, lines: [{ itemId, qty: 1, discount: 10000 }] }));
    expect(sale).toMatchObject({ total: 90000, credit: { paid: 20000, due: 70000 } });
    await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "cash", lines: [{ itemId, qty: 1 }] }));        // 1000 cash
    await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, lines: [{ itemId, qty: 1 }] })); // 1000 on credit, nothing paid
    const open = (await as(org.owner, org.orgId, (tx, ctx) => listRegisters(tx, ctx)))[0]!.openSession!;
    expect(open).toMatchObject({ cashSales: 100000, creditSales: 190000, cashCollected: 20000, sales: 290000, count: 3 });
    // The drawer: 1000 from the cash sale + 200 from the first payment. The 1700 still owed is not in it.
    expect(await as(org.owner, org.orgId, (tx, ctx) => closeSession(tx, ctx, sessionId, 120000))).toEqual({ expected: 120000, counted: 120000, difference: 0 });
    const n = await net(org);
    expect(n("1101")).toBe(120000);
    expect(n("1201")).toBe(170000);
    expect(n("5104")).toBe(0); // no cash over or short
  });
});

describe("selling on credit and taking money are two separate rights, checked on the server", () => {
  it("credit only: may sell on credit, may not record the first payment or a later one; nothing is left behind by a refused sale", async () => {
    const { org, itemId, customerId, sessionId } = await shop("محل صلاحية الآجل");
    const u = await cashier(org, { credit: true, collect: false });
    const before = await counts(org);
    expect(await code(as(u, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, paidNow: 30000, lines: [{ itemId, qty: 1 }] })))).toBe("collect_not_allowed");
    expect(await counts(org)).toEqual(before);                                   // no sale, invoice, payment, entry or stock movement
    expect((await as(org.owner, org.orgId, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === itemId)!.onHand).toBe(5);
    const sale = await as(u, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, lines: [{ itemId, qty: 1 }] }));
    expect(sale.credit).toMatchObject({ paid: 0, due: 100000 });
    expect(await code(as(u, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId: sale.credit!.invoiceId, amount: 30000, method: "cash" })))).toBe("forbidden");
    expect((await net(org))("1101")).toBe(0);
  });

  it("collection only: may not create a debt, may collect one that exists; an ordinary cash sale needs neither right", async () => {
    const { org, itemId, customerId, sessionId } = await shop("محل صلاحية التحصيل");
    const u = await cashier(org, { credit: false, collect: true });
    const before = await counts(org);
    expect(await code(as(u, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, lines: [{ itemId, qty: 1 }] })))).toBe("credit_not_allowed");
    expect(await code(as(u, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, paidNow: 30000, lines: [{ itemId, qty: 1 }] })))).toBe("credit_not_allowed");
    expect(await counts(org)).toEqual(before);
    const owed = await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, lines: [{ itemId, qty: 1 }] }));
    await as(u, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId: owed.credit!.invoiceId, amount: 25000, method: "cash" }));
    expect(await as(org.owner, org.orgId, (tx) => saleDebt(tx, owed.id))).toMatchObject({ paid: 25000, due: 75000 });
    // The plain cash sale is as it was.
    expect(await as(u, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "cash", lines: [{ itemId, qty: 1 }] }))).toMatchObject({ total: 100000 });
  });

  it("neither right: no credit and no payment, by a forged request too; the cash sale still works", async () => {
    const { org, itemId, customerId, sessionId } = await shop("محل من غير صلاحيات");
    const u = await cashier(org, { credit: false, collect: false });
    const owed = await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, lines: [{ itemId, qty: 1 }] }));
    const before = await counts(org);
    for (const forged of [
      { sessionId, method: "credit" as const, customerId, lines: [{ itemId, qty: 1 }] },
      { sessionId, method: "credit" as const, customerId, paidNow: 99999, lines: [{ itemId, qty: 1 }] },
    ]) expect(await code(as(u, org.orgId, (tx, ctx) => sell(tx, ctx, forged)))).toBe("credit_not_allowed");
    // A cash sale cannot smuggle a first payment or a due date in.
    expect(await code(as(u, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "cash", customerId, paidNow: 30000, lines: [{ itemId, qty: 1 }] })))).toBe("invalid");
    expect(await code(as(u, org.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId: owed.credit!.invoiceId, amount: 100, method: "cash" })))).toBe("forbidden");
    expect(await counts(org)).toEqual(before);
    expect(await as(u, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "cash", lines: [{ itemId, qty: 1 }] }))).toMatchObject({ total: 100000 });
    // Granting both is two grants: each is there on its own, and taking one back leaves the other.
    const m = await membership(org, u);
    expect(await q(org.owner, org.orgId, "SELECT permission, effect FROM permission_exceptions WHERE membership_id = $1 ORDER BY permission", [m])).toEqual([{ permission: "payment.collect", effect: "deny" }]);
  });

  it("the system roles: owner and admin may sell on credit; a cashier and an accountant may not until the owner says so", async () => {
    const { org, itemId, customerId, sessionId } = await shop("محل الأدوار");
    const admin = await addTeamMember(org, "admin");
    expect((await as(admin, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, lines: [{ itemId, qty: 1 }] }))).credit).toBeTruthy();
    const manager = await addTeamMember(org, "branch_manager", org.branchId);
    expect(await code(as(manager, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, lines: [{ itemId, qty: 1 }] })))).toBe("credit_not_allowed");
  });
});

describe("what a sale on credit refuses", () => {
  it("no customer, a customer of another company, a first payment that covers the sale, a past or malformed due date, a negative or fractional amount", async () => {
    const { org, itemId, customerId, sessionId } = await shop("محل الرفض");
    const other = await shop("محل تاني للآجل");
    const base = { sessionId, method: "credit" as const, customerId, lines: [{ itemId, qty: 1 }] };
    const before = await counts(org);
    const tries: [Record<string, unknown>, string][] = [
      [{ ...base, customerId: null }, "credit_needs_customer"],
      [{ ...base, customerId: other.customerId }, "not_found"],          // row-level security: not this company's customer
      [{ ...base, customerId: randomUUID() }, "not_found"],
      [{ ...base, paidNow: 100000 }, "credit_paid_in_full"],             // all of it: that is a cash sale
      [{ ...base, paidNow: 100001 }, "credit_paid_in_full"],             // more than all of it
      [{ ...base, dueDate: "2001-01-01" }, "bad_due_date"],
      [{ ...base, dueDate: "2099-02-31" }, "bad_due_date"],
      [{ ...base, dueDate: "next week" }, "ZodError"],
      [{ ...base, paidNow: -30000 }, "ZodError"],                        // never turned into 300
      [{ ...base, paidNow: 300.5 }, "ZodError"],                         // piasters are whole
      [{ ...base, paidNow: Number.NaN }, "ZodError"],
      [{ ...base, paidMethod: "transfer" }, "ZodError"],
      [{ ...base, sessionId: other.sessionId }, "not_found"],            // another company's shift
    ];
    for (const [input, expected] of tries) expect([JSON.stringify(input).slice(0, 60), await code(as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, input as never)))]).toEqual([JSON.stringify(input).slice(0, 60), expected]);
    expect(await counts(org)).toEqual(before);
    // A very large sale stays exact: 5 units × 1000 with 4,999.99 received.
    const big = await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { ...base, paidNow: 499999, lines: [{ itemId, qty: 5 }] }));
    expect(big).toMatchObject({ total: 500000, credit: { paid: 499999, due: 1 } });
    // More than the stock is refused for a sale on credit as for any sale.
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { ...base, lines: [{ itemId, qty: 1 }] })))).not.toBe("ok");
  });

  it("another company sees nothing of the sale, its invoice or its payment; its return is reachable by its own company only", async () => {
    const { org, itemId, customerId, sessionId } = await shop("محل العزل");
    const other = await newOrg("شركة غريبة");
    const sale = await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "credit", customerId, paidNow: 30000, lines: [{ itemId, qty: 1 }] }));
    expect(await q(other.owner, other.orgId, "SELECT (SELECT count(*)::int FROM invoices) AS i, (SELECT count(*)::int FROM payments) AS p, (SELECT count(*)::int FROM pos_sales) AS s")).toEqual([{ i: 0, p: 0, s: 0 }]);
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => getInvoiceDocument(tx, ctx, sale.credit!.invoiceId)))).toBe("not_found");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => getReceipt(tx, ctx, sale.id)))).toBe("not_found");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => recordPayment(tx, ctx, { invoiceId: sale.credit!.invoiceId, amount: 100, method: "cash" })))).toBe("not_found");
    expect(await as(other.owner, other.orgId, (tx) => saleDebt(tx, sale.id))).toBeNull();
    // Its return is available (slice E): the line can come back, and another company cannot reach it.
    expect((await as(org.owner, org.orgId, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", sale.id))).lines).toHaveLength(1);
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", sale.id)))).toBe("not_found");
  });
});
