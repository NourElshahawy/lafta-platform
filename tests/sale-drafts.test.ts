// ERP phase 2, independent review: an ordinary cashier sale saved as a draft and resumed.
// A saved draft is not a sale: no stock, no number, no entry, no debt, and no permission. It is
// its seller's own, in its branch; it is sold once, by an explicit confirmation, at the prices
// and with the rights of that moment; two windows cannot silently overwrite each other; and it
// stops being offered after its time.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, changeItemPrice, createItem, listItems } from "@/modules/inventory/service";
import { closeSession, listRegisters, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { DRAFT_HOURS, discardSaleDraft, myDrafts, resumeSaleDraft, saveSaleDraft, sellFromDraft } from "@/modules/pos/drafts";
import { myRequests } from "@/modules/approvals/service";
import { createCustomer } from "@/modules/catalog/service";
import { addException } from "@/modules/orgs/exceptions";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg } from "./helpers";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");

async function shop(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  const base = await as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "مكواة", salePrice: 50000, refCost: 30000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 10, unitCost: 30000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل المسودة", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    return { itemId, customerId, registerId, sessionId: await openSession(tx, ctx, registerId, 0) };
  });
  const cashier = await addTeamMember(org, "receptionist", org.branchId);
  const basket = { sessionId: base.sessionId, method: "cash" as const, customerId: base.customerId, lines: [{ itemId: base.itemId, qty: 2 }] };
  return { org, ...base, cashier, basket };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const counts = (s: Shop) => q<{ sales: number; invoices: number; entries: number; moves: number; numbers: number }>(s.org.owner, s.org.orgId,
  `SELECT (SELECT count(*)::int FROM pos_sales) AS sales, (SELECT count(*)::int FROM invoices) AS invoices, (SELECT count(*)::int FROM journal_entries) AS entries,
          (SELECT count(*)::int FROM stock_moves) AS moves, (SELECT COALESCE(sum(last_number), 0)::int FROM doc_counters WHERE kind = 'POS') AS numbers`).then((r) => r[0]!);
