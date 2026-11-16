// Money owed back to a customer leaves the place it came into. ONE rule, used by both ways money
// goes back: a correction of an invoice (billing/adjustments) and the refund of a return
// (returns/service). Neither has a rule of its own.
//
// What was collected for a sale is either the payment rows of its invoice (a sale on credit, an
// invoiced order: the first payment at the till and every later collection), or, for a cashier
// sale paid in full, the sale itself: its cash or card, and any purchase credit used on it.
// The amount to give back is broken down by those collections, NEWEST FIRST (confirmed by the
// founder, 2026-11-15), and each part goes back the way its collection came in:
//
//   cash put in a till    from the drawer of that same till: its open shift, locked, holding the
//                         amount. The till's drawer, not the company's cash;
//   transfer              by transfer. The platform moves no money: a person makes the transfer
//                         at the bank, then confirms it here and writes the bank's reference.
//                         Recording it here is not making it;
//   purchase credit       as purchase credit again (it was the customer's; no new agreement);
//   card                  not from here. A card refund goes through the card provider, which the
//                         platform does not do, and a bank entry would not be a refund. REFUSED;
//   cash taken outside a till   not from any drawer (a safe outside tills is not built). REFUSED.
//
// A part that cannot go back refuses the whole operation, before anything is written: no entry,
// no stock, no drawer, no record of a refund that did not happen. Nobody picks another way: a
// card or transfer collection is never paid out of a drawer, and cash never becomes a transfer.
// The one other form is the customer's own choice to keep the amount as purchase credit, with
// their agreement recorded by the caller; no money leaves anywhere, and it is never imposed.
//
// Every part is kept against the collection it came from (invoice_adjustment_refunds,
// return_refund_parts), so a collection is never given back twice over; the tables' triggers hold
// the same rule in the database.
//
// One bank transfer is one bank movement (third review, P2-R4-01; review of 9587a77, R5-01). The
// reference a person writes for a transfer back is its identity in the company's bank account.
// The database decides both what is accepted (app_transfer_ref_problem: Latin letters, digits,
// space and - / _ . : # only; anything that could hide a character is REFUSED, never dropped) and
// how two references compare (app_transfer_ref_match_key: no spaces, Latin digits, upper case;
// punctuation kept). It is kept ONCE,
// in bank_refund_transfers, for returns and corrections together: a reference already recorded
// for another refund or correction is refused (`transfer_ref_used`) whatever the request key,
// and the table's UNIQUE refuses it under any concurrency or from any other code. One transfer
// that pays several documents back is NOT built: it needs one bank movement with allocations,
// a feature of its own. A reference is what a person wrote: evidence, not proof the bank moved
// the money (matching a bank statement is a separate production gate).
import { authorize } from "@/server/kernel/authorize";
import type { Ctx, Tx } from "@/server/kernel/db";
import { requirePermission } from "@/server/kernel/access";
import { AppError } from "@/server/kernel/errors";
import { lockKey } from "@/server/kernel/idempotency";
import { lockOrder } from "@/server/kernel/lock-order";
import { toMinor } from "@/server/kernel/money";
import { openShiftOfTill, takeFromDrawer } from "@/modules/pos/drawer";

export type PaidBy = "cash" | "card" | "transfer" | "customer_credit";
export type BackWay = "cash" | "transfer" | "customer_credit";
/** How a collection's money can go back: its own way, or not from here. */
export type Way = BackWay | "provider" | "no_till";
/** One part of what went back: from which kind of collection, and how. */
export interface BackPart { method: PaidBy; backAs: BackWay; amount: number }

/** What the money was collected for: the invoice of the sale, and/or a cashier sale paid in full. */
export interface Origin { invoiceId: string | null; posSaleId: string | null }

export interface Source {
  /** A payment row of the invoice, or (when empty) the cashier sale itself. */
  paymentId: string | null; posSaleId: string | null;
  method: PaidBy; amount: number; left: number; sessionId: string | null; till: string | null;
}
export interface RefundSource { method: PaidBy; amount: number; left: number; way: Way; till: string | null }
export interface PlanPart { source: Source; amount: number; backAs: BackWay; /** Cash: the open shift whose drawer it leaves. */ sessionId: string | null }

