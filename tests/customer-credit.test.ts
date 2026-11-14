// ERP phase 2, slice C: a customer's purchase credit.
// Kept only from the excess of a receipt and only when the customer agreed then; a liability of
// the shop, never income. Used on a later sale in whole or in part, only when asked for, by
// someone who may collect; never cash, never below zero, never twice.
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem } from "@/modules/inventory/service";
import { closeSession, getReceipt, listRegisters, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { getInvoiceDocument } from "@/modules/billing/service";
import { createCustomer } from "@/modules/catalog/service";
import { addException } from "@/modules/orgs/exceptions";
import { CREDIT_CONSENT_AR, customerDebt, getReceiptRecord, recordReceipt } from "@/modules/collections/service";
import { creditBalance, customersWithCredit } from "@/modules/collections/credit";
import { trialBalance } from "@/modules/ledger/service";
import { balanceSheet, incomeStatement } from "@/modules/reports/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg, type TestOrg } from "./helpers";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");

/** A shop (not VAT-registered) with an item at 100 a unit, a customer who owes 500 on credit, and an open shift. */
async function shop(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "صنف", salePrice: 10000, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 100, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل الرصيد", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    const sessionId = await openSession(tx, ctx, registerId, 0);
    const owed = await sell(tx, ctx, { sessionId, method: "credit", customerId, lines: [{ itemId, qty: 5 }] }); // owes 500
    return { org, itemId, customerId, sessionId, invoiceId: owed.credit!.invoiceId };
  });
}
type Shop = Awaited<ReturnType<typeof shop>>;
const books = async (org: TestOrg) => {
  const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
  expect(tb.reduce((a, r) => a + r.debit, 0)).toBe(tb.reduce((a, r) => a + r.credit, 0));
  const of = (c: string) => { const r = tb.find((x) => x.code === c)!; return r.debit - r.credit; };
  return { cash: of("1101"), receivable: of("1201"), owedToCustomers: 0 - of("2104"), revenue: 0 - of("4102") };
};
const balance = (s: Shop) => as(s.org.owner, s.org.orgId, (tx) => creditBalance(tx, s.customerId));
/** The customer pays 600 against a debt of 500 and agrees to leave the 100 as purchase credit. */
const overpay = (s: Shop) => as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, {
  customerId: s.customerId, amount: 60000, method: "cash", allocations: [{ invoiceId: s.invoiceId, amount: 50000 }], keepExcess: 10000, customerAgreed: true,
}));