const onHand = async (s: Shop) => (await as(s.org.owner, s.org.orgId, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === s.itemId)!;
const save = (s: Shop, input: Record<string, unknown> = s.basket, at: { draftId?: string; revision?: number } = {}, by: User = s.cashier) => as(by, s.org.orgId, (tx, ctx) => saveSaleDraft(tx, ctx, input as never, at));
const mine = (s: Shop, by: User = s.cashier) => as(by, s.org.orgId, (tx, ctx) => myDrafts(tx, ctx));
const resume = (s: Shop, id: string, by: User = s.cashier) => as(by, s.org.orgId, (tx, ctx) => resumeSaleDraft(tx, ctx, id));
const confirm = (s: Shop, id: string, input: Record<string, unknown> = s.basket, by: User = s.cashier) => as(by, s.org.orgId, (tx, ctx) => sellFromDraft(tx, ctx, input as never, id));

describe("a cashier sale saved as a draft", () => {
  it("saving sells nothing: no sale, no number, no entry, no stock moved or held; the seller resumes it and confirms it once, at the price of that moment", async () => {
    const s = await shop("محل المسودة");
    const before = await counts(s);
    const d = await save(s);
    expect(d).toMatchObject({ revision: 1, total: 100000 });
    expect(await counts(s)).toEqual(before);
    expect(await onHand(s)).toMatchObject({ onHand: 10 });
    expect(await q(s.org.owner, s.org.orgId, "SELECT reserved::float8 AS reserved FROM stock_levels WHERE item_id = $1", [s.itemId])).toEqual([{ reserved: 0 }]);
    const list = await mine(s);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: d.id, revision: 1, summary: { customerName: "عميل المسودة", total: 100000, method: "cash", lines: [{ text: "مكواة × 2", amount: 100000 }] } });
    expect(new Date(list[0]!.expiresAt).getTime() - new Date(list[0]!.savedAt).getTime()).toBe(DRAFT_HOURS * 3600 * 1000);
    // It is not a request for approval and is not listed as one.
    expect(await as(s.cashier, s.org.orgId, (tx, ctx) => myRequests(tx, ctx))).toEqual([]);
    // Someone else can still sell the same goods meanwhile: a draft holds nothing.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 9 }] }));
    const back = await resume(s, d.id);
    expect(back).toMatchObject({ id: d.id, revision: 1, payload: { sessionId: s.sessionId, method: "cash", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 2 }] } });
    expect(await mine(s)).toHaveLength(1); // opening it does not consume it
    // Only 1 is left: the sale is checked when it is confirmed, not when it was saved.
    expect(await code(confirm(s, d.id))).toBe("insufficient_stock");
    expect((await mine(s))[0]!.id).toBe(d.id); // still there after the refused sale
    // The price changed since it was saved: the sale is made at the price of now.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.itemId, newPrice: 60000, reason: "تغيير سعر" }));
    const one = { ...s.basket, lines: [{ itemId: s.itemId, qty: 1 }], idempotencyKey: "draft-sale-0001" };
    const sale = await confirm(s, d.id, one);
    expect(sale.total).toBe(60000);
    expect(await onHand(s)).toMatchObject({ onHand: 0 });
    expect(await mine(s)).toEqual([]);
    // Once: the same request again returns the same sale; another confirmation of the draft is refused.
    expect((await confirm(s, d.id, one)).id).toBe(sale.id);
    expect(await code(confirm(s, d.id, { ...one, idempotencyKey: "draft-sale-0002" }))).toBe("draft_done");
    expect(await code(confirm(s, d.id, s.basket))).toBe("draft_done");
    expect(await code(resume(s, d.id))).toBe("draft_done");
    expect(await code(save(s, s.basket, { draftId: d.id, revision: 1 }))).toBe("draft_done");
    expect((await counts(s)).sales).toBe(before.sales + 2);
    expect(await q(s.org.owner, s.org.orgId, "SELECT status, result_id FROM operation_drafts WHERE id = $1", [d.id])).toEqual([{ status: "executed", result_id: sale.id }]);
    const log = await q<{ action: string; actor_user_id: string }>(s.org.owner, s.org.orgId, "SELECT action, actor_user_id FROM audit_log WHERE action LIKE 'draft.%' ORDER BY id");
    expect(log).toEqual([{ action: "draft.save", actor_user_id: s.cashier.id }, { action: "draft.sold", actor_user_id: s.cashier.id }]);
  });

  it("is its seller's own: another seller, a manager, the owner and another company cannot see, resume, change, sell or discard it", async () => {
    const s = await shop("محل مسودة مين");
    const d = await save(s);
    const second = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const stranger = await newOrg("شركة غريبة عن المسودة");
    for (const u of [second, s.org.owner]) {
      expect(await mine(s, u)).toEqual([]);
      expect(await code(resume(s, d.id, u))).toBe("not_found");
      expect(await code(save(s, s.basket, { draftId: d.id, revision: 1 }, u))).toBe("not_found");
      expect(await code(confirm(s, d.id, s.basket, u))).toBe("not_found");
      expect(await code(as(u, s.org.orgId, (tx, ctx) => discardSaleDraft(tx, ctx, d.id)))).toBe("not_found");
    }
    expect(await code(as(stranger.owner, stranger.orgId, (tx, ctx) => resumeSaleDraft(tx, ctx, d.id)))).toBe("not_found");
    expect(await code(as(stranger.owner, stranger.orgId, (tx, ctx) => sellFromDraft(tx, ctx, s.basket, d.id)))).toBe("not_found");
    expect(await as(stranger.owner, stranger.orgId, (tx, ctx) => myDrafts(tx, ctx))).toEqual([]);
    expect((await mine(s))[0]!.id).toBe(d.id);
    // The seller no longer sells in that branch: the draft is not offered and cannot be resumed.
    const m = (await q<{ id: string }>(s.org.owner, s.org.orgId, "SELECT id FROM memberships WHERE user_id = $1", [s.cashier.id]))[0]!.id;
    await as(s.org.owner, s.org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "pos.sell", effect: "deny" }));
    expect(await mine(s)).toEqual([]);
    expect(await code(resume(s, d.id))).toBe("forbidden");
    expect(await code(confirm(s, d.id))).toBe("forbidden");
    expect(await code(save(s))).toBe("forbidden");
    expect((await counts(s)).sales).toBe(0);
  });

  it("gives no permission: a credit sale can be put aside by a cashier who may not sell on credit, but confirming it is refused; a discount they may not give is not even saved", async () => {
    const s = await shop("محل مسودة وصلاحية");
    const credit = { ...s.basket, method: "credit" as const };
    const d = await save(s, credit);
    expect(await code(confirm(s, d.id, credit))).toBe("credit_not_allowed");
    expect((await counts(s))).toMatchObject({ sales: 0, invoices: 0 });
    expect((await mine(s))[0]!.id).toBe(d.id); // kept: the cashier can ask for approval or sell it for cash
    expect(await code(save(s, { ...s.basket, lines: [{ itemId: s.itemId, qty: 1, discount: 1000 }] }))).toBe("forbidden");
    expect(await code(save(s, { ...s.basket, lines: [{ itemId: s.itemId, qty: 1, unitPrice: 100 }] }))).toBe("forbidden");
    expect(await code(save(s, { ...s.basket, lines: [] }))).toBe("ZodError");
    expect(await code(save(s, { ...s.basket, customerId: "00000000-0000-4000-8000-000000000000" }))).toBe("not_found");
    // A saved draft can never be put behind an approval, and what it is and whose it is cannot be rewritten.
    expect(await code(q(s.org.owner, s.org.orgId,
      "INSERT INTO approval_requests (org_id, branch_id, draft_id, draft_revision, requested_by, needs, bound_hash, expires_at) VALUES (app_current_org(), $1, $2, 1, $3, '{sale.credit}', 'x', now() + interval '1 hour')",
      [s.org.branchId, d.id, s.cashier.id]))).toBe("rejected");
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE operation_drafts SET purpose = 'approval' WHERE id = $1", [d.id]))).toBe("rejected");
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE operation_drafts SET created_by = $2 WHERE id = $1", [d.id, s.org.owner.id]))).toBe("rejected");
    expect(await code(q(s.org.owner, s.org.orgId, "DELETE FROM operation_drafts WHERE id = $1", [d.id]))).toBe("42501");
    // Sold for cash instead: then it is finished and cannot be reopened by editing the row.
    await confirm(s, d.id, s.basket);
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE operation_drafts SET status = 'open', result_id = NULL WHERE id = $1", [d.id]))).toBe("rejected");
  });

  it("two windows do not overwrite each other, and two confirmations at once make one sale", async () => {
    const s = await shop("محل مسودة في شباكين");
    const d = await save(s);
    const three = { ...s.basket, lines: [{ itemId: s.itemId, qty: 3 }] };
    expect(await save(s, three, { draftId: d.id, revision: 1 })).toMatchObject({ id: d.id, revision: 2, total: 150000 });
    // The other window still holds revision 1.
    expect(await code(save(s, { ...s.basket, lines: [{ itemId: s.itemId, qty: 5 }] }, { draftId: d.id, revision: 1 }))).toBe("draft_changed");
    expect(await code(save(s, three, { draftId: d.id }))).toBe("draft_changed");
    expect((await mine(s))[0]).toMatchObject({ revision: 2, summary: { total: 150000 } });
    expect(await mine(s)).toHaveLength(1); // one draft, not two
    const both = await Promise.all([code(confirm(s, d.id, three)), code(confirm(s, d.id, three))]);
    expect([...both].sort()).toEqual(["draft_done", "ok"]);
    expect((await counts(s)).sales).toBe(1);
    expect(await onHand(s)).toMatchObject({ onHand: 7 });
  });

  it("stops being offered after its time, continues on the till's next shift, and can be thrown away", async () => {
    const s = await shop("محل مسودة ووقت");
    const d = await save(s);
    // The shift closes and a new one opens on the same till: the draft follows the till.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => closeSession(tx, ctx, s.sessionId, 0));
    expect(await code(resume(s, d.id))).toBe("session_closed");
    const next = await as(s.org.owner, s.org.orgId, (tx, ctx) => openSession(tx, ctx, s.registerId, 0));
    expect((await resume(s, d.id)).payload.sessionId).toBe(next);
    // Its time runs out (as the app's own role, the way time passing would).
    await q(s.org.owner, s.org.orgId, "UPDATE operation_drafts SET expires_at = now() - interval '1 minute' WHERE id = $1", [d.id]);
    expect(await mine(s)).toEqual([]);
    expect(await code(resume(s, d.id))).toBe("draft_expired");
    expect(await code(confirm(s, d.id, { ...s.basket, sessionId: next }))).toBe("draft_expired");
    expect(await code(save(s, { ...s.basket, sessionId: next }, { draftId: d.id, revision: 1 }))).toBe("draft_expired");
    expect((await counts(s)).sales).toBe(0);
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM operation_drafts")).toEqual([{ n: 1 }]); // kept, not purged
    // Thrown away by its seller: nothing to undo.
    const e = await save(s, { ...s.basket, sessionId: next });
    await as(s.cashier, s.org.orgId, (tx, ctx) => discardSaleDraft(tx, ctx, e.id));
    expect(await mine(s)).toEqual([]);
    expect(await code(confirm(s, e.id, { ...s.basket, sessionId: next }))).toBe("draft_done");
    expect((await counts(s)).sales).toBe(0);
  });
});