export const wayOf = (s: Pick<Source, "method" | "sessionId">): Way =>
  s.method === "card" ? "provider" : s.method === "cash" ? (s.sessionId ? "cash" : "no_till") : s.method;

/**
 * The money and purchase credit collected for this sale that has not gone back yet, newest
 * first: what is given back from, in this order. Rows of a reversed receipt, and credit notes of
 * returns and corrections put on an invoice, are not money and are not here. Callers hold the
 * lock of the sale (`return_source`), so two operations never read the same amount as left.
 */
export async function moneySources(tx: Tx, o: Origin): Promise<Source[]> {
  const r = await tx.query<{ payment_id: string | null; pos_sale_id: string | null; method: PaidBy; amount: string; back: string; pos_session_id: string | null; till: string | null }>(
    `SELECT c.*, g.name AS till FROM (
       SELECT y.id AS payment_id, NULL::uuid AS pos_sale_id, y.method, y.amount, y.pos_session_id, y.received_at AS at, y.id AS tie,
              COALESCE((SELECT sum(f.amount) FROM invoice_adjustment_refunds f WHERE f.payment_id = y.id), 0)
                + COALESCE((SELECT sum(f.amount) FROM return_refund_parts f WHERE f.payment_id = y.id), 0) AS back
         FROM payments y
        WHERE y.invoice_id = $1 AND y.reversal_id IS NULL AND y.method IN ('cash', 'card', 'transfer', 'customer_credit')
       UNION ALL
       SELECT NULL, p.id, p.method, p.total - p.credit_applied, p.session_id, p.created_at, p.id,
              COALESCE((SELECT sum(f.amount) FROM return_refund_parts f WHERE f.pos_sale_id = p.id AND f.method = p.method), 0)
         FROM pos_sales p WHERE p.id = $2 AND p.method IN ('cash', 'card') AND p.total - p.credit_applied > 0
       UNION ALL
       SELECT NULL, p.id, 'customer_credit', p.credit_applied, NULL, p.created_at, p.id,
              COALESCE((SELECT sum(f.amount) FROM return_refund_parts f WHERE f.pos_sale_id = p.id AND f.method = 'customer_credit'), 0)
         FROM pos_sales p WHERE p.id = $2 AND p.method IN ('cash', 'card') AND p.credit_applied > 0
     ) c LEFT JOIN pos_sessions s ON s.id = c.pos_session_id LEFT JOIN pos_registers g ON g.id = s.register_id
     ORDER BY c.at DESC, (c.method = 'customer_credit') DESC, c.tie DESC`,
    [o.invoiceId, o.posSaleId],
  );
  return r.rows.map((x) => ({
    paymentId: x.payment_id, posSaleId: x.pos_sale_id, method: x.method, amount: toMinor(x.amount), left: toMinor(x.amount) - toMinor(x.back),
    sessionId: x.pos_session_id, till: x.till,
  })).filter((x) => x.left > 0);
}

/** The same, as the screens show it before anyone presses: what is left of each collection and how it would go back. */
export const sourcesForDisplay = async (tx: Tx, o: Origin): Promise<RefundSource[]> =>
  (await moneySources(tx, o)).map((s) => ({ method: s.method, amount: s.amount, left: s.left, way: wayOf(s), till: s.till }));

/**
 * Money went back on this sale before the collection it came from was kept (a correction before
 * migration 0040, a refund or a purchase credit of a return before 0041). What is left of each
 * collection cannot be known, so nothing more is given back here: the accountant handles it.
 */
export async function hasUntracedBack(tx: Tx, o: Origin): Promise<boolean> {
  const r = await tx.query(
    `SELECT 1 FROM invoice_adjustments j
      WHERE j.invoice_id = $1 AND j.total > j.settled AND NOT EXISTS (SELECT 1 FROM invoice_adjustment_refunds f WHERE f.adjustment_id = j.id)
     UNION ALL
     SELECT 1 FROM return_documents d
      WHERE d.kind <> 'supplier' AND (d.invoice_id = $1 OR d.pos_sale_id = $2)
        AND d.refunded + d.credited > COALESCE((SELECT sum(f.amount) FROM return_refund_parts f WHERE f.return_id = d.id), 0)
     LIMIT 1`,
    [o.invoiceId, o.posSaleId],
  );
  return Boolean(r.rowCount);
}

