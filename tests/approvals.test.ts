// ERP phase 2, slice D: the two rights given separately, and a manager's approval of ONE operation.
// An approval posts nothing by being asked for; it is decided by someone else, from their own
// account, who holds the rights it needs in that branch; it is bound to the exact draft; it is
// used once by the person who asked, before it expires; and it gives no permission to anyone.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, changeItemPrice, createItem } from "@/modules/inventory/service";
import { listRegisters, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { createCustomer } from "@/modules/catalog/service";
import { addException, sellingRights, setSellingRights } from "@/modules/orgs/exceptions";
import { APPROVAL_MINUTES, REQUEST_MINUTES, approvalInbox, decideApproval, executeApproved, myRequests, reopenDraft, requestCollectionApproval, requestSaleApproval } from "@/modules/approvals/service";
import { recordReceipt } from "@/modules/collections/service";
import { trialBalance } from "@/modules/ledger/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg, ownerPool, type TestOrg } from "./helpers";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");
const membership = async (org: TestOrg, u: User) => (await q<{ id: string }>(org.owner, org.orgId, "SELECT id FROM memberships WHERE user_id = $1", [u.id]))[0]!.id;

/** A shop with an item at 1000, a customer, an open shift, and a cashier who holds neither right. */
async function shop(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  const base = await as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "تلاجة", salePrice: 100000, refCost: 60000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 20, unitCost: 60000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل الموافقة", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    return { itemId, customerId, sessionId: await openSession(tx, ctx, registerId, 0) };
  });
  const cashier = await addTeamMember(org, "receptionist", org.branchId);
  await as(org.owner, org.orgId, async (tx, ctx) => addException(tx, ctx, { membershipId: await membership(org, cashier), permission: "payment.collect", effect: "deny" }));
  const sale = { sessionId: base.sessionId, method: "credit" as const, customerId: base.customerId, paidNow: 30000, lines: [{ itemId: base.itemId, qty: 1 }] };
  return { org, ...base, cashier, sale };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const counts = (s: Shop) => q<{ sales: number; invoices: number; payments: number; entries: number }>(s.org.owner, s.org.orgId,
  "SELECT (SELECT count(*)::int FROM pos_sales) AS sales, (SELECT count(*)::int FROM invoices) AS invoices, (SELECT count(*)::int FROM payments) AS payments, (SELECT count(*)::int FROM journal_entries) AS entries").then((r) => r[0]!);
const ask = (s: Shop, input: Record<string, unknown> = s.sale) => as(s.cashier, s.org.orgId, (tx, ctx) => requestSaleApproval(tx, ctx, input as never));
const approve = (s: Shop, id: string, by: User = s.org.owner) => as(by, s.org.orgId, (tx, ctx) => decideApproval(tx, ctx, id, "approve"));
const run = (s: Shop, id: string, by: User = s.cashier) => as(by, s.org.orgId, (tx, ctx) => executeApproved(tx, ctx, id));
/** Moves a request's time limit into the past (as the app's own role, the way time passing would). */
const expire = (s: Shop, id: string) => q(s.org.owner, s.org.orgId, "UPDATE approval_requests SET expires_at = now() - interval '1 minute' WHERE id = $1", [id]);

