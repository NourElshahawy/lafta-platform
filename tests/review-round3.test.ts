// ERP phase 2, second independent review (fix round 3). Four defects, each reproduced here first:
//   P2-R3-01  money given back by a correction left from a place it had not come into (a card
//             collection paid back out of a cash drawer filled by other sales);
//   P2-R3-02  the sales list called everything that lowered a debt «paid»;
//   P2-R3-03  a draft saved in one branch could be confirmed on a shift of another;
//   P2-R3-04  two saves at the same moment could pass the cap on a seller's open drafts.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem, createWarehouse, listItems, listWarehouses } from "@/modules/inventory/service";
import { closeSession, createRegister, listRegisters, openSession, recentSales, saleDebt, sell, setupPointOfSale } from "@/modules/pos/service";
import { MAX_DRAFTS, myDrafts, saveSaleDraft, sellFromDraft } from "@/modules/pos/drafts";
import { getInvoiceDocument } from "@/modules/billing/service";
import { settlementWords } from "@/modules/billing/settlement-words";
import { adjustInvoice, getAdjustment, refundSources } from "@/modules/billing/adjustments";
import { createCustomer } from "@/modules/catalog/service";
import { recordReceipt } from "@/modules/collections/service";
import { creditBalance } from "@/modules/collections/credit";
import { approveReturn, createReturn, postReturn, returnableLines, submitReturn, updateReturnSettings } from "@/modules/returns/service";
import { trialBalance } from "@/modules/ledger/service";
import { createBranch } from "@/modules/orgs/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg, recordReturnPolicyApproval, type TestOrg } from "./helpers";
import { setupTransaction } from "@/server/kernel/lock-order";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");

/** A shop with an item at 100 (cost 60, 20 on hand) and a customer who bought 10 on credit (1000), paying `paidNow` at the till by `paidMethod`. */
async function sold(name: string, paidNow: number, paidMethod: "cash" | "card" = "cash") {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "كرسي", salePrice: 10000, taxBp: 1400, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 20, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل الجولة التالتة", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    const sessionId = await openSession(tx, ctx, registerId, 0);
    const sale = await sell(tx, ctx, { sessionId, method: "credit", customerId, paidNow, paidMethod, lines: [{ itemId, qty: 10 }] });
    return { org, itemId, customerId, registerId, sessionId, sale, invoiceId: sale.credit!.invoiceId };
  });
}
type Sold = Awaited<ReturnType<typeof sold>>;
const books = async (org: TestOrg) => {
  const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
  expect(tb.reduce((a, r) => a + r.debit, 0)).toBe(tb.reduce((a, r) => a + r.credit, 0)); // always balanced
  const of = (c: string) => { const r = tb.find((x) => x.code === c); return r ? r.debit - r.credit : 0; };
  return { cash: of("1101"), bank: of("1102"), receivable: of("1201"), stock: of("1301"), credit: 0 - of("2104"), revenue: 0 - of("4102"), cogs: of("5102") };
};
const onHand = async (s: Sold) => (await as(s.org.owner, s.org.orgId, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === s.itemId)!.onHand;
const debt = async (s: Sold) => (await as(s.org.owner, s.org.orgId, (tx) => saleDebt(tx, s.sale.id)))!;
const collect = (s: Sold, amount: number, method: "cash" | "card" | "transfer", more: Record<string, unknown> = {}) =>
  as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount, method, allocations: [{ invoiceId: s.invoiceId, amount }], ...more }));
const adjust = (s: Sold, input: Record<string, unknown>, by: User = s.org.owner, orgId = s.org.orgId) =>
  as(by, orgId, (tx, ctx) => adjustInvoice(tx, ctx, { invoiceId: s.invoiceId, reason: "الفاتورة صدرت بالغلط", ...input } as never));
/** Unrelated cash into the till: somebody else buys `qty` for cash. */
const cashSale = (s: Sold, qty: number, sessionId = s.sessionId) => as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "cash", lines: [{ itemId: s.itemId, qty }] }));
const tills = async (s: Sold) => Object.fromEntries((await as(s.org.owner, s.org.orgId, (tx, ctx) => listRegisters(tx, ctx))).map((g) => [g.id, g.openSession]));
const counts = (s: Sold) => q<{ entries: number; payments: number; moves: number; adjustments: number; credit: number }>(s.org.owner, s.org.orgId,
  `SELECT (SELECT count(*)::int FROM journal_entries) AS entries, (SELECT count(*)::int FROM payments) AS payments, (SELECT count(*)::int FROM stock_moves) AS moves,
          (SELECT count(*)::int FROM invoice_adjustments) AS adjustments, (SELECT count(*)::int FROM customer_credit_moves) AS credit`).then((r) => r[0]!);
