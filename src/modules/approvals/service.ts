// A manager's approval of ONE exact operation (ERP phase 2, slice D; P2-APPROVAL-01, P2-OP-02).
//
// A cashier who lacks a right (selling on credit, taking a payment, using a customer's purchase
// credit) prepares the operation and asks. Nothing is posted by asking: a draft and a request are
// not a sale, a debt or a payment. A manager decides from their OWN account; no password or PIN
// is shared and nothing is typed on the cashier's device. An approval
//   - is bound to one draft at one revision by a hash of everything that matters: the company,
//     the branch, who asked, the kind of operation and its exact content (customer, items,
//     quantities, discounts, amounts, terms) and the total it came to;
//   - gives no permission: it is handed to the money function for that one call (OneOffGrant)
//     and the cashier's rights stay what they were;
//   - is used once, by the person who asked, before it expires; a retry returns the first
//     result; a changed draft, a changed price, a decision that expired or an approver who no
//     longer holds the rights voids it. Then nothing is posted and the draft is still there.
//
// Who may approve (PROPOSED default, least privilege; the owner changes it with the ordinary
// permissions): someone else than the requester who manages the till in that branch (pos.manage)
// AND holds, in that branch, every right the operation needs. Each right is judged on its own.
//
// Everything here needs the server: with no connection there is no approval and no execution
// (fail closed). A trusted branch-local approval is a separate, unbuilt design (P2-OP-02).
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { accessForMembership, branchFilter, can, requirePermission, type OneOffGrant } from "@/server/kernel/access";
import { authorize } from "@/server/kernel/authorize";
import { audit } from "@/server/kernel/audit";
import { AppError, notFound } from "@/server/kernel/errors";
import { requestHash } from "@/server/kernel/idempotency";
import type { Permission } from "@/server/kernel/permissions";
import { notify } from "@/modules/notifications/service";
import { quoteSale, saleSchema, sell, type PricedSale, type SaleResult } from "@/modules/pos/service";
import { receiptSchema, recordReceipt, type ReceiptResult } from "@/modules/collections/service";
import { creditBalance } from "@/modules/collections/credit";

/** How long a request waits for a decision, and how long an approval may be used. PROPOSED defaults (permissions V2, open question). */
export const REQUEST_MINUTES = 30;
export const APPROVAL_MINUTES = 15;

type Need = "sale.credit" | "payment.collect";
export const NEED_AR: Record<Need, string> = { "sale.credit": "بيع بالآجل", "payment.collect": "تحصيل فلوس أو استخدام رصيد العميل" };

export interface DraftSummary {
  kind: "sale" | "collection";
  customerName: string | null;
  /** Sale: the items. Collection: the invoices. */
  lines: { text: string; amount: number }[];
  total: number;
  /** Money to take now (a first payment or a collection), its method, credit used, and what stays owed. */
  paidNow: number; paidMethod: string | null; creditUsed: number; due: number; dueDate: string | null;
  method: string;
  /**
   * A sale: every line as it was priced when the request was raised (item, quantity, unit price,
   * the seller's discount, the customer's fixed discount, tax rate and tax). The approval is bound
   * to it, and the sale must price every line exactly so when it runs.
   */
  priced?: PricedSale;
}

const hashOf = (b: { orgId: string; branchId: string; requestedBy: string; draftId: string; revision: number; kind: string; payload: unknown; total: number; needs: readonly string[]; priced: PricedSale | null }) => requestHash(b);
const pounds = (n: number) => (n / 100).toFixed(2);

async function customerName(tx: Tx, id: string | null): Promise<string | null> {
  if (!id) return null;
  const r = await tx.query<{ name: string }>("SELECT name FROM customers WHERE id = $1", [id]);
  if (!r.rows[0]) throw notFound("customer");
  return r.rows[0].name;
}