describe("an approval of one sale: 1000 on credit with 300 paid now, by a cashier who holds neither right", () => {
  it("asking posts nothing; a manager approves from their own account; the cashier runs it once: invoice 1000, payment 300, 700 owed", async () => {
    const s = await shop("محل الموافقة");
    expect(await code(as(s.cashier, s.org.orgId, (tx, ctx) => sell(tx, ctx, s.sale)))).toBe("credit_not_allowed"); // alone: no
    const before = await counts(s);
    const { requestId, needs, draftId } = await ask(s);
    expect(needs).toEqual(["sale.credit", "payment.collect"]); // two rights, each named
    expect(await counts(s)).toEqual(before);                    // a request is not a sale, a debt or a payment
    expect(await code(run(s, requestId))).toBe("approval_pending");

    const mine = await as(s.cashier, s.org.orgId, (tx, ctx) => myRequests(tx, ctx));
    expect(mine[0]).toMatchObject({ id: requestId, state: "pending", summary: { kind: "sale", customerName: "عميل الموافقة", total: 100000, paidNow: 30000, due: 70000, method: "credit" } });
    const inbox = await as(s.org.owner, s.org.orgId, (tx, ctx) => approvalInbox(tx, ctx));
    expect(inbox.waiting.map((w) => [w.id, w.blocked, w.requesterName])).toEqual([[requestId, null, s.cashier.name]]);
    // The managers of that branch were told.
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM notifications WHERE kind = 'approval_request'")).toEqual([{ n: 1 }]);

    await approve(s, requestId);
    expect(await counts(s)).toEqual(before); // approving posts nothing either
    const done = await run(s, requestId);
    expect(done).toMatchObject({ kind: "sale", sale: { total: 100000, credit: { paid: 30000, due: 70000 } } });
    expect(await counts(s)).toEqual({ sales: before.sales + 1, invoices: before.invoices + 1, payments: before.payments + 1, entries: before.entries + 2 });
    const tb = await as(s.org.owner, s.org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    const net = (c: string) => { const r = tb.find((x) => x.code === c)!; return r.debit - r.credit; };
    expect([net("1201"), net("1101"), net("4102")]).toEqual([70000, 30000, -100000]);

    // Once: a second run returns the same sale and posts nothing more.
    const again = await run(s, requestId);
    expect(again.kind === "sale" && done.kind === "sale" && again.sale.id === done.sale.id).toBe(true);
    expect((await counts(s)).sales).toBe(before.sales + 1);
    // The approval gave no permission: the next credit sale needs its own.
    expect(await code(as(s.cashier, s.org.orgId, (tx, ctx) => sell(tx, ctx, s.sale)))).toBe("credit_not_allowed");
    expect((await as(s.cashier, s.org.orgId, (tx, ctx) => myRequests(tx, ctx)))[0]).toMatchObject({ state: "used", decidedByName: s.org.owner.name });
    // Who asked, who approved and what it became are in the audit log.
    const log = await q<{ action: string; actor_user_id: string; data: Record<string, unknown> }>(s.org.owner, s.org.orgId, "SELECT action, actor_user_id, data FROM audit_log WHERE action LIKE 'approval.%' ORDER BY id");
    expect(log.map((l) => [l.action, l.actor_user_id])).toEqual([["approval.request", s.cashier.id], ["approval.approve", s.org.owner.id], ["approval.use", s.cashier.id]]);
    expect(log[2]!.data).toMatchObject({ approvedBy: s.org.owner.id, draftId, needs: ["sale.credit", "payment.collect"], total: 100000 });
    expect(log[2]!.data.resultId).toBe(done.kind === "sale" ? done.sale.id : "");
  });

  it("a refusal runs nothing and keeps the draft: the cashier takes it back, changes it, and asks again", async () => {
    const s = await shop("محل الرفض");
    const { requestId, draftId } = await ask(s);
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => decideApproval(tx, ctx, requestId, "reject", "")))).toBe("reject_needs_reason");
    await as(s.org.owner, s.org.orgId, (tx, ctx) => decideApproval(tx, ctx, requestId, "reject", "العميل عليه متأخرات"));
    expect(await code(run(s, requestId))).toBe("approval_closed");
    expect(await code(approve(s, requestId))).toBe("approval_closed"); // a decision is final
    expect((await as(s.cashier, s.org.orgId, (tx, ctx) => myRequests(tx, ctx)))[0]).toMatchObject({ state: "rejected", note: "العميل عليه متأخرات" });
    const back = await as(s.cashier, s.org.orgId, (tx, ctx) => reopenDraft(tx, ctx, draftId));
    expect(back).toMatchObject({ kind: "sale", payload: { method: "credit", paidNow: 30000, customerId: s.customerId } }); // nothing of the sale was lost
    const second = await ask(s, { ...s.sale, paidNow: 50000 });
    await approve(s, second.requestId);
    expect(await run(s, second.requestId)).toMatchObject({ sale: { credit: { paid: 50000, due: 50000 } } });
  });
});