const parts = (s: Sold) => q<{ method: string; back_as: string; amount: string; pos_session_id: string | null }>(s.org.owner, s.org.orgId,
  "SELECT method, back_as, amount::text, pos_session_id FROM invoice_adjustment_refunds ORDER BY created_at, method");

describe("P2-R3-01: money a correction gives back leaves the place it came into, never another", () => {
  it("300 collected by card is not paid back out of a cash drawer filled by another sale; a card refund is refused whole, and nothing moves", async () => {
    const s = await sold("محل كارت ودرج", 30000, "card");
    await cashSale(s, 3); // 300 of somebody else's cash in the same drawer
    expect((await tills(s))[s.registerId]).toMatchObject({ cashSales: 30000, cardCollected: 30000, cashRefunds: 0 });
    const before = await books(s.org);
    expect(before).toMatchObject({ cash: 30000, bank: 30000, receivable: 70000 });
    const n = await counts(s);
    // The defect: this used to succeed, taking the 300 from the drawer and leaving the card collection in the bank.
    expect(await code(adjust(s, { kind: "not_delivered", backAs: "cash" }))).toBe("adjust_back_original_only");
    expect(await code(adjust(s, { kind: "not_delivered", backAs: "transfer" }))).toBe("adjust_back_original_only");
    // The way it came: a card refund goes through the card provider, which the platform does not do. Refused whole.
    expect(await code(adjust(s, { kind: "not_delivered", backAs: "original" }))).toBe("adjust_back_provider");
    expect(await code(adjust(s, { kind: "value", amount: 80000, backAs: "original" }))).toBe("adjust_back_provider");
    expect(await code(adjust(s, { kind: "not_delivered" }))).toBe("adjust_back_needed");
    expect(await books(s.org)).toEqual(before);
    expect(await counts(s)).toEqual(n);
    expect(await onHand(s)).toBe(7); // the cancelled goods were not put back either
    expect((await tills(s))[s.registerId]).toMatchObject({ cashRefunds: 0 });
    expect(await debt(s)).toMatchObject({ paid: 30000, due: 70000 });
    // What the screen is told before anyone presses: the 300 came by card and cannot go back from here.
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => refundSources(tx, ctx, s.invoiceId))).toMatchObject([{ method: "card", left: 30000, way: "provider" }]);
    // A correction that gives nothing back is not affected: 700 is still owed, 500 of it is corrected.
    const small = await adjust(s, { kind: "value", amount: 50000 });
    expect(small).toMatchObject({ settled: 50000, back: 0, backAs: null, backParts: [] });
    // The drawer still holds exactly the other sale's cash.
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 30000))).toMatchObject({ expected: 30000, difference: 0 });
  });

  it("the only other form is the customer's own choice to keep it as purchase credit, recorded: no money leaves the drawer or the bank", async () => {
    const s = await sold("محل كارت ورصيد", 30000, "card");
    await cashSale(s, 3);
    const before = await books(s.org);
    expect(await code(adjust(s, { kind: "not_delivered", backAs: "customer_credit" }))).toBe("credit_needs_consent");
    expect(await books(s.org)).toEqual(before);
    const a = await adjust(s, { kind: "not_delivered", backAs: "customer_credit", customerAgreed: true });
    expect(a).toMatchObject({ settled: 70000, back: 30000, backAs: "customer_credit", backParts: [{ method: "card", backAs: "customer_credit", amount: 30000 }] });
    expect(await books(s.org)).toEqual({ ...before, receivable: 0, revenue: 30000, credit: 30000, stock: before.stock + 60000, cogs: before.cogs - 60000 });
    expect(await as(s.org.owner, s.org.orgId, (tx) => creditBalance(tx, s.customerId))).toBe(30000);
    expect((await tills(s))[s.registerId]).toMatchObject({ cashRefunds: 0 });
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getAdjustment(tx, ctx, a.id))).consentStatement).toMatch(/وافق/);
  });

  it("a mixed collection is broken down by its real receipts, newest first: a transfer goes back by transfer (confirmed by the person), cash to the drawer it was put in", async () => {
    const s = await sold("محل تحصيل مخلوط", 20000); // 200 cash at the till
    await collect(s, 30000, "transfer"); // then 300 by bank transfer: owes 500
    await cashSale(s, 5); // 500 of other people's cash in the drawer
    const before = await books(s.org);
    expect(before).toMatchObject({ cash: 70000, bank: 30000, receivable: 50000 });
    // 700 off: 500 settles the debt, 200 goes back; the newest money on the invoice is the transfer.
    expect(await code(adjust(s, { kind: "value", amount: 70000, backAs: "cash" }))).toBe("adjust_back_original_only");
    expect(await code(adjust(s, { kind: "value", amount: 70000, backAs: "original" }))).toBe("adjust_transfer_unconfirmed");
    expect(await code(adjust(s, { kind: "value", amount: 70000, backAs: "original", transferSent: true }))).toBe("adjust_transfer_unconfirmed"); // confirmed, but no reference of the transfer
    expect(await books(s.org)).toEqual(before);
    const a = await adjust(s, { kind: "value", amount: 70000, backAs: "original", transferSent: true, transferRef: "TRX-4411", idempotencyKey: "r3-mixed-0001" });
    expect(a).toMatchObject({ settled: 50000, back: 20000, backAs: "original", backParts: [{ method: "transfer", backAs: "transfer", amount: 20000 }] });
    expect(await books(s.org)).toEqual({ ...before, bank: 10000, receivable: 0, revenue: before.revenue - 70000 });
    expect((await tills(s))[s.registerId]).toMatchObject({ cashRefunds: 0 });
    // The same request again is the same correction: nothing goes back twice.
    expect((await adjust(s, { kind: "value", amount: 70000, backAs: "original", transferSent: true, transferRef: "TRX-4411", idempotencyKey: "r3-mixed-0001" })).id).toBe(a.id);
    expect(await books(s.org)).toMatchObject({ bank: 10000, cash: 70000 });
    // What is left to give back, by receipt: 100 of the transfer, then the 200 cash.
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => refundSources(tx, ctx, s.invoiceId))).toMatchObject([
      { method: "transfer", amount: 30000, left: 10000, way: "transfer" }, { method: "cash", amount: 20000, left: 20000, way: "cash" },
    ]);
    // The last 300 of the invoice: all of it goes back, 100 by transfer and 200 from the drawer the cash was put in.
    const b = await adjust(s, { kind: "value", amount: 30000, backAs: "original", transferSent: true, transferRef: "TRX-4412" });
    expect(b).toMatchObject({ settled: 0, back: 30000, backAs: "original" });
    expect([...b.backParts].sort((x, y) => x.amount - y.amount)).toMatchObject([{ method: "transfer", backAs: "transfer", amount: 10000 }, { method: "cash", backAs: "cash", amount: 20000 }]);
    expect(await books(s.org)).toEqual({ ...before, cash: 50000, bank: 0, receivable: 0, revenue: before.revenue - 100000 });
    expect((await tills(s))[s.registerId]).toMatchObject({ cashRefunds: 20000 });
    expect(await parts(s)).toEqual([
      { method: "transfer", back_as: "transfer", amount: "20000", pos_session_id: null },
      { method: "cash", back_as: "cash", amount: "20000", pos_session_id: s.sessionId },
      { method: "transfer", back_as: "transfer", amount: "10000", pos_session_id: null },
    ]);
    expect((await debt(s)).settlement).toEqual({ received: 50000, fromCredit: 0, creditNotes: 50000, givenBack: 50000, givenBackCash: 20000, givenBackBank: 30000, keptAsCredit: 0, creditReturned: 0, owedBack: 0, netRetained: 0 });
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 50000))).toMatchObject({ expected: 50000, difference: 0 });
    const log = await q<{ data: { backParts?: unknown[]; transferConfirmedBy?: string; transferRef?: string } }>(s.org.owner, s.org.orgId, "SELECT data FROM audit_log WHERE action = 'invoice.adjust' ORDER BY id");
    expect(log[0]!.data).toMatchObject({ transferConfirmedBy: s.org.owner.id, transferRef: "TRX-4411", backParts: [{ method: "transfer", backAs: "transfer", amount: 20000 }] });
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getAdjustment(tx, ctx, a.id))).transferRef).toBe("TRX-4411");
    // The database holds the same rule: no row turns one way of paying into another, gives back more than was paid, or is rewritten.
    const pay = await q<{ id: string; method: string; branch_id: string }>(s.org.owner, s.org.orgId, "SELECT id, method, branch_id FROM payments WHERE invoice_id = $1 AND method IN ('cash', 'transfer') ORDER BY method", [s.invoiceId]);
    const ins = (paymentId: string, method: string, backAs: string, amount: number, session: string | null) => code(q(s.org.owner, s.org.orgId,
      "INSERT INTO invoice_adjustment_refunds (org_id, branch_id, adjustment_id, payment_id, method, back_as, amount, pos_session_id) VALUES (app_current_org(), $1, $2, $3, $4, $5, $6, $7)",
      [pay[0]!.branch_id, a.id, paymentId, method, backAs, amount, session]));
    expect(await ins(pay[1]!.id, "transfer", "cash", 1, s.sessionId)).toBe("rejected"); // a transfer as cash
    expect(await ins(pay[1]!.id, "cash", "cash", 1, s.sessionId)).toBe("rejected"); // not that payment's method
    expect(await ins(pay[1]!.id, "transfer", "transfer", 1, null)).toBe("rejected"); // more than the payment
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE invoice_adjustment_refunds SET amount = 1"))).toBe("42501");
    expect(await code(q(s.org.owner, s.org.orgId, "DELETE FROM invoice_adjustment_refunds"))).toBe("42501");
  });

  it("cash goes back from the till it was put in, not the till of the sale; cash collected outside a till is not taken from any drawer", async () => {
    const s = await sold("محل درجين", 0);
    const second = await as(s.org.owner, s.org.orgId, async (tx, ctx) => {
      const registerId = await createRegister(tx, ctx, { name: "كاشير تاني", warehouseId: (await listWarehouses(tx, ctx))[0]!.id });
      return { registerId, sessionId: await openSession(tx, ctx, registerId, 0) };
    });
    await collect(s, 30000, "cash", { posSessionId: second.sessionId }); // the customer paid 300 at the second till
    await cashSale(s, 4); // the first till (where the invoice was made) holds 400 of other sales
    const a = await adjust(s, { kind: "not_delivered", backAs: "original" });
    expect(a.backParts).toMatchObject([{ method: "cash", backAs: "cash", amount: 30000 }]);
    expect(await parts(s)).toEqual([{ method: "cash", back_as: "cash", amount: "30000", pos_session_id: second.sessionId }]);
    const t = await tills(s);
    expect(t[second.registerId]).toMatchObject({ cashCollected: 30000, cashRefunds: 30000 });
    expect(t[s.registerId]).toMatchObject({ cashSales: 40000, cashRefunds: 0 }); // untouched
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 40000))).toMatchObject({ difference: 0 });
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => closeSession(tx, ctx, second.sessionId, 0))).toMatchObject({ difference: 0 });

    // Cash taken outside any till (in the company's cash, not a drawer): no drawer owes it.
    const u = await sold("محل كاش برّه الدرج", 0);
    await collect(u, 30000, "cash");
    await cashSale(u, 4);
    const before = await books(u.org);
    const n = await counts(u);
    expect(await code(adjust(u, { kind: "not_delivered", backAs: "original" }))).toBe("adjust_back_no_till");
    expect(await code(adjust(u, { kind: "not_delivered", backAs: "cash" }))).toBe("adjust_back_no_till");
    expect(await books(u.org)).toEqual(before);
    expect(await counts(u)).toEqual(n);
    expect(await onHand(u)).toBe(6);
    expect((await tills(u))[u.registerId]).toMatchObject({ cashRefunds: 0 });

    // The till the cash was put in has been closed and counted, and its next shift holds less: other tills' cash is not used.
    const v = await sold("محل درج اتقفل", 30000);
    await as(v.org.owner, v.org.orgId, (tx, ctx) => closeSession(tx, ctx, v.sessionId, 30000));
    expect(await code(adjust(v, { kind: "not_delivered", backAs: "original" }))).toBe("drawer_closed");
    const next = await as(v.org.owner, v.org.orgId, (tx, ctx) => openSession(tx, ctx, v.registerId, 0));
    await cashSale(v, 1, next); // 100 in the new shift
    expect(await code(adjust(v, { kind: "not_delivered", backAs: "original" }))).toBe("drawer_short");
    expect(await onHand(v)).toBe(9);
  });

  it("is whole or nothing, once, and inside its company: a part that cannot go back stops the rest; two at the same moment give back once", async () => {
    const s = await sold("محل نص كارت", 20000); // 200 cash at the till
    await collect(s, 10000, "card"); // then 100 by card: owes 700
    const before = await books(s.org);
    const n = await counts(s);
    // 300 would go back: the card's 100 cannot, so the cash 200 does not go back either, and nothing is cancelled.
    expect(await code(adjust(s, { kind: "not_delivered", backAs: "original" }))).toBe("adjust_back_provider");
    expect(await books(s.org)).toEqual(before);
    expect(await counts(s)).toEqual(n);
    expect(await parts(s)).toEqual([]);
    expect(await onHand(s)).toBe(10);
    const stranger = await newOrg("شركة غريبة عن الجولة التالتة");
    expect(await code(adjust(s, { kind: "not_delivered", backAs: "original" }, stranger.owner, stranger.orgId))).toBe("not_found");
    expect(await code(as(stranger.owner, stranger.orgId, (tx, ctx) => refundSources(tx, ctx, s.invoiceId)))).toBe("not_found");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId);
    expect(await code(adjust(s, { kind: "not_delivered", backAs: "original" }, cashier))).toBe("forbidden");

    const t = await sold("محل إلغاءين وفلوس", 30000);
    const both = await Promise.all([code(adjust(t, { kind: "not_delivered", backAs: "original" })), code(adjust(t, { kind: "not_delivered", backAs: "original" }))]);
    expect([...both].sort()).toEqual(["adjust_cancelled", "ok"]);
    expect(await parts(t)).toEqual([{ method: "cash", back_as: "cash", amount: "30000", pos_session_id: t.sessionId }]);
    expect(await books(t.org)).toMatchObject({ cash: 0, receivable: 0, revenue: 0 });

    // Two value corrections at once, each of which alone would give the 300 back: together they give back 300, not 600.
    const u = await sold("محل تصحيحين وفلوس", 30000);
    const two = await Promise.all([code(adjust(u, { kind: "value", amount: 50000, backAs: "original" })), code(adjust(u, { kind: "value", amount: 50000, backAs: "original" }))]);
    expect(two).toEqual(["ok", "ok"]); // whichever runs first settles 500 of the 700 owed; the other settles 200 and gives the 300 back
    expect(await code(adjust(u, { kind: "value", amount: 1, backAs: "original" }))).toBe("adjust_too_much");
    expect(await parts(u)).toEqual([{ method: "cash", back_as: "cash", amount: "30000", pos_session_id: u.sessionId }]);
    expect(await books(u.org)).toMatchObject({ cash: 0, receivable: 0, revenue: 0 });
    expect(await as(u.org.owner, u.org.orgId, (tx, ctx) => closeSession(tx, ctx, u.sessionId, 0))).toMatchObject({ expected: 0, difference: 0 });
  });
});

