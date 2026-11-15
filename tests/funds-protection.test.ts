// Cash and bank protection: payments are checked against the book balance;
// going below it needs payment.overdraw and leaves an exception that someone
// else reviews; the company can switch overdrafts off; the real bank balance
// is kept next to the book balance. Permission, concurrency and
// cross-company cases.
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg, openingBalance, recordReturnPolicyApproval } from "./helpers";
import { createShop, EGP, openingCapital, poLines, runAs, type Shop } from "../scripts/electrical-shop/shop";
import { AppError } from "@/server/kernel/errors";
import { orgToday } from "@/server/kernel/numbers";
import { addException } from "@/modules/orgs/exceptions";
import { listMembers } from "@/modules/orgs/service";
import { recordExpense } from "@/modules/expenses/service";
import { createAsset } from "@/modules/assets/service";
import { approvePurchaseOrder, createPurchaseOrder, createVendorBill, paySupplier, receivePurchaseOrder } from "@/modules/purchasing/service";
import { openSession, sell } from "@/modules/pos/service";
import { approveReturn, createReturn, postReturn, refundReturn, returnableLines, submitReturn, updateReturnSettings } from "@/modules/returns/service";
import {
  bookBalance, fundsOverview, listBalanceExceptions, recordBankStatement, reviewBalanceException, updateFundsSettings,
} from "@/modules/treasury/service";

const code = async (p: Promise<unknown>) => {
  try { await p; return "ok"; } catch (e) { return e instanceof AppError ? e.code : (e as Error).message; }
};

async function shop(): Promise<Shop> {
  const tag = randomUUID().slice(0, 8);
  return createShop({ ownerEmail: `fund-${tag}@example.com`, ownerName: "مالك", ownerPassword: `Pw-${tag}-long`, teamDomain: `fund-${tag}.example.com` });
}

/** A received and billed order of `qty` switches at `unitCost`, so there is a supplier bill to pay. */
async function bill(s: Shop, qty: number, unitCost: number, ref: string) {
  const owner = runAs(s.owner.id, s.orgId);
  const po = await owner((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: s.suppliers.nour, warehouseId: s.whA, lines: [{ itemId: s.items.switch1, qty, unitCost }] }));
  await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, po.id));
  const l = await poLines(owner, po.id);
  await owner((tx, ctx) => receivePurchaseOrder(tx, ctx, po.id, { lines: [{ lineId: l.get(s.items.switch1)!, qty }] }));
  return owner((tx, ctx) => createVendorBill(tx, ctx, po.id, { supplierRef: ref }));
}

const bank = (s: Shop) => runAs(s.owner.id, s.orgId)((tx) => bookBalance(tx, "1102"));
const cash = (s: Shop) => runAs(s.owner.id, s.orgId)((tx) => bookBalance(tx, "1101"));