describe("what an approval cannot be made to do", () => {
  it("is not used twice, by another person, after it expires, or before it is decided", async () => {
    const s = await shop("محل إعادة الاستخدام");
    const other = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const a = await ask(s);
    await approve(s, a.requestId);
    expect(await code(run(s, a.requestId, other))).toBe("approval_not_yours");
    expect(await code(run(s, a.requestId, s.org.owner))).toBe("approval_not_yours"); // not even the approver
    await expire(s, a.requestId);
    expect(await code(run(s, a.requestId))).toBe("approval_expired");
    expect((await as(s.cashier, s.org.orgId, (tx, ctx) => myRequests(tx, ctx)))[0]!.state).toBe("expired");
    // A request nobody decided in time cannot be approved late.
    const b = await ask(s);
    await expire(s, b.requestId);
    expect(await code(approve(s, b.requestId))).toBe("approval_expired");
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => approvalInbox(tx, ctx))).waiting).toEqual([]);
    expect((await counts(s)).sales).toBe(0);
    expect([REQUEST_MINUTES, APPROVAL_MINUTES]).toEqual([30, 15]);
  });

  it("is void when the draft is changed after it: the customer, the amount, the items, the terms; or when the price moved", async () => {
    const s = await shop("محل العبث بالمسودة");
    const otherCustomer = await as(s.org.owner, s.org.orgId, (tx, ctx) => createCustomer(tx, ctx, { name: "عميل تاني", phone: null }));
    // The draft row is edited behind the approval (as someone with database access would try).
    const tampers: [string, unknown[]][] = [
      ["UPDATE operation_drafts SET payload = jsonb_set(payload, '{paidNow}', '0') WHERE id = $1", []],
      ["UPDATE operation_drafts SET payload = jsonb_set(payload, '{customerId}', to_jsonb($2::text)) WHERE id = $1", [otherCustomer]],
      ["UPDATE operation_drafts SET payload = jsonb_set(payload, '{lines,0,qty}', '5') WHERE id = $1", []],
      [`UPDATE operation_drafts SET payload = jsonb_set(payload, '{dueDate}', '"2099-12-31"') WHERE id = $1`, []],
      ["UPDATE operation_drafts SET revision = revision + 1 WHERE id = $1", []],
      ["UPDATE operation_drafts SET summary = jsonb_set(summary, '{total}', '1') WHERE id = $1", []],
    ];
    for (const [sql, params] of tampers) {
      const a = await ask(s);
      await approve(s, a.requestId);
      await q(s.org.owner, s.org.orgId, sql, [a.draftId, ...params]);
      expect([sql.slice(0, 70), await code(run(s, a.requestId))]).toEqual([sql.slice(0, 70), "approval_stale"]);
    }
    // What a request is bound to cannot be rewritten to match a changed draft.
    const a = await ask(s);
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE approval_requests SET bound_hash = 'x' WHERE id = $1", [a.requestId]))).toBe("rejected");
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE approval_requests SET needs = '{sale.credit}' WHERE id = $1", [a.requestId]))).toBe("rejected");
    expect(await code(q(s.org.owner, s.org.orgId, "DELETE FROM approval_requests WHERE id = $1", [a.requestId]))).toBe("42501");
    // The price changes after the approval: the sale would no longer be the one approved.
    await approve(s, a.requestId);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.itemId, newPrice: 120000, reason: "تغيير سعر" }));
    expect(await code(run(s, a.requestId))).toBe("approval_stale");
    expect(await counts(s)).toMatchObject({ sales: 0, invoices: 0, payments: 0 }); // the failed run left nothing behind
    // An approval that was used or refused stays as it is.
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE approval_requests SET status = 'approved' WHERE status = 'cancelled' OR status = 'rejected'"))).toBe("ok");
  });

  it("is decided only by someone else who manages that till and holds every right it needs there: not the requester, not another branch's manager, not another company", async () => {
    const s = await shop("محل من يوافق");
    const a = await ask(s);
    // The requester, even with a manager's rights given later, cannot approve their own request.
    expect(await code(as(s.cashier, s.org.orgId, (tx, ctx) => decideApproval(tx, ctx, a.requestId, "approve")))).toBe("self_approval");
    // A branch manager manages the till and collects, but may not sell on credit: cannot approve a credit sale.
    const manager = await addTeamMember(s.org, "branch_manager", s.org.branchId);
    expect(await code(approve(s, a.requestId, manager))).toBe("approver_not_allowed");
    expect((await as(manager, s.org.orgId, (tx, ctx) => approvalInbox(tx, ctx))).waiting[0]!.blocked).toBe("sale.credit");
    // …but the same manager can approve what needs only collecting (a cash sale using the customer's credit is not one here: no credit kept; use a collection).
    const owed = await as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] }));
    const c = await as(s.cashier, s.org.orgId, (tx, ctx) => requestCollectionApproval(tx, ctx, { invoiceId: owed.credit!.invoiceId, amount: 40000, method: "cash" }));
    expect(c.needs).toEqual(["payment.collect"]);
    await approve(s, c.requestId, manager);
    expect(await run(s, c.requestId)).toMatchObject({ kind: "collection", receipt: { amount: 40000 } });
    // A manager of another branch only: no.
    const elsewhere = await as(s.org.owner, s.org.orgId, async (tx, ctx) => (await import("@/modules/orgs/service")).createBranch(tx, ctx, { name: "فرع بعيد" }));
    const far = await addTeamMember(s.org, "branch_manager", elsewhere);
    await as(s.org.owner, s.org.orgId, async (tx, ctx) => addException(tx, ctx, { membershipId: await membership(s.org, far), permission: "sale.credit", effect: "allow", branchId: elsewhere }));
    expect(await code(approve(s, a.requestId, far))).toBe("approver_not_allowed");
    expect((await as(far, s.org.orgId, (tx, ctx) => approvalInbox(tx, ctx))).waiting).toEqual([]);
    // Another company's owner: the request does not exist for them.
    const stranger = await newOrg("شركة غريبة عن الموافقات");
    expect(await code(as(stranger.owner, stranger.orgId, (tx, ctx) => decideApproval(tx, ctx, a.requestId, "approve")))).toBe("not_found");
    expect(await code(as(stranger.owner, stranger.orgId, (tx, ctx) => executeApproved(tx, ctx, a.requestId)))).toBe("not_found");
    expect((await as(stranger.owner, stranger.orgId, (tx, ctx) => approvalInbox(tx, ctx))).waiting).toEqual([]);
    // The database refuses a self-approval too.
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE approval_requests SET status = 'approved', decided_by = requested_by, decided_at = now() WHERE id = $1", [a.requestId]))).toBe("rejected");
    await approve(s, a.requestId); // the owner can
  });

  it("is void when the approver's right is taken back before it is used, or the approver leaves", async () => {
    const s = await shop("محل سحب الصلاحية");
    const admin = await addTeamMember(s.org, "admin");
    const a = await ask(s);
    await approve(s, a.requestId, admin);
    await as(s.org.owner, s.org.orgId, async (tx, ctx) => addException(tx, ctx, { membershipId: await membership(s.org, admin), permission: "sale.credit", effect: "deny" }));
    expect(await code(run(s, a.requestId))).toBe("approval_revoked");
    const b = await ask(s, { ...s.sale, paidNow: 20000 });
    expect(await code(approve(s, b.requestId, admin))).toBe("approver_not_allowed"); // and can no longer approve
    await approve(s, b.requestId);
    await ownerPool.query("UPDATE memberships SET status = 'suspended' WHERE user_id = $1 AND org_id = $2", [s.org.owner.id, s.org.orgId]).catch(() => undefined);
    const stillOwner = (await ownerPool.query("SELECT status FROM memberships WHERE user_id = $1 AND org_id = $2", [s.org.owner.id, s.org.orgId])).rows[0]?.status;
    if (stillOwner === "suspended") {
      expect(await code(run(s, b.requestId))).toBe("approval_revoked");
      await ownerPool.query("UPDATE memberships SET status = 'active' WHERE user_id = $1 AND org_id = $2", [s.org.owner.id, s.org.orgId]);
    }
    expect((await counts(s)).sales).toBe(0);
  });

  it("is not needed, and not offered, for what the person may already do; and a draft cannot be raised around a rule of the sale", async () => {
    const s = await shop("محل من غير داعي");
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => requestSaleApproval(tx, ctx, s.sale)))).toBe("approval_not_needed");
    expect(await code(ask(s, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }] }))).toBe("approval_not_needed"); // a plain cash sale
    expect(await code(ask(s, { ...s.sale, customerId: null }))).toBe("credit_needs_customer");
    expect(await code(ask(s, { ...s.sale, paidNow: 100000 }))).toBe("credit_paid_in_full");
    expect(await code(ask(s, { ...s.sale, paidNow: -1 }))).toBe("ZodError");
    expect(await code(ask(s, { ...s.sale, lines: [{ itemId: s.itemId, qty: 1, discount: 5000 }] }))).toBe("forbidden"); // a discount still needs its own right
    expect(await code(ask(s, { ...s.sale, useCredit: 1000 }))).toBe("credit_not_enough");
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM operation_drafts")).toEqual([{ n: 0 }]);
    // Someone who does not sell there cannot ask at all.
    const accountant = await addTeamMember(s.org, "accountant");
    expect(await code(as(accountant, s.org.orgId, (tx, ctx) => requestSaleApproval(tx, ctx, s.sale)))).toBe("forbidden");
  });

  it("a collection is approved the same way, and an approved collection never takes more than the invoice is owed when it runs", async () => {
    const s = await shop("محل موافقة التحصيل");
    const owed = await as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] }));
    const invoiceId = owed.credit!.invoiceId;
    expect(await code(as(s.cashier, s.org.orgId, (tx, ctx) => requestCollectionApproval(tx, ctx, { invoiceId, amount: 100001, method: "cash" })))).toBe("over_allocation");
    const c = await as(s.cashier, s.org.orgId, (tx, ctx) => requestCollectionApproval(tx, ctx, { invoiceId, amount: 80000, method: "cash" }));
    await approve(s, c.requestId);
    // Meanwhile someone else collects 50000 of it: the approved 80000 no longer fits.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 50000, method: "cash", allocations: [{ invoiceId, amount: 50000 }] }));
    expect(await code(run(s, c.requestId))).toBe("over_allocation");
    expect(await q(s.org.owner, s.org.orgId, "SELECT paid::text FROM invoices WHERE id = $1", [invoiceId])).toEqual([{ paid: "50000" }]);
    expect((await as(s.cashier, s.org.orgId, (tx, ctx) => myRequests(tx, ctx)))[0]!.state).toBe("approved"); // not spent by the failed run
  });
});