describe("P2-R3-02: the sales list says what was received, what was settled without money, and what is left", () => {
  const money = (n: number) => String(n / 100);
  it("1000, 300 collected, a return of 200: received 300, credit notes 200, 500 left; never «paid 500»", async () => {
    const s = await sold("محل سجل المبيعات", 0);
    await collect(s, 30000, "cash");
    await recordReturnPolicyApproval(s.org.orgId);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
    const line = (await as(s.org.owner, s.org.orgId, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", s.sale.id))).lines[0]!.sourceLineId;
    const r = await as(s.org.owner, s.org.orgId, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: s.sale.id, reason: "مرتجع قطعتين", lines: [{ sourceLineId: line, qty: 2, condition: "sellable" }] }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => submitReturn(tx, ctx, r.id));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => approveReturn(tx, ctx, r.id));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => postReturn(tx, ctx, r.id));
    const row = (await as(s.org.owner, s.org.orgId, (tx, ctx) => recentSales(tx, ctx, 50))).find((p) => p.id === s.sale.id)!;
    expect(row).toMatchObject({ total: 100000, paid: 50000, settlement: { received: 30000, fromCredit: 0, creditNotes: 20000, givenBack: 0 } });
    const w = settlementWords(row.total, row.settlement!, money);
    expect(w).toMatchObject({ state: "part", received: 30000, nonCash: 20000, due: 50000 });
    expect(w.text).toBe("اتقبض 300 · تسويات من غير فلوس 200 · باقي 500");
    expect(w.text).not.toMatch(/مدفوع/);
    // The same three figures on the receipt page, the invoice page and the list.
    expect((await debt(s)).settlement).toEqual(row.settlement);
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getInvoiceDocument(tx, ctx, s.invoiceId))).settlement).toEqual(row.settlement);
  });

  it("several corrections, then settled in full: «settled» is not «paid», and money given back is said", async () => {
    const s = await sold("محل سجل وتصحيحات", 30000);
    const list = async () => (await as(s.org.owner, s.org.orgId, (tx, ctx) => recentSales(tx, ctx, 50))).find((p) => p.id === s.sale.id)!;
    const words = async () => { const r = await list(); return settlementWords(r.total, r.settlement!, money); };
    expect((await words()).text).toBe("اتقبض 300 · باقي 700");
    await adjust(s, { kind: "value", amount: 20000 });
    await adjust(s, { kind: "value", amount: 10000 });
    expect(await words()).toMatchObject({ state: "part", received: 30000, nonCash: 30000, due: 40000, text: "اتقبض 300 · تسويات من غير فلوس 300 · باقي 400" });
    await collect(s, 40000, "cash", { posSessionId: s.sessionId });
    expect(await words()).toMatchObject({ state: "settled", received: 70000, nonCash: 30000, due: 0, text: "اتسوّت بالكامل: اتقبض 700 · تسويات من غير فلوس 300" });
    // 100 more is corrected after it was settled: that 100 goes back to the customer, and the list says so.
    await adjust(s, { kind: "value", amount: 10000, backAs: "original" });
    expect(await words()).toMatchObject({ state: "settled", received: 70000, givenBack: 10000, nonCash: 30000, due: 0, netRetained: 60000, text: "اتسوّت بالكامل: اتقبض 700 · اترد للعميل منهم 100 · صافي الفلوس 600 · تسويات من غير فلوس 300" });
    // Paid with money only: then, and only then, it is «paid».
    const t = await sold("محل سجل وسداد", 30000);
    await collect(t, 70000, "cash");
    const r = (await as(t.org.owner, t.org.orgId, (tx, ctx) => recentSales(tx, ctx, 50))).find((p) => p.id === t.sale.id)!;
    expect(settlementWords(r.total, r.settlement!, money)).toMatchObject({ state: "settled", text: "اتسدّدت: اتقبض 1000" });
    const none = await sold("محل سجل من غير سداد", 0);
    const z = (await as(none.org.owner, none.org.orgId, (tx, ctx) => recentSales(tx, ctx, 50))).find((p) => p.id === none.sale.id)!;
    expect(settlementWords(z.total, z.settlement!, money)).toMatchObject({ state: "unpaid", text: "ماتقبضش حاجة · باقي 1000" });
    // A cash sale has no debt and no settlement to describe.
    const c = await cashSale(none, 1);
    expect((await as(none.org.owner, none.org.orgId, (tx, ctx) => recentSales(tx, ctx, 50))).find((p) => p.id === c.id)).toMatchObject({ method: "cash", settlement: null });
  });
});