async function raise(
  tx: Tx, ctx: Ctx, d: { branchId: string; kind: "sale" | "collection"; payload: unknown; summary: DraftSummary; needs: Need[] },
): Promise<{ draftId: string; requestId: string; needs: Need[] }> {
  if (d.needs.length === 0) throw new AppError(400, "approval_not_needed", "you may do this yourself");
  const draftId = randomUUID();
  await tx.query(
    "INSERT INTO operation_drafts (id, org_id, branch_id, kind, payload, summary, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [draftId, ctx.orgId, d.branchId, d.kind, JSON.stringify(d.payload), JSON.stringify(d.summary), ctx.userId],
  );
  const requestId = randomUUID();
  await tx.query(
    `INSERT INTO approval_requests (id, org_id, branch_id, draft_id, draft_revision, requested_by, needs, bound_hash, expires_at)
     VALUES ($1, $2, $3, $4, 1, $5, $6, $7, now() + make_interval(mins => $8))`,
    [requestId, ctx.orgId, d.branchId, draftId, ctx.userId, d.needs,
      hashOf({ orgId: ctx.orgId, branchId: d.branchId, requestedBy: ctx.userId, draftId, revision: 1, kind: d.kind, payload: d.payload, total: d.summary.total, needs: d.needs, priced: d.summary.priced ?? null }), REQUEST_MINUTES],
  );
  await audit(tx, ctx, "approval.request", "approval_request", requestId, { draftId, kind: d.kind, needs: d.needs, total: d.summary.total, customer: d.summary.customerName });
  // The people who manage the till in that branch are told (by their effective access).
  await notify(tx, {
    kind: "approval_request", permission: "pos.manage", branchId: d.branchId, href: "/app/erp/approvals",
    title: `طلب موافقة: ${d.needs.map((n) => NEED_AR[n]).join(" + ")}`,
    body: `${d.summary.customerName ?? "عميل"} · ${d.summary.kind === "sale" ? "بيع" : "تحصيل"} بإجمالي ${(d.summary.total / 100).toFixed(2)} جنيه`,
  });
  return { draftId, requestId, needs: d.needs };
}

/**
 * Saves a sale the cashier may not complete alone, and asks a manager to approve that one sale.
 * The sale is priced as it would be now and checked as far as it can be without recording it.
 */
export async function requestSaleApproval(tx: Tx, ctx: Ctx, input: z.input<typeof saleSchema>): Promise<{ draftId: string; requestId: string; needs: Need[] }> {
  await authorize(tx, ctx); // the authorization point, before any lock (kernel/authorize.ts)
  const { idempotencyKey: _key, ...payload } = saleSchema.parse(input);
  const q = await quoteSale(tx, ctx, payload); // needs pos.sell there; the same pricing as the sale
  const onCredit = payload.method === "credit";
  if (!onCredit && (payload.paidNow !== 0 || payload.dueDate !== null)) throw new AppError(400, "invalid", "a first payment and a due date belong to a sale on credit");
  const needs: Need[] = [];
  if (onCredit && !can(ctx.access, "sale.credit", q.branchId)) needs.push("sale.credit");
  if ((payload.paidNow > 0 || payload.useCredit > 0) && !can(ctx.access, "payment.collect", q.branchId)) needs.push("payment.collect");
  if ((onCredit || payload.useCredit > 0) && !payload.customerId) throw new AppError(400, "credit_needs_customer", "this needs a customer");
  if (onCredit && payload.paidNow + payload.useCredit >= q.total) throw new AppError(400, "credit_paid_in_full", "the first payment covers the whole sale");
  if (payload.useCredit > q.total) throw new AppError(400, "credit_more_than_sale", "the credit used is more than the sale");
  const name = await customerName(tx, payload.customerId);
  if (payload.useCredit > 0 && payload.useCredit > (await creditBalance(tx, payload.customerId!))) throw new AppError(409, "credit_not_enough", "the customer has less credit than that");
  const summary: DraftSummary = {
    kind: "sale", customerName: name, method: payload.method,
    // What the manager reads for each line is what the approval is bound to: price, discounts and tax.
    lines: q.lines.map((l, i) => {
      const p = q.priced.lines[i]!;
      const parts = [`${l.name} × ${l.qty}`, `السعر ${pounds(l.unitPrice)}`];
      if (p.manualDiscount > 0) parts.push(`خصم البائع ${pounds(p.manualDiscount)}`);
      if (p.customerDiscount > 0) parts.push(`خصم العميل الثابت ${pounds(p.customerDiscount)}`);
      if (p.tax > 0) parts.push(`ضريبة ${pounds(p.tax)}`);
      return { text: parts.join(" · "), amount: l.total };
    }),
    priced: q.priced,
    total: q.total, paidNow: onCredit ? payload.paidNow : q.total - payload.useCredit, paidMethod: onCredit ? (payload.paidNow > 0 ? payload.paidMethod : null) : payload.method,
    creditUsed: payload.useCredit, due: onCredit ? q.total - payload.paidNow - payload.useCredit : 0, dueDate: payload.dueDate,
  };
  return raise(tx, ctx, { branchId: q.branchId, kind: "sale", payload, summary, needs });
}