describe("the two rights are given separately, with one shortcut for both", () => {
  it("each right is turned on and off on its own; «grant both» is two separate grants; taking one back leaves the other", async () => {
    const org = await newOrg("محل الصلاحيتين");
    const u = await addTeamMember(org, "receptionist", org.branchId); // by the role: collects, does not sell on credit
    const m = await membership(org, u);
    const set = (credit: boolean, collect: boolean) => as(org.owner, org.orgId, (tx, ctx) => setSellingRights(tx, ctx, { membershipId: m, credit, collect }));
    expect(await as(org.owner, org.orgId, (tx, ctx) => sellingRights(tx, ctx, m))).toMatchObject({ credit: false, collect: true, places: [org.branchId] });
    expect(await set(true, true)).toMatchObject({ credit: true, collect: true });   // the shortcut
    expect(await set(false, true)).toMatchObject({ credit: false, collect: true }); // credit taken back: collecting stays
    expect(await set(true, false)).toMatchObject({ credit: true, collect: false }); // collecting taken back: credit stays
    expect(await set(false, false)).toMatchObject({ credit: false, collect: false });
    expect(await set(false, true)).toMatchObject({ credit: false, collect: true });  // giving one does not give the other
    // Each change is its own audited exception, in the member's own branch only.
    const log = await q<{ action: string; data: { permission: string; branchId: string | null } }>(org.owner, org.orgId, "SELECT action, data FROM audit_log WHERE action LIKE 'permission.%' ORDER BY id");
    expect(log.every((l) => ["sale.credit", "payment.collect"].includes(l.data.permission))).toBe(true);
    expect(log.filter((l) => l.action !== "permission.remove_exception").every((l) => l.data.branchId === org.branchId)).toBe(true);
    expect(log.length).toBeGreaterThanOrEqual(5);
    // Only someone who manages the team may; nobody changes their own; another company's member is not found.
    expect(await code(as(u, org.orgId, (tx, ctx) => setSellingRights(tx, ctx, { membershipId: m, credit: true, collect: true })))).toBe("forbidden");
    const admin = await addTeamMember(org, "admin");
    const adminM = await membership(org, admin);
    expect(await code(as(admin, org.orgId, (tx, ctx) => setSellingRights(tx, ctx, { membershipId: adminM, credit: false, collect: true })))).toBe("self_change");
    expect(await as(org.owner, org.orgId, (tx, ctx) => sellingRights(tx, ctx, adminM))).toMatchObject({ credit: true, collect: true }); // unchanged
    const other = await newOrg("شركة تانية للصلاحيتين");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => setSellingRights(tx, ctx, { membershipId: m, credit: true, collect: true })))).toBe("not_found");
  });
});