/** A company with two branches, a till with an open shift and 10 on hand in each; the owner sells in both. */
async function twoBranches(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "مكواة", salePrice: 50000, refCost: 30000 });
    setupTransaction(tx); // a fixture: two branches, their stock and tills at once
    const whA = (await listWarehouses(tx, ctx))[0]!.id;
    await addOpeningStock(tx, ctx, { itemId, qty: 10, unitCost: 30000, warehouseId: whA });
    const regA = (await listRegisters(tx, ctx))[0]?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "كاشير أ" })).registerId;
    const branchB = await createBranch(tx, ctx, { name: "فرع ب" });
    const whB = await createWarehouse(tx, ctx, { name: "مخزن ب", branchId: branchB });
    await addOpeningStock(tx, ctx, { itemId, qty: 10, unitCost: 30000, warehouseId: whB });
    const regB = await createRegister(tx, ctx, { name: "كاشير ب", warehouseId: whB });
    const regA2 = await createRegister(tx, ctx, { name: "كاشير أ التاني", warehouseId: whA });
    return { org, itemId, whA, whB, regA, regB, regA2, branchB, sessA: await openSession(tx, ctx, regA, 0), sessB: await openSession(tx, ctx, regB, 0), sessA2: await openSession(tx, ctx, regA2, 0) };
  });
}

