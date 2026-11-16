// An ordinary cashier sale saved as a draft and resumed later (ERP phase 2, review).
//
// A seller puts a sale aside and comes back to it: the customer went to get money, another
// customer is waiting, the shift is busy. A saved draft is NOT a sale. Saving it:
//   - moves and reserves no stock, takes no document number, posts no entry and creates no debt;
//   - is priced only to show what it would come to now; the sale prices itself again when it is
//     confirmed, with the prices, the customer's discount, the tax and the seller's rights of
//     that moment.
// It becomes a sale only when the seller confirms it in the sale form, like any other sale.
//
// Whose it is: the seller who saved it, in the branch of the till they saved it at (they must
// still sell there to resume it). Nobody else sees or resumes it, in this company or another.
//
// Where it is sold (second review, P2-R3-03): at the till it was saved at, on that till's open
// shift, in its own branch. This is checked here, in the service, before the sale is attempted:
// the same seller with a shift open in another branch, or at another till of the same branch,
// is refused (draft_other_branch, draft_other_till) and nothing is sold, moved or posted. The
// stock the sale takes is therefore the stock of the draft's own till.
//
// Two windows on the same draft: each save carries the revision it started from; a save from an
// older revision is refused (draft_changed) instead of silently overwriting the newer one. A
// draft is sold once: a second confirmation of the same draft is refused (draft_done).
//
// How long: DRAFT_HOURS from the last save. After that it is no longer offered or sellable.
// Rows are kept; nothing is purged. A seller holds at most MAX_DRAFTS open drafts, so the table
// cannot be filled by accident. Both figures were confirmed by the founder on 2026-11-15.
//
// The cap under concurrency (second review, P2-R3-04). What counts: this seller's drafts in this
// company that are open and not past their time (a sold, discarded or expired draft does not).
// Saving an existing draft again is not a new draft and is never refused by the cap. A NEW draft
// counts and inserts under a lock of its own for this company and this seller (an advisory lock
// held to the end of the transaction), so two saves at the same moment are counted one after the
// other: the second waits, then sees the first one's row. The lock is per company and seller:
// other sellers and other companies never wait on it. A save that fails rolls back whole and
// leaves no row and no lock; saves carry no idempotency key, so a retried save is another draft
// and is counted like one.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, forbidden, notFound } from "@/server/kernel/errors";
import { lockKey } from "@/server/kernel/idempotency";
import { authorize } from "@/server/kernel/authorize";
import { quoteSale, saleSchema, sell, type SaleResult } from "./service";

export const DRAFT_HOURS = 24;
export const MAX_DRAFTS = 20;

type SaleInput = z.input<typeof saleSchema>;
export interface HeldSummary { customerName: string | null; lines: { text: string; amount: number }[]; total: number; method: string }
export interface HeldDraft { id: string; revision: number; branchId: string; registerName: string; summary: HeldSummary; savedAt: string; expiresAt: string }

interface Row { id: string; branch_id: string; revision: number; status: string; payload: SaleInput; summary: HeldSummary & { registerName?: string }; created_by: string; purpose: string; updated_at: Date; expires_at: Date; expired: boolean; result_id: string | null }

async function lockHeld(tx: Tx, ctx: Ctx, draftId: string): Promise<Row> {
  await authorize(tx, ctx); // the authorization point, before any lock (kernel/authorize.ts)
  if (!z.uuid().safeParse(draftId).success) throw notFound("draft");
  const r = await tx.query<Row>(
    "SELECT id, branch_id, revision, status, payload, summary, created_by, purpose, updated_at, expires_at, expires_at <= app_decision_time() AS expired, result_id FROM operation_drafts WHERE id = $1 FOR UPDATE", [draftId],
  );
  const d = r.rows[0];
  // Another company's draft, somebody else's, or a draft behind an approval: none of them is this seller's saved sale.
  if (!d || d.purpose !== "hold" || d.created_by !== ctx.userId) throw notFound("draft");
  return d;
}

async function tillOfShift(tx: Tx, sessionId: unknown): Promise<{ registerId: string; branchId: string } | null> {
  if (!z.uuid().safeParse(sessionId).success) return null;
  const r = await tx.query<{ register_id: string; branch_id: string }>(
    "SELECT g.id AS register_id, g.branch_id FROM pos_sessions s JOIN pos_registers g ON g.id = s.register_id WHERE s.id = $1", [sessionId],
  );
  return r.rows[0] ? { registerId: r.rows[0].register_id, branchId: r.rows[0].branch_id } : null;
}