/** The error codes of the caller (a correction and a refund say the same refusal under their own name). */
export interface BackCodes { originalOnly: string; provider: string; noTill: string; transferUnconfirmed: string; review: string }

export interface BackRequest {
  origin: Origin;
  amount: number;
  /** The customer chose to keep the amount as purchase credit. The CALLER has checked and recorded their agreement. */
  keepAsCredit: boolean;
  /** A way named by the caller's caller. Accepted only when it is exactly how every part came in; it never changes one. */
  named?: "cash" | "card" | "transfer" | null;
  /** A part that goes back by transfer: the person made the transfer at the bank, says so, and wrote its reference. */
  transferSent: boolean;
  transferRef?: string | null;
  codes: BackCodes;
}

const blocked = (code: string, why: string) => new AppError(409, code, why);
export const sumOf = (plan: PlanPart[], way: BackWay): number => plan.filter((p) => p.backAs === way).reduce((a, p) => a + p.amount, 0);
export const partsOf = (plan: PlanPart[]): BackPart[] => plan.map((p) => ({ method: p.source.method, backAs: p.backAs, amount: p.amount }));

/**
 * Breaks `amount` down by what was collected, newest first, and decides how each part goes back.
 * Throws (and so rolls the caller's transaction back whole) when a part cannot go back its own
 * way. On return the drawers the cash leaves are locked and hold it; NOTHING has been written.
 * The caller then checks the bank book for a transfer, posts ONE entry and records the parts.
 */
export async function planMoneyBack(tx: Tx, q: BackRequest): Promise<PlanPart[]> {
  // The invoice first, the lock a receipt's reversal takes too: a reversal of a payment this would
  // give back from waits for this transaction (and then sees its parts), or this waits for the
  // reversal (and then no longer finds the payment). Never both.
  if (q.origin.invoiceId) {
    lockOrder(tx, "invoice", q.origin.invoiceId);
    await tx.query("SELECT 1 FROM invoices WHERE id = $1 FOR UPDATE", [q.origin.invoiceId]);
  }
  const plan: PlanPart[] = [];
  let need = q.amount;
  for (const source of await moneySources(tx, q.origin)) {
    if (need === 0) break;
    const take = Math.min(source.left, need);
    plan.push({ source, amount: take, backAs: "customer_credit", sessionId: null });
    need -= take;
  }
  if (need > 0) throw blocked(q.codes.review, "what was collected for this sale does not cover what would go back; the accountant must handle it");
  // Kept as purchase credit by the customer's choice: nothing leaves a drawer or the bank.
  if (q.keepAsCredit) return plan;

  if (q.named && plan.some((p) => p.source.method !== q.named)) {
    throw blocked(q.codes.originalOnly, `money goes back the way it was collected (${[...new Set(plan.map((p) => p.source.method))].join(", ")}), not as ${q.named}`);
  }
  const ways = plan.map((p) => wayOf(p.source));
  if (ways.includes("provider")) throw blocked(q.codes.provider, "part of this was collected by card; a card refund goes through the card provider, which is not done from here. Nothing was changed");
  if (ways.includes("no_till")) throw blocked(q.codes.noTill, "part of this was collected in cash outside a till; it cannot be paid back from a drawer. Nothing was changed");
  plan.forEach((p, i) => { p.backAs = ways[i] as BackWay; });
  const byTransfer = sumOf(plan, "transfer");
  if (byTransfer > 0) {
    const ref = await checkTransferRef(tx, q.transferRef);
    if (q.transferSent !== true || ref.problem === "empty" || ref.problem === "short") {
      throw new AppError(400, q.codes.transferUnconfirmed, `${byTransfer} was collected by transfer and goes back by transfer; make the transfer at the bank, then confirm it and write its reference`);
    }
    if (ref.problem) {
      throw new AppError(400, "transfer_ref_invalid", "the bank reference has characters that are not accepted (hidden or format characters, unusual spaces, look-alike dashes, or letters other than Latin); write it as it is on the bank's receipt. Nothing was changed");
    }
    await claimTransferRef(tx, ref.key);
  }
  // Cash: each part from the open shift of the till it was put in. The shifts are locked in one
  // order (two operations cannot wait on each other), and each drawer must hold all of what
  // leaves it here.
  const perShift = new Map<string, number>();
  for (const p of plan.filter((x) => x.backAs === "cash")) {
    p.sessionId = await openShiftOfTill(tx, p.source.sessionId!);
    perShift.set(p.sessionId, (perShift.get(p.sessionId) ?? 0) + p.amount);
  }
  for (const shift of [...perShift.keys()].sort()) await takeFromDrawer(tx, shift, perShift.get(shift)!);
  return plan;
}