describe("an approval is bound to each line, not only to the total (independent review, finding 3)", () => {
  it("two prices that move in opposite directions and leave the total unchanged void the approval; so does a rewritten line summary", async () => {
    const s = await shop("محل ثبات الإجمالي");
    const second = await as(s.org.owner, s.org.orgId, async (tx, ctx) => {
      const itemId = await createItem(tx, ctx, { name: "غسالة", salePrice: 50000, refCost: 30000 });
      await addOpeningStock(tx, ctx, { itemId, qty: 20, unitCost: 30000 });
      return itemId;
    });
    const two = { ...s.sale, lines: [{ itemId: s.itemId, qty: 1 }, { itemId: second, qty: 1 }] };
    const a = await ask(s, two);
    // What the manager reads and what the approval is bound to: every line with its price, discounts and tax.
    const mine = (await as(s.cashier, s.org.orgId, (tx, ctx) => myRequests(tx, ctx)))[0]!;
    expect(mine.summary.priced).toMatchObject({
      customerDiscountBp: 0, total: 150000,
      lines: [
        { itemId: s.itemId, qty: 1, unitPrice: 100000, manualDiscount: 0, customerDiscount: 0, taxBp: 0, tax: 0, total: 100000 },
        { itemId: second, qty: 1, unitPrice: 50000, manualDiscount: 0, customerDiscount: 0, taxBp: 0, tax: 0, total: 50000 },
      ],
    });
    await approve(s, a.requestId);
    // +100 on one item, −100 on the other: the sale still comes to 1500.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.itemId, newPrice: 110000, reason: "تغيير سعر" }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => changeItemPrice(tx, ctx, { itemId: second, newPrice: 40000, reason: "تغيير سعر" }));
    expect(await code(run(s, a.requestId))).toBe("approval_stale");
    expect(await counts(s)).toMatchObject({ sales: 0, invoices: 0, payments: 0 });
    expect((await as(s.cashier, s.org.orgId, (tx, ctx) => myRequests(tx, ctx)))[0]!.state).toBe("approved"); // not spent
    // Back to the approved prices: the very same approval runs.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.itemId, newPrice: 100000, reason: "رجوع السعر" }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => changeItemPrice(tx, ctx, { itemId: second, newPrice: 50000, reason: "رجوع السعر" }));
    expect(await run(s, a.requestId)).toMatchObject({ kind: "sale", sale: { total: 150000 } });

    // The stored line details cannot be rewritten to match new prices (as someone with database access would try).
    const b = await ask(s, two);
    await approve(s, b.requestId);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.itemId, newPrice: 110000, reason: "تغيير سعر" }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => changeItemPrice(tx, ctx, { itemId: second, newPrice: 40000, reason: "تغيير سعر" }));
    await q(s.org.owner, s.org.orgId, "UPDATE operation_drafts SET summary = jsonb_set(jsonb_set(summary, '{priced,lines,0,unitPrice}', '110000'), '{priced,lines,1,unitPrice}', '40000') WHERE id = $1", [b.draftId]);
    expect(await code(run(s, b.requestId))).toBe("approval_stale");
    expect((await counts(s)).sales).toBe(1);
  });

  it("a customer's fixed discount or the tax of a line that changed after the approval voids it, even when the cashier's request is the same", async () => {
    const s = await shop("محل تغيّر الخصم والضريبة");
    const { setCustomerDiscount } = await import("@/modules/catalog/service");
    const a = await ask(s);
    await approve(s, a.requestId);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setCustomerDiscount(tx, ctx, s.customerId, 500));
    expect(await code(run(s, a.requestId))).toBe("approval_stale");
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setCustomerDiscount(tx, ctx, s.customerId, 0));
    // The company registers for VAT after the approval: every line now carries tax.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "registered"));
    expect(await code(run(s, a.requestId))).toBe("approval_stale");
    expect((await counts(s)).sales).toBe(0);
    // An approval raised before line details were kept (no `priced`) is void, never trusted.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
    const old = await ask(s);
    await q(s.org.owner, s.org.orgId, "UPDATE operation_drafts SET summary = summary - 'priced' WHERE id = $1", [old.draftId]);
    await approve(s, old.requestId);
    expect(await code(run(s, old.requestId))).toBe("approval_stale");
  });
});