/**
 * The shift a draft is about to be saved on or sold at must be a shift of the till the draft was
 * saved at, which is in the draft's branch. Another company's shift is not found at all.
 */
async function assertOwnTill(tx: Tx, d: Row, sessionId: unknown): Promise<void> {
  const now = await tillOfShift(tx, sessionId);
  if (!now) throw notFound("session");
  if (now.branchId !== d.branch_id) throw new AppError(409, "draft_other_branch", "a draft is sold in the branch it was saved in");
  const saved = await tillOfShift(tx, d.payload.sessionId);
  if (!saved || saved.registerId !== now.registerId) throw new AppError(409, "draft_other_till", "a draft is sold at the till it was saved at");
}

/**
 * Saves the sale as it stands in the form: a new draft, or (with draftId and the revision the
 * form started from) the next revision of one. Nothing is sold.
 */
export async function saveSaleDraft(tx: Tx, ctx: Ctx, input: SaleInput, at: { draftId?: string; revision?: number } = {}): Promise<{ id: string; revision: number; total: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock (kernel/authorize.ts)
  const { idempotencyKey: _key, ...payload } = saleSchema.parse(input);
  // Priced as it would be now, by the sale's own rules: the seller sells at this till, the shift is
  // open, the items exist, and a price or discount they may not give is refused here too.
  const q = await quoteSale(tx, ctx, payload);
  let customerName: string | null = null;
  if (payload.customerId) {
    const c = await tx.query<{ name: string }>("SELECT name FROM customers WHERE id = $1", [payload.customerId]);
    if (!c.rows[0]) throw notFound("customer");
    customerName = c.rows[0].name;
  }
  const summary = { customerName, lines: q.lines.map((l) => ({ text: `${l.name} × ${l.qty}`, amount: l.total })), total: q.total, method: payload.method, registerName: q.registerName };
  if (at.draftId) {
    const d = await lockHeld(tx, ctx, at.draftId);
    if (d.status !== "open") throw new AppError(409, "draft_done", "this draft was already sold or discarded");
    if (d.expired) throw new AppError(409, "draft_expired", "this draft ran out of time");
    await assertOwnTill(tx, d, payload.sessionId);
    if (at.revision !== d.revision) throw new AppError(409, "draft_changed", "this draft was saved again from another window");
    await tx.query(
      "UPDATE operation_drafts SET payload = $2, summary = $3, revision = revision + 1, updated_at = now(), expires_at = now() + make_interval(hours => $4) WHERE id = $1",
      [d.id, JSON.stringify(payload), JSON.stringify(summary), DRAFT_HOURS],
    );
    await audit(tx, ctx, "draft.save", "operation_draft", d.id, { revision: d.revision + 1, total: q.total, customer: customerName });
    return { id: d.id, revision: d.revision + 1, total: q.total };
  }
  // One new draft at a time for this seller in this company: the count below sees every draft
  // of theirs that was saved before this one, including one saved a moment ago.
  await lockKey(tx, "sale_draft_cap", ctx.userId);
  const n = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM operation_drafts WHERE purpose = 'hold' AND status = 'open' AND created_by = $1 AND expires_at > now()", [ctx.userId]);
  if (n.rows[0]!.n >= MAX_DRAFTS) throw new AppError(409, "draft_too_many", `a seller keeps at most ${MAX_DRAFTS} saved drafts`);
  const id = randomUUID();
  await tx.query(
    `INSERT INTO operation_drafts (id, org_id, branch_id, kind, payload, summary, created_by, purpose, expires_at)
     VALUES ($1, $2, $3, 'sale', $4, $5, $6, 'hold', now() + make_interval(hours => $7))`,
    [id, ctx.orgId, q.branchId, JSON.stringify(payload), JSON.stringify(summary), ctx.userId, DRAFT_HOURS],
  );
  await audit(tx, ctx, "draft.save", "operation_draft", id, { revision: 1, total: q.total, customer: customerName });
  return { id, revision: 1, total: q.total };
}

