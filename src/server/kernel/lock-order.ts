// The lock-order contract of every money path (review of 8b4d83d: a return's refund and a correction
// of ANOTHER invoice of the same customer deadlocked, because one took the customer's credit before
// the bank and the other the bank before the credit).
//
// Two transactions can only wait on each other forever if they take the same locks in different
// orders. So every path takes its locks in ONE order, by level, and within a level by ascending key:
//
//   10 request    idempotency keys and per-person caps. Not ordered: such a key only ever meets the
//                 same request retried, which waits at its first key anyway.
//   20 document   the document a step works on: the source of returns (sale/order), the return row,
//                 a receipt being reversed, a draft or an order row. Not ordered within the level:
//                 one transaction works on one document.
//   25 identity   the identity keys of records an import creates or updates (a SKU, a barcode, a
//                 name or phone key), ascending: two imports of the same company never wait on each
//                 other in opposite orders (src/modules/imports/service.ts).
//   30 invoice    invoice rows, ascending id.
//   35 payment    existing payment rows, ascending id (a receipt's reversal). Parts lock the payment
//                 they draw on in the database; every such path already holds that payment's
//                 invoice, so those row locks never decide an order.
//   40 transfer   a bank refund reference.
//   50 shift      till shifts (pos_sessions), ascending id.
//   60 credit     a customer's purchase credit, ascending customer id.
//   70 funds      the cash, then the bank account (1101 before 1102).
//   80 stock      stock levels, ascending item:warehouse. A step that moves several items locks
//                 them all, sorted, before moving any (lockStockLevels).
//   90 number     document number counters. Not ordered within the level: the only path that
//                 takes two is a cashier sale on credit (POS, then INV), and none takes INV then POS.
//
// A row the transaction itself created is not contended and is exempt (createdHere).
//
// This module CHECKS the contract at run time: outside production every lock a money path takes
// is reported here, and one taken out of order throws, naming both locks. The test suite runs every
// money path, so a path that breaks the order fails its tests. In production nothing is checked
// (no cost and no new failure mode); the order itself is the same code.
//
// AUTHORIZATION COMES FIRST (final acceptance review of 16dca54: countStock locked the stock rows
// before it checked inventory.manage, so a cashier without the right waited behind another
// transaction's lock instead of being refused). In a member's transaction (withOrg), a lock of the
// invoice level or above, rows other work shares, is taken only after a permission check has
// passed in that transaction: checked here the same way, so a path that locks first fails its
// tests. A document row (level document) may be locked first to read its branch; the request and
// document levels are not checked.
//
// THE AUTHORIZATION POINT COMES BEFORE EVERY LOCK (review of 6e4ab65: a right taken away while an
// operation waited for a lock). In a member's transaction the first lock is the company's access
// lock, taken SHARED by authorize() (kernel/authorize.ts), which then reads the member's access;
// every change of access takes it EXCLUSIVE (migration 0047). Any other lock reported here before
// authorize() throws, and so does the access lock taken after another lock. Permission checks count
// for the rule above only once authorize() has run, so they were made on access read under the lock.
import { AsyncLocalStorage } from "node:async_hooks";
import type { Tx } from "./db";

export type LockLevel = "access" | "request" | "document" | "identity" | "invoice" | "payment" | "transfer" | "shift" | "credit" | "funds" | "stock" | "number";
const RANK: Record<LockLevel, number> = { access: 1, request: 10, document: 20, identity: 25, invoice: 30, payment: 35, transfer: 40, shift: 50, credit: 60, funds: 70, stock: 80, number: 90 };
const UNORDERED_WITHIN = new Set<LockLevel>(["request", "document", "number"]);

/** Advisory lock scopes (lockKey) and their level. A scope not listed is not part of the contract. */
const SCOPE_LEVEL: Record<string, LockLevel> = {
  invoice_adjustment: "request", refund: "request", payment: "request", receipt: "request", pos_sale: "request", return: "request",
  goods_receipt: "request", supplier_payment: "request", sale_draft_cap: "request", vendor_bill: "request",
  return_source: "document", receipt_reversal: "document",
  import_identity: "identity",
  bank_refund_ref: "transfer",
  customer_credit: "credit",
  funds: "funds",
};
export const levelOfScope = (scope: string): LockLevel | null => SCOPE_LEVEL[scope] ?? null;

interface Held { maxRank: number; maxWhat: string; keys: Map<LockLevel, { max: string; held: Set<string> }>; created: Set<string>; setup?: boolean }
const state = new WeakMap<object, Held>();

export const lockOrderChecked = (): boolean => process.env.NODE_ENV !== "production" && process.env.LAFTA_LOCK_ORDER_CHECK !== "off";