/** Asks a manager to approve taking one payment against one invoice (a cashier who may not collect). */
export async function requestCollectionApproval(tx: Tx, ctx: Ctx, input: { invoiceId: string; amount: number; method: "cash" | "card" | "transfer"; posSessionId?: string | null }): Promise<{ draftId: string; requestId: string; needs: Need[] }> {
  await authorize(tx, ctx); // the authorization point, before any lock (kernel/authorize.ts)
  if (!z.uuid().safeParse(input.invoiceId).success) throw notFound("invoice");
  const r = await tx.query<{ branch_id: string; customer_id: string; number: string; total: string; paid: string }>(
    "SELECT branch_id, customer_id, number, total, paid FROM invoices WHERE id = $1", [input.invoiceId],
  );
  const inv = r.rows[0];
  if (!inv) throw notFound("invoice");
  // Whoever sells in that branch may ask; they already see the sale and what is owed on it.
  requirePermission(ctx.access, "pos.sell", inv.branch_id);
  const payload = receiptSchema.parse({
    customerId: inv.customer_id, amount: input.amount, method: input.method,
    allocations: [{ invoiceId: input.invoiceId, amount: input.amount }], posSessionId: input.method === "cash" ? input.posSessionId ?? null : null,
  });
  const due = Number(inv.total) - Number(inv.paid);
  if (due <= 0) throw new AppError(409, "already_paid", "this invoice is fully paid");
  if (payload.amount > due) throw new AppError(409, "over_allocation", `invoice ${inv.number} is owed ${due}`);
  const needs: Need[] = can(ctx.access, "payment.collect", inv.branch_id) ? [] : ["payment.collect"];
  const summary: DraftSummary = {
    kind: "collection", customerName: await customerName(tx, inv.customer_id), method: payload.method,
    lines: [{ text: `فاتورة ${inv.number} (الباقي عليها ${(due / 100).toFixed(2)} جنيه)`, amount: payload.amount }],
    total: payload.amount, paidNow: payload.amount, paidMethod: payload.method, creditUsed: 0, due: due - payload.amount, dueDate: null,
  };
  return raise(tx, ctx, { branchId: inv.branch_id, kind: "collection", payload, summary, needs });
}

export interface RequestView {
  id: string; draftId: string; kind: "sale" | "collection"; branchId: string; branchName: string;
  requestedBy: string; requesterName: string; needs: Need[]; summary: DraftSummary;
  /** pending, approved, rejected, cancelled, used; or "expired" when its time ran out before a decision or a use. */
  state: "pending" | "approved" | "rejected" | "cancelled" | "used" | "expired";
  createdAt: string; expiresAt: string; decidedByName: string | null; note: string;
  /** The sale or receipt it became. */
  resultId: string | null;
}

const VIEW_SQL = `
  SELECT r.id, r.draft_id, d.kind, r.branch_id, b.name AS branch, r.requested_by, u.name AS requester, r.needs, d.summary, r.status,
         r.created_at, r.expires_at, r.expires_at <= now() AS expired, m.name AS decider, r.note, d.result_id
    FROM approval_requests r JOIN operation_drafts d ON d.id = r.draft_id JOIN branches b ON b.id = r.branch_id
    JOIN users u ON u.id = r.requested_by LEFT JOIN users m ON m.id = r.decided_by`;