describe("an excess kept as purchase credit", () => {
  it("only with the customer's agreement: 600 paid against 500 owed keeps 100 as a liability, not income", async () => {
    const s = await shop("محل الزيادة");
    const before = await books(s.org);
    const r = await overpay(s);
    expect(r).toMatchObject({ amount: 60000, creditKept: 10000 });
    const after = await books(s.org);
    // Dr الصندوق 600 / Cr العملاء 500 / Cr رصيد مشتريات للعملاء 100. Revenue untouched.
    expect(after).toEqual({ cash: before.cash + 60000, receivable: 0, owedToCustomers: 10000, revenue: before.revenue });
    expect(await balance(s)).toBe(10000);
    const bs = await as(s.org.owner, s.org.orgId, (tx, ctx) => balanceSheet(tx, ctx, "2100-01-01"));
    expect(bs.liabilities).toEqual([{ code: "2104", nameAr: "رصيد مشتريات للعملاء", amount: 10000 }]);
    expect(bs.totalAssets).toBe(bs.totalLiabilitiesAndEquity);
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => incomeStatement(tx, ctx, "2000-01-01", "2100-01-01"))).totalRevenue).toBe(before.revenue);
    // The agreement is on the receipt: the words, who recorded it and when.
    const rec = await q<{ credit_kept: string; consent: { agreed: boolean; statement: string; recordedBy: string; recordedAt: string; amount: number } }>(s.org.owner, s.org.orgId, "SELECT credit_kept::text, consent FROM receipts");
    expect(rec[0]).toMatchObject({ credit_kept: "10000", consent: { agreed: true, statement: CREDIT_CONSENT_AR, recordedBy: s.org.owner.id, amount: 10000 } });
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => getReceiptRecord(tx, ctx, r.id))).toMatchObject({ amount: 60000, creditKept: 10000, consentStatement: CREDIT_CONSENT_AR, creditNow: 10000 });
    expect(await as(s.org.owner, s.org.orgId, (tx) => customersWithCredit(tx))).toEqual([{ customerId: s.customerId, name: "عميل الرصيد", balance: 10000 }]);
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => customerDebt(tx, ctx, s.customerId))).credit).toBe(10000);
  });

  it("no agreement, no credit: the excess is refused and nothing is recorded; an excess is never hidden, and never kept while a debt remains", async () => {
    const s = await shop("محل من غير موافقة");
    const before = await books(s.org);
    const base = { customerId: s.customerId, method: "cash" as const };
    const tries: [Record<string, unknown>, string][] = [
      [{ ...base, amount: 60000, allocations: [{ invoiceId: s.invoiceId, amount: 50000 }], keepExcess: 10000 }, "credit_needs_consent"],                          // not agreed
      [{ ...base, amount: 60000, allocations: [{ invoiceId: s.invoiceId, amount: 50000 }], keepExcess: 10000, customerAgreed: false }, "credit_needs_consent"],
      [{ ...base, amount: 60000, allocations: [{ invoiceId: s.invoiceId, amount: 50000 }] }, "allocation_mismatch"],                                               // the 100 is not swallowed
      [{ ...base, amount: 60000, allocations: [{ invoiceId: s.invoiceId, amount: 50000 }], customerAgreed: true }, "allocation_mismatch"],                         // agreeing alone creates nothing
      [{ ...base, amount: 40000, allocations: [{ invoiceId: s.invoiceId, amount: 30000 }], keepExcess: 10000, customerAgreed: true }, "excess_with_debt"],         // still owes 200
      [{ ...base, amount: 60000, allocations: [{ invoiceId: s.invoiceId, amount: 50000 }], keepExcess: -10000, customerAgreed: true }, "ZodError"],
      [{ ...base, amount: 10000, allocations: [], keepExcess: 10000, customerAgreed: true }, "ZodError"],                                                          // not a deposit box: no debt paid, no credit
    ];
    for (const [input, expected] of tries) expect([JSON.stringify(input).slice(60, 170), await code(as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, input as never)))]).toEqual([JSON.stringify(input).slice(60, 170), expected]);
    expect(await books(s.org)).toEqual(before);
    expect(await balance(s)).toBe(0);
    expect(await q(s.org.owner, s.org.orgId, "SELECT (SELECT count(*)::int FROM receipts) AS r, (SELECT count(*)::int FROM customer_credit_moves) AS m")).toEqual([{ r: 0, m: 0 }]);
    // The customer who does not agree pays what is owed; the rest never enters the books.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { ...base, amount: 50000, allocations: [{ invoiceId: s.invoiceId, amount: 50000 }] }));
    expect(await books(s.org)).toMatchObject({ cash: before.cash + 50000, receivable: 0, owedToCustomers: 0 });
  });

  it("cash kept as credit that went into a till's drawer is in the drawer: the shift expects all 600, not only the 500 that paid the invoice", async () => {
    const s = await shop("محل درج الزيادة");
    await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, {
      customerId: s.customerId, amount: 60000, method: "cash", posSessionId: s.sessionId, allocations: [{ invoiceId: s.invoiceId, amount: 50000 }], keepExcess: 10000, customerAgreed: true,
    }));
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => listRegisters(tx, ctx)))[0]!.openSession).toMatchObject({ cashCollected: 60000, cashSales: 0 });
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 60000))).toEqual({ expected: 60000, counted: 60000, difference: 0 });
  });

  it("a retry keeps the credit once; the same key with other terms is refused", async () => {
    const s = await shop("محل إعادة الزيادة");
    const input = { customerId: s.customerId, amount: 60000, method: "cash" as const, allocations: [{ invoiceId: s.invoiceId, amount: 50000 }], keepExcess: 10000, customerAgreed: true, idempotencyKey: `over-${randomUUID()}` };
    const first = await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, input));
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, input))).toEqual(first);
    expect(await balance(s)).toBe(10000);
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { ...input, amount: 70000, keepExcess: 20000 })))).toBe("idempotency_conflict");
    expect(await balance(s)).toBe(10000);
  });
});