/** A new transaction starts with nothing held (called by the transaction wrapper at BEGIN). */
export function resetLockOrder(tx: object): void {
  state.delete(tx);
}

export class LockOrderError extends Error {
  code = "lock_order";
}

function of(tx: Tx): Held {
  let h = state.get(tx);
  if (!h) { h = { maxRank: 0, maxWhat: "", keys: new Map(), created: new Set() }; state.set(tx, h); }
  return h;
}

/**
 * A SETUP transaction: several operations done at once on a database nobody else is using (test
 * fixtures, the demo seeder). No other transaction runs beside it, so it cannot deadlock, and its
 * locks are not checked. NEVER for application code: tests/review-round7.test.ts fails if src/ uses it.
 */
export function setupTransaction(tx: Tx): void {
  if (lockOrderChecked()) of(tx).setup = true;
}

/** This transaction created this row: locking it is not contended and is exempt from the order. */
export function createdHere(tx: Tx, level: LockLevel, key: string): void {
  if (lockOrderChecked()) of(tx).created.add(`${level}:${key}`);
}

interface Authz { passed: boolean; permissions: Set<string>; authorized: boolean }
const authz = new AsyncLocalStorage<Authz>();

/** Runs a member's work (withOrg): from here, shared locks wait for a passed permission check. */
export function asMember<T>(fn: () => Promise<T>): Promise<T> {
  return lockOrderChecked() ? authz.run({ passed: false, permissions: new Set(), authorized: false }, fn) : fn();
}

/** A permission check passed in this transaction (called by kernel/access.ts), and which permissions. */
export function permissionPassed(...permissions: string[]): void {
  const a = authz.getStore();
  if (!a || !a.authorized) return; // a check on access read before the authorization point does not count
  a.passed = true;
  for (const p of permissions) a.permissions.add(p);
}

/** This member's transaction passed its authorization point (called by kernel/authorize.ts). */
export function authorizedHere(): void {
  const a = authz.getStore();
  if (a) a.authorized = true;
}

/**
 * Reports locks about to be taken (several keys of one level are taken in ascending order).
 * Throws LockOrderError when one would be taken after a lock of a higher level, or after a higher
 * key of the same level, unless it is already held or was created in this transaction.
 */
export function lockOrder(
  tx: Tx, level: LockLevel, keys: string | string[],
  /**
   * The operation's own right: the lock waits until one of these permissions passed a check in this
   * transaction (any passed check is not enough). A development check only, never the guard itself:
   * the service still checks the right, in the right branch, before it locks.
   */
  opts: { after?: readonly string[] } = {},
): void {
  if (!lockOrderChecked()) return;
  const h = of(tx);
  if (h.setup) return;
  const rank = RANK[level];
  for (const key of [keys].flat()) {
    const at = h.keys.get(level) ?? { max: "", held: new Set<string>() };
    if (at.held.has(key) || h.created.has(`${level}:${key}`)) continue; // held already, or this transaction's own row
    const what = `${level} ${key}`;
    const a = authz.getStore();
    if (level === "access") {
      const other = [...h.keys.keys()].find((l) => l !== "access");
      if (other) throw new LockOrderError(`lock order: ${what} taken after a ${other} lock; the authorization point comes before every lock (src/server/kernel/authorize.ts)`);
    } else if (a && !a.authorized) {
      throw new LockOrderError(`lock order: ${what} taken before the authorization point; call authorize(tx, ctx) first (src/server/kernel/authorize.ts)`);
    }
    if (a && !a.passed && rank >= RANK.invoice) {
      throw new LockOrderError(`lock order: ${what} taken before any permission check passed; check who may do it first (src/server/kernel/lock-order.ts)`);
    }
    if (a && opts.after && !opts.after.some((p) => a.permissions.has(p))) {
      throw new LockOrderError(`lock order: ${what} taken before ${opts.after.join(" or ")} passed a check; another right does not stand in for it (src/server/kernel/lock-order.ts)`);
    }
    if (level !== "request" && rank < h.maxRank) {
      throw new LockOrderError(`lock order: ${what} taken after ${h.maxWhat}; ${level} comes first (src/server/kernel/lock-order.ts)`);
    }
    if (!UNORDERED_WITHIN.has(level) && at.max && key < at.max) {
      throw new LockOrderError(`lock order: ${what} taken after ${level} ${at.max}; keys of one level are taken in ascending order`);
    }
    at.held.add(key);
    if (key > at.max) at.max = key;
    h.keys.set(level, at);
    if (level !== "request" && rank >= h.maxRank) { h.maxRank = rank; h.maxWhat = what; }
  }
}

/** Ascending, without repeats: the order several keys of one level are locked in. */
export const ascending = (keys: string[]): string[] => [...new Set(keys)].sort();