// ------------------------------------------------------------ one bank transfer, one bank movement --

/** The bank account a transfer back leaves. The books have one (there is no table of bank accounts). */
export const REFUND_BANK_ACCOUNT = "1102";

/**
 * Asks the database whether a reference is accepted and what it compares as: the same two
 * functions its CHECK and its UNIQUE use, so the service and the database cannot disagree.
 * `problem`: null when accepted, else empty | short | long | chars.
 */
export async function checkTransferRef(tx: Tx, reference: string | null | undefined): Promise<{ written: string; problem: "empty" | "short" | "long" | "chars" | null; key: string }> {
  const written = reference ?? ""; // exactly as typed: the form, the service and the database judge the same text
  const r = await tx.query<{ problem: "empty" | "short" | "long" | "chars" | null; key: string }>(
    "SELECT app_transfer_ref_problem($1) AS problem, app_transfer_ref_match_key($1) AS key", [written],
  );
  return { written, ...r.rows[0]! };
}

/**
 * Holds this reference for the rest of the transaction and refuses one that is already recorded
 * for another refund or correction of this company. Two requests with the same reference at the
 * same moment wait here one behind the other; the second then finds the first one's row. (The
 * same request sent again never reaches this: its idempotency key returned the first result.)
 */
async function claimTransferRef(tx: Tx, key: string): Promise<void> {
  await lockKey(tx, "bank_refund_ref", `${REFUND_BANK_ACCOUNT}:${key}`);
  const used = await tx.query("SELECT 1 FROM bank_refund_transfers WHERE account_code = $1 AND match_key = $2", [REFUND_BANK_ACCOUNT, key]);
  if (used.rowCount) {
    throw new AppError(409, "transfer_ref_used", "this bank transfer reference is already recorded for another refund or correction; one transfer is one bank movement. Nothing was changed");
  }
}

/**
 * Registers the transfer a refund or a correction sent back: the one row that says this
 * reference is taken. Called by both, in the same transaction as their parts. The table refuses a
 * reference that breaks the rule, a second row for the same reference, and, at commit, a transfer
 * whose amount is not the sum of the parts that went back by it (whatever order they were written in).
 */
export async function recordBankTransfer(
  tx: Tx, ctx: Ctx, t: { branchId: string; reference: string; amount: number; refundId?: string; adjustmentId?: string },
): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  await tx.query(
    "INSERT INTO bank_refund_transfers (org_id, branch_id, reference, amount, refund_id, adjustment_id, confirmed_by) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [ctx.orgId, t.branchId, t.reference, t.amount, t.refundId ?? null, t.adjustmentId ?? null, ctx.userId],
  );
}

export type ConflictReason = "not_registered" | "same_as_earlier" | "characters_not_accepted" | "amount_not_parts";
export interface BankRefundConflict { source: "refund" | "adjustment"; sourceId: string; reference: string; amount: number; recordedAt: string; reason: ConflictReason }

/**
 * Transfers back written before the rules of migrations 0042 and 0043 that a person must look at:
 * a reference that repeats an earlier one (possibly one real transfer posted as two bank
 * movements), a reference with characters the rule now refuses, or a transfer whose amount is not
 * its parts. For a person to settle by hand with the bank statement; nothing changes them.
 * Company-wide, for whoever may read the books.
 */
export async function bankRefundConflicts(tx: Tx, ctx: Ctx): Promise<BankRefundConflict[]> {
  requirePermission(ctx.access, "journal.view");
  const r = await tx.query<{ source: "refund" | "adjustment"; source_id: string; reference: string; amount: string; recorded_at: Date; reason: ConflictReason }>(
    "SELECT source, source_id, reference, amount, recorded_at, reason FROM bank_refund_reference_conflicts ORDER BY recorded_at, reason",
  );
  return r.rows.map((x) => ({ source: x.source, sourceId: x.source_id, reference: x.reference, amount: toMinor(x.amount), recordedAt: x.recorded_at.toISOString(), reason: x.reason }));
}