describe("P2-R3-03: a saved draft is sold in its own branch, at its own till", () => {
  it("saved in branch A, it is refused on a shift of branch B by the same seller before anything is sold; it is still sold at its own till", async () => {
    const s = await twoBranches("شركة مسودة وفرعين");
    const o = s.org.owner;
    const basket = (sessionId: string) => ({ sessionId, method: "cash" as const, lines: [{ itemId: s.itemId, qty: 2 }] });
    const d = await as(o, s.org.orgId, (tx, ctx) => saveSaleDraft(tx, ctx, basket(s.sessA)));
    const state = () => q<{ sales: number; entries: number; moves: number; b: number }>(o, s.org.orgId,
      `SELECT (SELECT count(*)::int FROM pos_sales) AS sales, (SELECT count(*)::int FROM journal_entries) AS entries, (SELECT count(*)::int FROM stock_moves) AS moves,
              (SELECT COALESCE(sum(qty), 0)::int FROM stock_levels WHERE warehouse_id = $1) AS b`, [s.whB]).then((r) => r[0]!);
    const before = await state();
    // The defect: this used to make the sale in branch B, out of branch B's stock.
    expect(await code(as(o, s.org.orgId, (tx, ctx) => sellFromDraft(tx, ctx, basket(s.sessB), d.id)))).toBe("draft_other_branch");
    expect(await code(as(o, s.org.orgId, (tx, ctx) => sellFromDraft(tx, ctx, { ...basket(s.sessB), idempotencyKey: "r3-branch-0001" }, d.id)))).toBe("draft_other_branch");
    expect(await state()).toEqual(before);
    // Saving it again from branch B is refused too, and so is another till of its own branch.
    expect(await code(as(o, s.org.orgId, (tx, ctx) => saveSaleDraft(tx, ctx, basket(s.sessB), { draftId: d.id, revision: 1 })))).toBe("draft_other_branch");
    expect(await code(as(o, s.org.orgId, (tx, ctx) => sellFromDraft(tx, ctx, basket(s.sessA2), d.id)))).toBe("draft_other_till");
    expect(await code(as(o, s.org.orgId, (tx, ctx) => saveSaleDraft(tx, ctx, basket(s.sessA2), { draftId: d.id, revision: 1 })))).toBe("draft_other_till");
    expect(await code(as(o, s.org.orgId, (tx, ctx) => sellFromDraft(tx, ctx, basket("00000000-0000-4000-8000-000000000000"), d.id)))).toBe("not_found");
    expect(await state()).toEqual(before);
    expect((await as(o, s.org.orgId, (tx, ctx) => myDrafts(tx, ctx))).map((x) => [x.id, x.revision])).toEqual([[d.id, 1]]);
    // At its own till: sold once, even when confirmed twice at the same moment.
    const both = await Promise.all([code(as(o, s.org.orgId, (tx, ctx) => sellFromDraft(tx, ctx, basket(s.sessA), d.id))), code(as(o, s.org.orgId, (tx, ctx) => sellFromDraft(tx, ctx, basket(s.sessA), d.id)))]);
    expect([...both].sort()).toEqual(["draft_done", "ok"]);
    expect(await state()).toMatchObject({ sales: before.sales + 1, b: 10 });
    expect(await q(o, s.org.orgId, "SELECT g.id FROM pos_sales p JOIN pos_sessions x ON x.id = p.session_id JOIN pos_registers g ON g.id = x.register_id")).toEqual([{ id: s.regA }]);
  });

  it("a seller of branch A only cannot use a shift of branch B either, and a draft of branch B follows the same rule", async () => {
    const s = await twoBranches("شركة مسودة وبائع فرع");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const basket = (sessionId: string) => ({ sessionId, method: "cash" as const, lines: [{ itemId: s.itemId, qty: 1 }] });
    const d = await as(cashier, s.org.orgId, (tx, ctx) => saveSaleDraft(tx, ctx, basket(s.sessA)));
    expect(await code(as(cashier, s.org.orgId, (tx, ctx) => sellFromDraft(tx, ctx, basket(s.sessB), d.id)))).toBe("draft_other_branch");
    const e = await as(s.org.owner, s.org.orgId, (tx, ctx) => saveSaleDraft(tx, ctx, basket(s.sessB)));
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => sellFromDraft(tx, ctx, basket(s.sessA), e.id)))).toBe("draft_other_branch");
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => sellFromDraft(tx, ctx, basket(s.sessB), e.id))).total).toBe(50000);
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM pos_sales")).toEqual([{ n: 1 }]);
  });
});