/** The seller's own saved drafts that can still be resumed, newest first. */
export async function myDrafts(tx: Tx, ctx: Ctx): Promise<HeldDraft[]> {
  const r = await tx.query<Row>(
    `SELECT id, branch_id, revision, status, payload, summary, created_by, purpose, updated_at, expires_at, false AS expired, result_id
       FROM operation_drafts WHERE purpose = 'hold' AND status = 'open' AND created_by = $1 AND expires_at > now() ORDER BY updated_at DESC LIMIT $2`,
    [ctx.userId, MAX_DRAFTS],
  );
  return r.rows.filter((d) => can(ctx.access, "pos.sell", d.branch_id)).map((d) => ({
    id: d.id, revision: d.revision, branchId: d.branch_id, registerName: d.summary.registerName ?? "",
    summary: { customerName: d.summary.customerName, lines: d.summary.lines, total: d.summary.total, method: d.summary.method },
    savedAt: d.updated_at.toISOString(), expiresAt: d.expires_at.toISOString(),
  }));
}

/**
 * The saved sale, to fill the form again. The draft stays as it is (it is not consumed by being
 * opened). The sale is put on the open shift of the till it was saved at: a draft saved in a
 * shift that has since closed continues on that till's next shift.
 */
export async function resumeSaleDraft(tx: Tx, ctx: Ctx, draftId: string): Promise<{ id: string; revision: number; payload: SaleInput }> {
  const d = await lockHeld(tx, ctx, draftId);
  if (!can(ctx.access, "pos.sell", d.branch_id)) throw forbidden("pos.sell");
  if (d.status !== "open") throw new AppError(409, "draft_done", "this draft was already sold or discarded");
  if (d.expired) throw new AppError(409, "draft_expired", "this draft ran out of time");
  const s = await tx.query<{ id: string }>(
    `SELECT s2.id FROM pos_sessions s JOIN pos_sessions s2 ON s2.register_id = s.register_id AND s2.status = 'open' WHERE s.id = $1`, [d.payload.sessionId],
  );
  if (!s.rows[0]) throw new AppError(409, "session_closed", "the till this draft was saved at has no open shift");
  return { id: d.id, revision: d.revision, payload: { ...d.payload, sessionId: s.rows[0].id } };
}

/** Throws the draft away. Nothing was sold, so nothing is undone. */
export async function discardSaleDraft(tx: Tx, ctx: Ctx, draftId: string): Promise<void> {
  const d = await lockHeld(tx, ctx, draftId);
  if (d.status === "executed") throw new AppError(409, "draft_done", "this draft was already sold");
  if (d.status === "open") {
    await tx.query("UPDATE operation_drafts SET status = 'discarded', updated_at = now() WHERE id = $1", [d.id]);
    await audit(tx, ctx, "draft.discard", "operation_draft", d.id, { total: d.summary.total });
  }
}

/**
 * Confirms a sale that was resumed from a draft: the sale is the form as it is NOW, made by
 * sell() with every check it always makes, and the draft is closed with it in the same
 * transaction, once. A second confirmation of the same draft is refused; the same request sent
 * twice (the same idempotency key) returns the first sale.
 */
export async function sellFromDraft(tx: Tx, ctx: Ctx, input: SaleInput, draftId: string): Promise<SaleResult> {
  const d = await lockHeld(tx, ctx, draftId);
  if (d.status === "executed") {
    const again = input.idempotencyKey
      ? await tx.query("SELECT 1 FROM pos_sales WHERE id = $1 AND idempotency_key = $2", [d.result_id, input.idempotencyKey])
      : { rowCount: 0 };
    if (!again.rowCount) throw new AppError(409, "draft_done", "this draft was already sold");
    return sell(tx, ctx, input); // the retry: finds the first sale
  }
  if (d.status !== "open") throw new AppError(409, "draft_done", "this draft was discarded");
  if (d.expired) throw new AppError(409, "draft_expired", "this draft ran out of time");
  // Before anything is sold: the shift named in the form is a shift of the draft's own till.
  await assertOwnTill(tx, d, input.sessionId);
  const sale = await sell(tx, ctx, input);
  await tx.query("UPDATE operation_drafts SET status = 'executed', result_id = $2, updated_at = now() WHERE id = $1", [d.id, sale.id]);
  await audit(tx, ctx, "draft.sold", "operation_draft", d.id, { saleId: sale.id, number: sale.number, total: sale.total });
  return sale;
}