describe("using purchase credit on a later sale", () => {
  it("40 of 100 on a cash sale of 100: 60 in cash, 60 of credit left; no payment or receipt is recorded for the credit", async () => {
    const s = await shop("محل استخدام الرصيد");
    await overpay(s);
    const before = await books(s.org);
    const counts = () => q<{ payments: number; receipts: number }>(s.org.owner, s.org.orgId, "SELECT (SELECT count(*)::int FROM payments) AS payments, (SELECT count(*)::int FROM receipts) AS receipts").then((r) => r[0]!);
    const c0 = await counts();
    const key = `use-${randomUUID()}`;
    const input = { sessionId: s.sessionId, method: "cash" as const, customerId: s.customerId, useCredit: 4000, lines: [{ itemId: s.itemId, qty: 1 }], idempotencyKey: key };
    const sale = await as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, input));
    expect(sale).toMatchObject({ total: 10000, creditApplied: 4000, creditLeft: 6000 });
    expect(sale.credit).toBeUndefined(); // not a sale on credit: nothing is owed
    // Dr الصندوق 60 + Dr رصيد مشتريات للعملاء 40 / Cr المبيعات 100.
    expect(await books(s.org)).toEqual({ cash: before.cash + 6000, receivable: 0, owedToCustomers: 6000, revenue: before.revenue + 10000 });
    expect(await balance(s)).toBe(6000);
    expect(await counts()).toEqual(c0); // using credit is not a cash receipt
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getReceipt(tx, ctx, sale.id))).snapshot).toMatchObject({ method: "cash", total: 10000, creditApplied: 4000 });
    // A retry spends the credit once.
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, input))).id).toBe(sale.id);
    expect(await balance(s)).toBe(6000);
    // The drawer: the first receipt's 600 went to the shop's cash, so the shift expects only this sale's 60.
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => listRegisters(tx, ctx)))[0]!.openSession).toMatchObject({ cashSales: 6000, fromCustomerCredit: 4000, sales: 60000 });
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 6000))).toEqual({ expected: 6000, counted: 6000, difference: 0 });
  });

  it("all of a sale from credit takes no money at all; the rest of the credit stays for another day", async () => {
    const s = await shop("محل بيع بالرصيد كله");
    await overpay(s);
    const before = await books(s.org);
    const sale = await as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", customerId: s.customerId, useCredit: 10000, lines: [{ itemId: s.itemId, qty: 1 }] }));
    expect(sale).toMatchObject({ total: 10000, creditApplied: 10000, creditLeft: 0 });
    expect(await books(s.org)).toEqual({ cash: before.cash, receivable: 0, owedToCustomers: 0, revenue: before.revenue + 10000 });
    expect(await as(s.org.owner, s.org.orgId, (tx) => customersWithCredit(tx))).toEqual([]);
  });

  it("on a sale on credit: 1000 sold, 60 from credit, 300 paid now, 640 owed; the invoice shows the credit as a settlement, not as money", async () => {
    const s = await shop("محل آجل بالرصيد");
    await overpay(s);
    const before = await books(s.org);
    const sale = await as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, useCredit: 6000, paidNow: 30000, lines: [{ itemId: s.itemId, qty: 10 }] }));
    expect(sale).toMatchObject({ total: 100000, creditApplied: 6000, creditLeft: 4000, credit: { paid: 30000, due: 64000 } });
    expect(await books(s.org)).toEqual({ cash: before.cash + 30000, receivable: 64000, owedToCustomers: 4000, revenue: before.revenue + 100000 });
    const doc = await as(s.org.owner, s.org.orgId, (tx, ctx) => getInvoiceDocument(tx, ctx, sale.credit!.invoiceId));
    expect(doc.paid).toBe(36000);
    expect(doc.payments.map((p) => [p.method, p.amount]).sort()).toEqual([["cash", 30000], ["customer_credit", 6000]]);
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getReceipt(tx, ctx, sale.id))).snapshot).toMatchObject({ creditApplied: 6000, credit: { paidAtIssue: 30000, dueAtIssue: 64000 } });
    // Credit and a first payment that together cover the sale: that is not a sale on credit.
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, useCredit: 4000, paidNow: 6000, lines: [{ itemId: s.itemId, qty: 1 }] })))).toBe("credit_paid_in_full");
    expect(await balance(s)).toBe(4000);
  });

  it("refuses: more than the customer has, more than the sale, no customer, another customer's or company's credit, a negative amount; nothing is spent by a refused sale", async () => {
    const s = await shop("محل رفض الرصيد");
    await overpay(s);
    const other = await as(s.org.owner, s.org.orgId, (tx, ctx) => createCustomer(tx, ctx, { name: "عميل من غير رصيد", phone: null }));
    const foreign = await shop("محل غريب بالرصيد");
    const before = await books(s.org);
    const base = { sessionId: s.sessionId, method: "cash" as const, customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] };
    const tries: [Record<string, unknown>, string][] = [
      [{ ...base, useCredit: 10001, lines: [{ itemId: s.itemId, qty: 2 }] }, "credit_not_enough"],     // has 100
      [{ ...base, useCredit: 10000, lines: [{ itemId: s.itemId, qty: 0.5 }] }, "bad_quantity"],
      [{ ...base, useCredit: 10000, lines: [{ itemId: s.itemId, qty: 1, discount: 5000 }] }, "credit_more_than_sale"], // the sale is 50
      [{ ...base, useCredit: 4000, customerId: null }, "credit_needs_customer"],
      [{ ...base, useCredit: 4000, customerId: other }, "credit_not_enough"],                           // has none
      [{ ...base, useCredit: 4000, customerId: foreign.customerId }, "not_found"],                     // another company's customer
      [{ ...base, useCredit: -4000 }, "ZodError"],                                                     // never 40
      [{ ...base, useCredit: 40.5 }, "ZodError"],
    ];
    for (const [input, expected] of tries) expect([JSON.stringify(input).slice(50, 150), await code(as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, input as never)))]).toEqual([JSON.stringify(input).slice(50, 150), expected]);
    expect(await books(s.org)).toEqual(before);
    expect(await balance(s)).toBe(10000);
    // The other company cannot see or spend it either.
    expect(await as(foreign.org.owner, foreign.org.orgId, (tx) => creditBalance(tx, s.customerId))).toBe(0);
    expect(await as(foreign.org.owner, foreign.org.orgId, (tx) => customersWithCredit(tx))).toEqual([]);
  });

  it("two sales spending the same credit at the same moment: the customer's 100 is spent once", async () => {
    const s = await shop("محل الرصيد المتزامن");
    await overpay(s);
    const spend = () => as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", customerId: s.customerId, useCredit: 10000, lines: [{ itemId: s.itemId, qty: 1 }] }));
    const results = await Promise.all(Array.from({ length: 5 }, () => code(spend())));
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(results.filter((r) => r !== "ok").every((r) => r === "credit_not_enough")).toBe(true);
    expect(await balance(s)).toBe(0);
    expect((await books(s.org)).owedToCustomers).toBe(0);
    // The database itself refuses a balance below zero, whatever the application does.
    const entry = (await q<{ id: string }>(s.org.owner, s.org.orgId, "SELECT journal_entry_id AS id FROM customer_credit_moves LIMIT 1"))[0]!.id;
    const sale = (await q<{ id: string }>(s.org.owner, s.org.orgId, "SELECT id FROM pos_sales WHERE credit_applied = 0 LIMIT 1"))[0]!.id;
    expect(await code(q(s.org.owner, s.org.orgId,
      "INSERT INTO customer_credit_moves (org_id, branch_id, customer_id, amount, kind, pos_sale_id, journal_entry_id, created_by) VALUES (app_current_org(), $1, $2, -1, 'applied', $3, $4, $5)",
      [s.org.branchId, s.customerId, sale, entry, s.org.owner.id]))).toBe("rejected"); // the table's own guard (a check violation)
    // …and a credit record cannot be edited or deleted by the application.
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE customer_credit_moves SET amount = 999999"))).toBe("42501");
    expect(await code(q(s.org.owner, s.org.orgId, "DELETE FROM customer_credit_moves"))).toBe("42501");
  });

  it("needs the right to collect: a cashier who only sells (or only sells on credit) cannot spend a customer's credit, by a forged request either", async () => {
    const s = await shop("محل صلاحية الرصيد");
    await overpay(s);
    const member = async (rights: { credit: boolean; collect: boolean }) => {
      const u = await addTeamMember(s.org, "receptionist", s.org.branchId);
      const m = (await q<{ id: string }>(s.org.owner, s.org.orgId, "SELECT id FROM memberships WHERE user_id = $1", [u.id]))[0]!.id;
      if (rights.credit) await as(s.org.owner, s.org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "sale.credit", effect: "allow" }));
      if (!rights.collect) await as(s.org.owner, s.org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "payment.collect", effect: "deny" }));
      return u;
    };
    const use = (u: User, method: "cash" | "credit") => as(u, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method, customerId: s.customerId, useCredit: 4000, lines: [{ itemId: s.itemId, qty: 1 }] }));
    const seller = await member({ credit: false, collect: false });
    expect(await code(use(seller, "cash"))).toBe("credit_use_not_allowed");
    const creditOnly = await member({ credit: true, collect: false });
    expect(await code(use(creditOnly, "cash"))).toBe("credit_use_not_allowed");
    expect(await code(use(creditOnly, "credit"))).toBe("credit_use_not_allowed");
    expect(await balance(s)).toBe(10000);
    // The same people still sell without the credit.
    expect(await as(seller, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] }))).toMatchObject({ total: 10000 });
    // A collector (no right to sell on credit) may use it on a cash sale.
    const collector = await member({ credit: false, collect: true });
    expect(await use(collector, "cash")).toMatchObject({ creditApplied: 4000, creditLeft: 6000 });
  });
});