interface ViewRow { id: string; draft_id: string; kind: "sale" | "collection"; branch_id: string; branch: string; requested_by: string; requester: string; needs: Need[]; summary: DraftSummary; status: RequestView["state"]; created_at: Date; expires_at: Date; expired: boolean; decider: string | null; note: string; result_id: string | null }
const view = (x: ViewRow): RequestView => ({
  id: x.id, draftId: x.draft_id, kind: x.kind, branchId: x.branch_id, branchName: x.branch, requestedBy: x.requested_by, requesterName: x.requester, needs: x.needs, summary: x.summary,
  state: (x.status === "pending" || x.status === "approved") && x.expired ? "expired" : x.status,
  createdAt: x.created_at.toISOString(), expiresAt: x.expires_at.toISOString(), decidedByName: x.decider, note: x.note, resultId: x.result_id,
});

/** The requester's own recent requests, newest first: what is waiting, what may run, what was refused. */
export async function myRequests(tx: Tx, ctx: Ctx, limit = 10): Promise<RequestView[]> {
  const r = await tx.query<ViewRow>(`${VIEW_SQL} WHERE r.requested_by = $1 ORDER BY r.created_at DESC LIMIT $2`, [ctx.userId, limit]);
  return r.rows.map(view);
}

/** May this person approve this request: someone else, who manages the till there and holds every right it needs there. */
function approverProblem(ctx: Pick<Ctx, "access" | "userId">, r: { branchId: string; requestedBy: string; needs: readonly Need[] }): "self" | "not_manager" | Need | null {
  if (r.requestedBy === ctx.userId) return "self";
  if (!can(ctx.access, "pos.manage", r.branchId)) return "not_manager";
  return r.needs.find((n) => !can(ctx.access, n, r.branchId)) ?? null;
}

export interface InboxItem extends RequestView { /** Why this viewer may not decide it, or null when they may. */ blocked: "self" | "not_manager" | Need | null }

/** Requests waiting in the branches where this person manages the till, with the recent ones they decided. */
export async function approvalInbox(tx: Tx, ctx: Ctx): Promise<{ waiting: InboxItem[]; recent: RequestView[] }> {
  const scope = branchFilter(ctx.access, "pos.manage");
  const w = await tx.query<ViewRow>(
    `${VIEW_SQL} WHERE r.status = 'pending' AND r.expires_at > now() AND ($1::uuid[] IS NULL OR r.branch_id = ANY ($1)) ORDER BY r.created_at`, [scope],
  );
  const d = await tx.query<ViewRow>(
    `${VIEW_SQL} WHERE r.status <> 'pending' AND ($1::uuid[] IS NULL OR r.branch_id = ANY ($1)) ORDER BY r.created_at DESC LIMIT 15`, [scope],
  );
  return { waiting: w.rows.map((x) => { const v = view(x); return { ...v, blocked: approverProblem(ctx, v) }; }), recent: d.rows.map(view) };
}

async function lockRequest(tx: Tx, requestId: string) {
  if (!z.uuid().safeParse(requestId).success) throw notFound("approval request");
  const r = await tx.query<{ id: string; branch_id: string; draft_id: string; draft_revision: number; requested_by: string; needs: Need[]; bound_hash: string; status: string; decided_by: string | null; expired: boolean }>(
    "SELECT id, branch_id, draft_id, draft_revision, requested_by, needs, bound_hash, status, decided_by, expires_at <= app_decision_time() AS expired FROM approval_requests WHERE id = $1 FOR UPDATE",
    [requestId],
  );
  if (!r.rows[0]) throw notFound("approval request"); // another company's too: row-level security
  return r.rows[0];
}