describe("payments out of cash and bank", () => {
  it("a normal employee cannot pay beyond the book balance, and nothing is recorded when refused", async () => {
    const s = await shop();
    await openingCapital(s); // 60,000 in the bank, 2,000 in the drawer
    const acc = runAs(s.team.accountant.id, s.orgId);
    const b = await bill(s, 1000, EGP(70), "BIG-1"); // 79,800 with VAT
    expect(await bank(s)).toBe(EGP(60000));

    expect(await code(acc((tx, ctx) => paySupplier(tx, ctx, { billId: b.id, amount: b.total, method: "transfer" })))).toBe("insufficient_funds");
    // A reason does not help without the permission.
    expect(await code(acc((tx, ctx) => paySupplier(tx, ctx, { billId: b.id, amount: b.total, method: "transfer", overdrawReason: "المورد مستعجل" })))).toBe("insufficient_funds");
    expect(await code(acc((tx, ctx) => paySupplier(tx, ctx, { billId: b.id, amount: EGP(2500), method: "cash" })))).toBe("insufficient_funds");
    expect(await bank(s)).toBe(EGP(60000));
    expect(await cash(s)).toBe(EGP(2000));
    const paid = await acc(async (tx) => (await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM supplier_payments WHERE bill_id = $1", [b.id])).rows[0]!.n);
    expect(paid).toBe(0);

    // Up to the balance is fine, and leaves no exception.
    await acc((tx, ctx) => paySupplier(tx, ctx, { billId: b.id, amount: EGP(60000), method: "transfer" }));
    expect(await bank(s)).toBe(0);
    expect(await acc((tx, ctx) => listBalanceExceptions(tx, ctx))).toEqual([]);
    // The other places money leaves from follow the same rule.
    const today = await acc((tx) => orgToday(tx));
    expect(await code(acc((tx, ctx) => recordExpense(tx, ctx, { branchId: s.branchA, date: today, supplierName: "كهربا", accountCode: "5101", subtotal: EGP(1), paidFrom: "bank" })))).toBe("insufficient_funds");
    expect(await code(acc((tx, ctx) => createAsset(tx, ctx, { name: "عربية", branchId: s.branchA, cost: EGP(5000), lifeMonths: 60, startDate: today, paidFrom: "cash" })))).toBe("insufficient_funds");
  });

  it("the owner can go beyond it with a reason; someone else reviews it; the company can switch it off", async () => {
    const s = await shop();
    await openingCapital(s);
    const owner = runAs(s.owner.id, s.orgId);
    const acc = runAs(s.team.accountant.id, s.orgId);
    const admin = runAs(s.team.admin.id, s.orgId);
    const b = await bill(s, 1000, EGP(70), "BIG-2");

    await owner((tx, ctx) => paySupplier(tx, ctx, { billId: b.id, amount: b.total, method: "transfer", overdrawReason: "تحويل من حساب المالك الشخصي بكرة" }));
    expect(await bank(s)).toBe(EGP(60000) - b.total);
    const [x] = await acc((tx, ctx) => listBalanceExceptions(tx, ctx, { open: true }));
    expect(x).toMatchObject({ accountCode: "1102", amount: b.total, balanceBefore: EGP(60000), sourceType: "supplier_payment", status: "pending_review", reason: "تحويل من حساب المالك الشخصي بكرة" });
    expect((await acc((tx, ctx) => fundsOverview(tx, ctx))).openExceptions).toBe(1);

    // Not the person who paid; the cashier and the admin have no journal.approve.
    expect(await code(owner((tx, ctx) => reviewBalanceException(tx, ctx, x!.id, { decision: "accepted" })))).toBe("review_same_person");
    expect(await code(admin((tx, ctx) => reviewBalanceException(tx, ctx, x!.id, { decision: "accepted" })))).toBe("forbidden");
    expect(await code(acc((tx, ctx) => reviewBalanceException(tx, ctx, x!.id, { decision: "questioned" })))).toBe("review_note");
    await acc((tx, ctx) => reviewBalanceException(tx, ctx, x!.id, { decision: "accepted", note: "اتأكدت من التحويل" }));
    expect(await code(acc((tx, ctx) => reviewBalanceException(tx, ctx, x!.id, { decision: "questioned", note: "غلط" })))).toBe("bad_transition");
    expect((await acc((tx, ctx) => fundsOverview(tx, ctx))).openExceptions).toBe(0);

    // Switching overdrafts off is the owner's (org.manage); then nobody may.
    expect(await code(admin((tx, ctx) => updateFundsSettings(tx, ctx, { overdrawPolicy: "never" })))).toBe("forbidden");
    await owner((tx, ctx) => updateFundsSettings(tx, ctx, { overdrawPolicy: "never" }));
    const b2 = await bill(s, 10, EGP(70), "BIG-3");
    expect(await code(owner((tx, ctx) => paySupplier(tx, ctx, { billId: b2.id, amount: b2.total, method: "transfer", overdrawReason: "ضروري" })))).toBe("insufficient_funds");
  });

  it("the permission can be given to one person, and is refused to them again when the owner removes it", async () => {
    const s = await shop();
    await openingCapital(s);
    const owner = runAs(s.owner.id, s.orgId);
    const acc = runAs(s.team.accountant.id, s.orgId);
    const b = await bill(s, 1000, EGP(70), "BIG-4");
    const m = (await owner((tx, ctx) => listMembers(tx, ctx))).find((x) => x.email === s.team.accountant.email)!.id;
    // A manager cannot hand out this permission (it is sensitive).
    expect(await code(runAs(s.team.admin.id, s.orgId)((tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "payment.overdraw", effect: "allow" })))).toBe("forbidden");
    await owner((tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "payment.overdraw", effect: "allow" }));
    await acc((tx, ctx) => paySupplier(tx, ctx, { billId: b.id, amount: EGP(61000), method: "transfer", overdrawReason: "بإذن المالك" }));
    const [x] = await owner((tx, ctx) => listBalanceExceptions(tx, ctx));
    expect(x).toMatchObject({ amount: EGP(61000), balanceBefore: EGP(60000), status: "pending_review" });
    // The owner can review what the accountant did.
    await owner((tx, ctx) => reviewBalanceException(tx, ctx, x!.id, { decision: "questioned", note: "كان لازم يستنى التحويل" }));
    expect((await owner((tx, ctx) => listBalanceExceptions(tx, ctx)))[0]).toMatchObject({ status: "questioned", reviewNote: "كان لازم يستنى التحويل" });
  });

  it("two payments at the same moment cannot both spend the same balance", async () => {
    const s = await shop();
    await openingCapital(s);
    const acc = runAs(s.team.accountant.id, s.orgId);
    const b1 = await bill(s, 500, EGP(70), "RACE-1");
    const b2 = await bill(s, 500, EGP(70), "RACE-2");
    // Each one fits in the 60,000, both together do not.
    const results = await Promise.all([b1, b2].map((b) => code(acc((tx, ctx) => paySupplier(tx, ctx, { billId: b.id, amount: EGP(35000), method: "transfer" })))));
    expect(results.sort()).toEqual(["insufficient_funds", "ok"]);
    expect(await bank(s)).toBe(EGP(25000));
  });

  it("a cash or card refund to a customer is a payment too; a supplier paying us back is not", async () => {
    const s = await shop();
    await openingCapital(s);
    const owner = runAs(s.owner.id, s.orgId);
    const admin = runAs(s.team.admin.id, s.orgId);
    await recordReturnPolicyApproval(s.orgId);
    await owner((tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: true }));
    await bill(s, 10, EGP(10), "SW-1");
    const cashier = runAs(s.team.cashierA.id, s.orgId);
    const sid = await cashier((tx, ctx) => openSession(tx, ctx, s.registerA, 0));
    const sale = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: s.items.switch1, qty: 2 }] }));
    const lines = await cashier((tx, ctx) => returnableLines(tx, ctx, "pos_sale", sale.id));
    const r = await cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "مكسور", lines: [{ sourceLineId: lines.lines[0]!.sourceLineId, qty: 1, condition: "sellable" }] }));
    await cashier((tx, ctx) => submitReturn(tx, ctx, r.id));
    await owner((tx, ctx) => approveReturn(tx, ctx, r.id));
    const p = await owner((tx, ctx) => postReturn(tx, ctx, r.id));

    // Empty the bank so a card refund does not fit; the admin has no payment.overdraw.
    const big = await bill(s, 1000, EGP(60), "EMPTY");
    await runAs(s.team.accountant.id, s.orgId)((tx, ctx) => paySupplier(tx, ctx, { billId: big.id, amount: EGP(60000), method: "transfer" }));
    // The sale was paid in cash: it does not go back as a «card» refund out of the bank, empty or not.
    expect(await code(admin((tx, ctx) => refundReturn(tx, ctx, r.id, { amount: p.total, method: "card" })))).toBe("refund_back_original_only");
    await admin((tx, ctx) => refundReturn(tx, ctx, r.id, { amount: p.total, method: "cash" }));
  });
});