describe("P2-R3-04: the cap on a seller's open drafts holds when saves arrive together", () => {
  it("with 19 open, saves at the same moment make one more, not several; the cap is per seller, expired drafts do not count, and a re-save is not a new draft", async () => {
    const s = await twoBranches("شركة حد المسودات");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const other = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const basket = { sessionId: s.sessA, method: "cash" as const, lines: [{ itemId: s.itemId, qty: 1 }] };
    const save = (by: User, at: { draftId?: string; revision?: number } = {}) => as(by, s.org.orgId, (tx, ctx) => saveSaleDraft(tx, ctx, basket, at));
    const open = (by: User) => q<{ n: number }>(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM operation_drafts WHERE purpose = 'hold' AND status = 'open' AND expires_at > now() AND created_by = $1", [by.id]).then((r) => r[0]!.n);
    let first = "";
    for (let i = 0; i < MAX_DRAFTS - 1; i++) { const d = await save(cashier); if (i === 0) first = d.id; }
    expect(await open(cashier)).toBe(19);
    // Synchronized, so the race is certain and not a matter of timing: the twentieth save is held
    // open (inserted, not committed) while two more arrive. The defect: each of those counted 19,
    // because the twentieth was not committed yet, and both were saved (21, 22).
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    let inserted!: () => void; const twentieth = new Promise<void>((r) => { inserted = r; });
    const held = code(as(cashier, s.org.orgId, async (tx, ctx) => { await saveSaleDraft(tx, ctx, basket); inserted(); await gate; }));
    await twentieth;
    const late = [code(save(cashier)), code(save(cashier))];
    // Another seller of the same company is not behind this seller's lock and has a count of their own.
    expect(await code(save(other))).toBe("ok");
    // The two late saves wait for the held one instead of counting past it.
    expect(await Promise.race([Promise.all(late).then(() => "finished"), new Promise((r) => setTimeout(() => r("waiting"), 800))])).toBe("waiting");
    release();
    expect(await held).toBe("ok");
    expect(await Promise.all(late)).toEqual(["draft_too_many", "draft_too_many"]);
    // A save that fails after taking its place leaves no draft and no lock behind: the next one is not blocked or miscounted.
    expect(await code(as(other, s.org.orgId, async (tx, ctx) => { await saveSaleDraft(tx, ctx, basket); throw Object.assign(new Error("fails after the insert"), { code: "boom" }); }))).toBe("boom");
    expect(await open(cashier)).toBe(MAX_DRAFTS);
    expect(await open(other)).toBe(1);
    expect(await code(save(cashier))).toBe("draft_too_many");
    // Saving one of the twenty again is the same draft, not a twenty-first.
    expect(await save(cashier, { draftId: first, revision: 1 })).toMatchObject({ id: first, revision: 2 });
    expect(await open(cashier)).toBe(MAX_DRAFTS);
    // One runs out of time: it no longer counts, and exactly one more fits, again with two at once.
    await q(s.org.owner, s.org.orgId, "UPDATE operation_drafts SET expires_at = now() - interval '1 minute' WHERE id = $1", [first]);
    const again = await Promise.all([code(save(cashier)), code(save(cashier))]);
    expect([...again].sort()).toEqual(["draft_too_many", "ok"]);
    expect(await open(cashier)).toBe(MAX_DRAFTS);
    // Another company is not behind this seller's lock or count.
    const far = await twoBranches("شركة تانية وحد المسودات");
    expect(await code(as(far.org.owner, far.org.orgId, (tx, ctx) => saveSaleDraft(tx, ctx, { ...basket, sessionId: far.sessA, lines: [{ itemId: far.itemId, qty: 1 }] })))).toBe("ok");
  });
});