/** A manager approves or rejects, from their own account. One decision per request. */
export async function decideApproval(tx: Tx, ctx: Ctx, requestId: string, decision: "approve" | "reject", note = ""): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock (kernel/authorize.ts)
  const r = await lockRequest(tx, requestId);
  const problem = approverProblem(ctx, { branchId: r.branch_id, requestedBy: r.requested_by, needs: r.needs });
  if (problem === "self") throw new AppError(403, "self_approval", "nobody approves their own request");
  if (problem) throw new AppError(403, "approver_not_allowed", `missing ${problem === "not_manager" ? "pos.manage" : problem} in this branch`);
  if (r.status !== "pending") throw new AppError(409, "approval_closed", "this request was already decided");
  if (r.expired) throw new AppError(409, "approval_expired", "this request ran out of time");
  const text = note.trim().slice(0, 300);
  if (decision === "reject" && text.length < 3) throw new AppError(400, "reject_needs_reason", "say why it is refused");
  const d = await tx.query<{ revision: number; status: string }>("SELECT revision, status FROM operation_drafts WHERE id = $1 FOR UPDATE", [r.draft_id]);
  if (d.rows[0]!.status !== "open" || d.rows[0]!.revision !== r.draft_revision) throw new AppError(409, "approval_stale", "the draft changed after the request");
  await tx.query(
    `UPDATE approval_requests SET status = $2, decided_by = $3, decided_at = now(), note = $4,
            expires_at = CASE WHEN $2 = 'approved' THEN app_decision_time() + make_interval(mins => $5) ELSE expires_at END
      WHERE id = $1`,
    [requestId, decision === "approve" ? "approved" : "rejected", ctx.userId, text, APPROVAL_MINUTES],
  );
  await audit(tx, ctx, decision === "approve" ? "approval.approve" : "approval.reject", "approval_request", requestId, { draftId: r.draft_id, requestedBy: r.requested_by, needs: r.needs, note: text });
}

export type Executed = { kind: "sale"; sale: SaleResult } | { kind: "collection"; receipt: ReceiptResult };

/**
 * Runs an approved operation, once. Only the person who asked; only while the approval stands;
 * only the exact draft that was approved; and only while the approver still holds the rights.
 * Everything happens in this one transaction: if any check or the operation itself fails,
 * nothing is posted and the approval is not spent.
 */