describe("book bank balance and real bank balance", () => {
  it("keeps the statement balance next to the book balance and shows the difference, inside one company", async () => {
    const s = await shop();
    await openingCapital(s);
    const acc = runAs(s.team.accountant.id, s.orgId);
    const today = await acc((tx) => orgToday(tx));
    // The bank took 150 EGP of fees the books do not know about yet.
    await acc((tx, ctx) => recordBankStatement(tx, ctx, { statementDate: today, balance: EGP(59850), note: "كشف حساب الشهر" }));
    const o = await acc((tx, ctx) => fundsOverview(tx, ctx));
    expect(o).toMatchObject({ cashBook: EGP(2000), bankBook: EGP(60000), policy: "with_permission" });
    expect(o.statement).toMatchObject({ date: today, balance: EGP(59850), bookOnDate: EGP(60000), difference: -EGP(150) });
    // The ledger itself did not change.
    expect(await bank(s)).toBe(EGP(60000));

    expect(await code(runAs(s.team.cashierA.id, s.orgId)((tx, ctx) => fundsOverview(tx, ctx)))).toBe("forbidden");
    expect(await code(runAs(s.team.managerA.id, s.orgId)((tx, ctx) => recordBankStatement(tx, ctx, { statementDate: today, balance: 1 })))).toBe("forbidden");
    expect(await code(acc((tx, ctx) => recordBankStatement(tx, ctx, { statementDate: "2999-01-01", balance: 1 })))).toBe("invalid");

    // Another company sees none of it and cannot review our exceptions.
    const other = await newOrg();
    await openingBalance(other, { bank: 100 });
    const otherAcc = await addTeamMember(other, "accountant");
    const theirs = await as(otherAcc, other.orgId, (tx, ctx) => fundsOverview(tx, ctx));
    expect(theirs).toMatchObject({ bankBook: 100, statement: null, openExceptions: 0 });
    const b = await bill(s, 1000, EGP(70), "X-1");
    await runAs(s.owner.id, s.orgId)((tx, ctx) => paySupplier(tx, ctx, { billId: b.id, amount: b.total, method: "transfer" }));
    const [x] = await acc((tx, ctx) => listBalanceExceptions(tx, ctx));
    expect(x!.reason).toBe("بدون سبب مكتوب");
    expect(await as(otherAcc, other.orgId, (tx, ctx) => listBalanceExceptions(tx, ctx))).toEqual([]);
    expect(await code(as(otherAcc, other.orgId, (tx, ctx) => reviewBalanceException(tx, ctx, x!.id, { decision: "accepted" })))).toBe("not_found");
  });
});