export async function executeApproved(tx: Tx, ctx: Ctx, requestId: string): Promise<Executed> {
  await authorize(tx, ctx); // the authorization point, before any lock (kernel/authorize.ts)
  const r = await lockRequest(tx, requestId);
  if (r.requested_by !== ctx.userId) throw new AppError(403, "approval_not_yours", "only the person who asked may run it");
  const d = await tx.query<{ kind: "sale" | "collection"; revision: number; status: string; payload: unknown; summary: DraftSummary; result_id: string | null }>(
    "SELECT kind, revision, status, payload, summary, result_id FROM operation_drafts WHERE id = $1 FOR UPDATE", [r.draft_id],
  );
  const draft = d.rows[0]!;
  // The idempotency key of the operation is the request itself: a second run finds the first result.
  const key = `approval:${r.id}`;
  if (r.status === "used") {
    if (draft.kind === "sale") return { kind: "sale", sale: await sell(tx, ctx, { ...(draft.payload as z.input<typeof saleSchema>), idempotencyKey: key }) };
    return { kind: "collection", receipt: await recordReceipt(tx, ctx, { ...(draft.payload as z.input<typeof receiptSchema>), idempotencyKey: key }) };
  }
  if ((r.status === "pending" || r.status === "approved") && r.expired) throw new AppError(409, "approval_expired", "the request or its approval ran out of time");
  if (r.status === "pending") throw new AppError(409, "approval_pending", "a manager has not decided yet");
  if (r.status !== "approved") throw new AppError(409, "approval_closed", "this request was refused or cancelled");
  // The draft is exactly what was approved: same revision, same content, bound to the same people and place.
  const bound = hashOf({ orgId: ctx.orgId, branchId: r.branch_id, requestedBy: r.requested_by, draftId: r.draft_id, revision: draft.revision, kind: draft.kind, payload: draft.payload, total: draft.summary.total, needs: r.needs, priced: draft.summary.priced ?? null });
  if (draft.status !== "open" || draft.revision !== r.draft_revision || bound !== r.bound_hash) throw new AppError(409, "approval_stale", "the draft is not what was approved");
  // The approver still holds, now, what they approved with (a right taken back voids the approval).
  const m = await tx.query<{ id: string }>("SELECT id FROM memberships WHERE user_id = $1 AND org_id = app_current_org() AND status = 'active'", [r.decided_by]);
  const approver = m.rows[0] ? await accessForMembership(tx, m.rows[0].id) : null;
  if (!approver || !can(approver, "pos.manage", r.branch_id) || r.needs.some((n) => !can(approver, n, r.branch_id))) {
    throw new AppError(409, "approval_revoked", "the approver no longer holds these rights");
  }
  const grant: OneOffGrant = { requestId: r.id, permissions: r.needs as Permission[] };
  let out: Executed;
  let resultId: string;
  if (draft.kind === "sale") {
    const sale = await sell(tx, ctx, { ...(draft.payload as z.input<typeof saleSchema>), idempotencyKey: key }, grant);
    // The manager approved these lines at these prices, discounts and taxes. The sale prices itself
    // again as it runs; if ANY line came out differently (a price, the customer's fixed discount,
    // a tax rate), it is another sale than the one approved, even when the total is the same.
    // Throwing here undoes the sale: everything is in this one transaction.
    if (!draft.summary.priced || !sale.priced || requestHash(sale.priced) !== requestHash(draft.summary.priced) || sale.total !== draft.summary.total) {
      throw new AppError(409, "approval_stale", "the sale is no longer priced as it was approved");
    }
    out = { kind: "sale", sale }; resultId = sale.id;
  } else {
    const receipt = await recordReceipt(tx, ctx, { ...(draft.payload as z.input<typeof receiptSchema>), idempotencyKey: key }, grant);
    out = { kind: "collection", receipt }; resultId = receipt.id;
  }
  await tx.query("UPDATE approval_requests SET status = 'used', used_at = now() WHERE id = $1", [r.id]);
  await tx.query("UPDATE operation_drafts SET status = 'executed', result_id = $2, updated_at = now() WHERE id = $1", [r.draft_id, resultId]);
  await audit(tx, ctx, "approval.use", "approval_request", r.id, { draftId: r.draft_id, kind: draft.kind, resultId, approvedBy: r.decided_by, needs: r.needs, total: draft.summary.total });
  return out;
}

/**
 * Takes a draft back to change it. Its live request is cancelled (an approval given for the old
 * content cannot be used for the new one) and the draft is closed; the content is returned so
 * the form can be filled again. Nothing was posted, so nothing is undone.
 */
export async function reopenDraft(tx: Tx, ctx: Ctx, draftId: string): Promise<{ kind: "sale" | "collection"; payload: unknown }> {
  await authorize(tx, ctx); // the authorization point, before any lock (kernel/authorize.ts)
  if (!z.uuid().safeParse(draftId).success) throw notFound("draft");
  const d = await tx.query<{ kind: "sale" | "collection"; status: string; payload: unknown; created_by: string }>(
    "SELECT kind, status, payload, created_by FROM operation_drafts WHERE id = $1 FOR UPDATE", [draftId],
  );
  const draft = d.rows[0];
  if (!draft) throw notFound("draft");
  if (draft.created_by !== ctx.userId) throw new AppError(403, "approval_not_yours", "this draft is someone else's");
  if (draft.status === "executed") throw new AppError(409, "approval_closed", "this was already done");
  await tx.query("UPDATE approval_requests SET status = 'cancelled' WHERE draft_id = $1 AND status IN ('pending', 'approved')", [draftId]);
  await tx.query("UPDATE operation_drafts SET status = 'discarded', revision = revision + 1, updated_at = now() WHERE id = $1 AND status = 'open'", [draftId]);
  await audit(tx, ctx, "approval.reopen", "operation_draft", draftId, { kind: draft.kind });
  return { kind: draft.kind, payload: draft.payload };
}
