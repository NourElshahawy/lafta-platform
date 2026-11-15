// ERP phase 2, final acceptance review of 16dca54 (CONDITIONAL). Written to run unchanged on 16dca54,
// where the reproductions fail:
//   A1  countStock locked the stock rows BEFORE it checked inventory.manage: a cashier without the
//       right waited behind another transaction's stock lock instead of being refused at once.
//       Neighbours of the same class: a payment and a receipt locked the invoices before checking
//       payment.collect; a receipt's reversal took its lock before checking receipt.reverse.
//   A2  the commit check of a receipt did not compare the branch of its payment rows, its invoices
//       and its entry with the receipt's own branch (the service refuses it; the database did not).
//   A3  the report of old rows compared only the TOTAL of a refund's parts: a refund recorded as cash
//       whose part went back as purchase credit, of the same amount, was not listed.
import { describe, expect, it } from "vitest";
import type { PoolClient } from "pg";
import type { User } from "@/modules/identity/service";
import type { Ctx } from "@/server/kernel/db";
import { addOpeningStock, countStock, createItem, transferStock } from "@/modules/inventory/service";
import { listRegisters, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { createCustomer } from "@/modules/catalog/service";
import { recordReceipt } from "@/modules/collections/service";
import { reverseReceipt } from "@/modules/collections/reversal";
import { recordPayment } from "@/modules/billing/service";
import { adjustInvoice } from "@/modules/billing/adjustments";
import { createBranch } from "@/modules/orgs/service";
import { approveReturn, createReturn, postReturn, returnableLines, submitReturn, updateReturnSettings } from "@/modules/returns/service";
import { ACCOUNT, postSystemEntry, trialBalance } from "@/modules/ledger/service";
import { setVatStatus } from "@/modules/tax/status";
import { orgToday } from "@/server/kernel/numbers";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, asHistory, newOrg, recordReturnPolicyApproval } from "./helpers";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const gate = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };

async function shop(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  await recordReturnPolicyApproval(org.orgId);
  await as(org.owner, org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
  const base = await as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "كرسي", salePrice: 10000, taxBp: 1400, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 500, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل الفرعين", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    const sessionId = await openSession(tx, ctx, registerId, 0);
    const warehouseId = (await tx.query<{ id: string }>("SELECT id FROM warehouses ORDER BY id LIMIT 1")).rows[0]!.id;
    return { itemId, customerId, registerId, sessionId, warehouseId };
  });
  return { org, ...base };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const own = <T,>(s: Shop, fn: Parameters<typeof as<T>>[2]) => as(s.org.owner, s.org.orgId, fn);
const creditSale = async (s: Shop, qty = 5) => (await own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, paidNow: 0, lines: [{ itemId: s.itemId, qty }] }))).credit!.invoiceId;
const books = async (s: Shop) => {
  const tb = await own(s, (tx, ctx) => trialBalance(tx, ctx));
  return tb.map((r) => `${r.code}:${r.debit}:${r.credit}`).join(",");
};
const stockRows = (s: Shop) => q<{ qty: string; moves: number }>(s.org.owner, s.org.orgId,
  "SELECT (SELECT string_agg(qty::text, ',' ORDER BY item_id, warehouse_id) FROM stock_levels) AS qty, (SELECT count(*)::int FROM stock_moves) AS moves").then((r) => r[0]!);

/** Another transaction holds `lockSql` (run as the owner) until released. */
function hold(s: Shop, lockSql: string, params: unknown[]) {
  const g = gate();
  const held = own(s, async (tx) => { await tx.query(lockSql, params); await g.p; });
  return { release: async () => { g.open(); await held; } };
}
/** Runs `fn` as `user` with a lock wait limit of 2 s; returns the outcome code and how long it took. */
async function timed(s: Shop, user: User, fn: (tx: PoolClient, ctx: Ctx) => Promise<unknown>) {
  const t0 = Date.now();
  const c = await code(as(user, s.org.orgId, async (tx, ctx) => { await tx.query("SET LOCAL lock_timeout = '2s'"); return fn(tx as PoolClient, ctx); }));
  return { code: c, ms: Date.now() - t0 };
}

describe("A1: a member without the right is refused at once, before any shared row is locked, even while another transaction holds it", () => {
  it("a stock count by a cashier without inventory.manage, while the stock row is locked: forbidden, no wait, nothing changed", async () => {
    const s = await shop("محل جرد بلا صلاحية");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId); // pos.sell and payment.collect, not inventory.manage
    const before = await stockRows(s);
    const h = hold(s, "SELECT 1 FROM stock_levels WHERE item_id = $1 AND warehouse_id = $2 FOR UPDATE", [s.itemId, s.warehouseId]);
    await sleep(250);
    const r = await timed(s, cashier, (tx, ctx) => countStock(tx, ctx, { warehouseId: s.warehouseId, reason: "جرد", lines: [{ itemId: s.itemId, counted: 1 }] }));
    await h.release();
    expect(r.code).toBe("forbidden");
    expect(r.ms).toBeLessThan(1500); // refused at once, not after waiting for the lock
    expect(await stockRows(s)).toEqual(before);
  });

  // The neighbours: every other path a member can start that locks a row shared with other work.
  it("a payment and a receipt by a member without payment.collect, while the invoice is locked: forbidden, no wait", async () => {
    const s = await shop("محل تحصيل بلا صلاحية");
    const provider = await addTeamMember(s.org, "provider", s.org.branchId); // no payment.collect
    const invoiceId = await creditSale(s);
    const before = await books(s);
    const h = hold(s, "SELECT 1 FROM invoices WHERE id = $1 FOR UPDATE", [invoiceId]);
    await sleep(250);
    const pay = await timed(s, provider, (tx, ctx) => recordPayment(tx, ctx, { invoiceId, amount: 1000, method: "cash" }));
    const rec = await timed(s, provider, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 1000, method: "cash", allocations: [{ invoiceId, amount: 1000 }] }));
    await h.release();
    expect([pay.code, rec.code]).toEqual(["forbidden", "forbidden"]);
    expect(pay.ms).toBeLessThan(1500);
    expect(rec.ms).toBeLessThan(1500);
    expect(await books(s)).toEqual(before);
  });

  it("a receipt's reversal by a member without receipt.reverse, while that receipt is being reversed: forbidden, no wait", async () => {
    const s = await shop("محل عكس بلا صلاحية");
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId); // no receipt.reverse
    const invoiceId = await creditSale(s);
    const r = await own(s, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 10000, method: "transfer", allocations: [{ invoiceId, amount: 10000 }] }));
    const before = await books(s);
    const h = hold(s, "SELECT pg_advisory_xact_lock(hashtextextended(app_current_org()::text || ':receipt_reversal:' || $1, 0))", [r.id]);
    await sleep(250);
    const rev = await timed(s, cashier, (tx, ctx) => reverseReceipt(tx, ctx, { receiptId: r.id, reason: "مش من حقه" }));
    await h.release();
    expect(rev.code).toBe("forbidden");
    expect(rev.ms).toBeLessThan(1500);
    expect(await books(s)).toEqual(before);
  });

  it("guards (refused at once on both versions): a stock transfer, a cashier sale and an invoice correction without the right", async () => {
    const s = await shop("محل حراسة الصلاحيات");
    const provider = await addTeamMember(s.org, "provider", s.org.branchId); // none of these rights
    const cashier = await addTeamMember(s.org, "receptionist", s.org.branchId);
    const invoiceId = await creditSale(s);
    const other = await own(s, (tx, ctx) => createBranch(tx, ctx, { name: "فرع المخزن التاني" }));
    const w2 = await own(s, async (tx) => (await tx.query<{ id: string }>("SELECT id FROM warehouses WHERE branch_id = $1 LIMIT 1", [other])).rows[0]?.id ?? null);
    const before = await books(s);
    const h1 = hold(s, "SELECT 1 FROM stock_levels WHERE item_id = $1 AND warehouse_id = $2 FOR UPDATE", [s.itemId, s.warehouseId]);
    const h2 = hold(s, "SELECT 1 FROM invoices WHERE id = $1 FOR UPDATE", [invoiceId]);
    await sleep(250);
    const runs = [
      ...(w2 ? [await timed(s, cashier, (tx, ctx) => transferStock(tx, ctx, { itemId: s.itemId, fromWarehouseId: s.warehouseId, toWarehouseId: w2, qty: 1, idempotencyKey: "acc-transfer-1" }))] : []),
      await timed(s, provider, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }] })),
      await timed(s, cashier, (tx, ctx) => adjustInvoice(tx, ctx, { invoiceId, kind: "value", amount: 1000, reason: "مش من حقه", backAs: "original" })),
    ];
    await h1.release();
    await h2.release();
    for (const r of runs) { expect(r.code).toBe("forbidden"); expect(r.ms).toBeLessThan(1500); }
    expect(await books(s)).toEqual(before);
  });
});

describe("A2: a receipt's payment rows, invoices and entry are of the receipt's own branch at COMMIT, whoever writes", () => {
  /** Two branches; an invoice of the customer in each (branch B's is a branch-A sale moved there as history). */
  async function twoBranches(name: string) {
    const s = await shop(name);
    const branchB = await own(s, (tx, ctx) => createBranch(tx, ctx, { name: "فرع ب" }));
    const invoiceA = await creditSale(s);
    const invoiceB = await creditSale(s);
    await asHistory(s.org.orgId, ["invoices", "pos_sales"], async (c) => {
      await c.query("UPDATE invoices SET branch_id = $2 WHERE id = $1", [invoiceB, branchB]);
    });
    return { s, branchB, invoiceA, invoiceB };
  }
  const attempt = (s: Shop, fn: (tx: PoolClient, ctx: Ctx) => Promise<unknown>) => code(withOrg(s.org.owner.id, s.org.orgId, async (tx, ctx) => {
    await fn(tx as PoolClient, ctx);
    await tx.query("SET CONSTRAINTS ALL IMMEDIATE");
    throw Object.assign(new Error("checked, rolled back"), { code: "passed" });
  }));
  interface Hand { receiptBranch: string; invoiceId: string; paymentBranch: string; entryBranch: string }
  /** A receipt of 100 cash, written straight in the tables by the app role, on one invoice. */
  async function handReceipt(tx: PoolClient, ctx: Ctx, s: Shop, h: Hand) {
    const id = (await tx.query<{ id: string }>("SELECT gen_random_uuid() AS id")).rows[0]!.id;
    const entry = await postSystemEntry(tx, ctx, { date: await orgToday(tx), branchId: h.entryBranch, memo: "إيصال باليد", sourceType: "payment", sourceId: id,
      lines: [{ accountCode: ACCOUNT.cash, debit: 10000 }, { accountCode: ACCOUNT.receivable, credit: 10000 }] });
    await tx.query(`INSERT INTO receipts (id, org_id, branch_id, number, customer_id, amount, method, suggested, journal_entry_id, created_by)
      VALUES ($1, app_current_org(), $2, $6, $3, 10000, 'cash', '{}', $4, $5)`, [id, h.receiptBranch, s.customerId, entry, s.org.owner.id, `REC-HAND-${id.slice(0, 8)}`]);
    await tx.query("INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, journal_entry_id, created_by, receipt_id) VALUES (app_current_org(), $1, $2, 10000, 'cash', $3, $4, $5)",
      [h.paymentBranch, h.invoiceId, entry, s.org.owner.id, id]);
    await tx.query("UPDATE invoices SET paid = paid + 10000 WHERE id = $1", [h.invoiceId]);
    return id;
  }

  it("the service refuses a receipt over invoices of two branches (the rule the database must hold too)", async () => {
    const { s, invoiceA, invoiceB } = await twoBranches("محل إيصال فرعين بالخدمة");
    expect(await code(own(s, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 20000, method: "transfer",
      allocations: [{ invoiceId: invoiceA, amount: 10000 }, { invoiceId: invoiceB, amount: 10000 }] })))).toBe("receipt_one_branch");
  });

  it("written by hand: only the receipt whose payment, invoice and entry are all of its branch commits", async () => {
    const { s, branchB, invoiceA, invoiceB } = await twoBranches("محل إيصال فرعين باليد");
    const A = s.org.branchId;
    const before = await books(s);
    const run = (h: Hand) => attempt(s, (tx, ctx) => handReceipt(tx, ctx, s, h));
    expect(await run({ receiptBranch: A, invoiceId: invoiceA, paymentBranch: A, entryBranch: A })).toBe("passed"); // the honest one
    expect(await run({ receiptBranch: branchB, invoiceId: invoiceB, paymentBranch: branchB, entryBranch: branchB })).toBe("passed"); // honest, in branch B
    const wrong: Record<string, Hand> = {
      "a receipt of A paying an invoice of B (the payment row says B)": { receiptBranch: A, invoiceId: invoiceB, paymentBranch: branchB, entryBranch: A },
      "a receipt of A paying an invoice of B (the payment row says A)": { receiptBranch: A, invoiceId: invoiceB, paymentBranch: A, entryBranch: A },
      "a receipt of A whose payment row says B, on an invoice of A": { receiptBranch: A, invoiceId: invoiceA, paymentBranch: branchB, entryBranch: A },
      "a receipt of A whose entry is posted in B": { receiptBranch: A, invoiceId: invoiceA, paymentBranch: A, entryBranch: branchB },
    };
    for (const [why, h] of Object.entries(wrong)) expect(await run(h), why).toBe("rejected");
    // a payment with no receipt, of another branch than its invoice
    expect(await attempt(s, async (tx, ctx) => {
      const id = (await tx.query<{ id: string }>("INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, created_by) VALUES (app_current_org(), $1, $2, 10000, 'cash', $3) RETURNING id", [branchB, invoiceA, s.org.owner.id])).rows[0]!.id;
      const entry = await postSystemEntry(tx, ctx, { date: await orgToday(tx), branchId: branchB, memo: "تحصيل باليد", sourceType: "payment", sourceId: id,
        lines: [{ accountCode: ACCOUNT.cash, debit: 10000 }, { accountCode: ACCOUNT.receivable, credit: 10000 }] });
      await tx.query("UPDATE payments SET journal_entry_id = $2 WHERE id = $1", [id, entry]);
      await tx.query("UPDATE invoices SET paid = paid + 10000 WHERE id = $1", [invoiceA]);
    })).toBe("rejected");
    expect(await books(s)).toEqual(before);
  });

  it("isolation: another company cannot write a receipt or a payment on this company's invoice", async () => {
    const { s, invoiceA } = await twoBranches("محل إيصال عزل");
    const t = await shop("شركة تانية بتحاول");
    const before = await books(s);
    const tries = [
      () => q(t.org.owner, t.org.orgId, "INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, created_by) VALUES (app_current_org(), $1, $2, 10000, 'cash', $3)", [t.org.branchId, invoiceA, t.org.owner.id]),
      () => q(t.org.owner, t.org.orgId, "INSERT INTO payments (org_id, branch_id, invoice_id, amount, method, created_by) VALUES ($4, $1, $2, 10000, 'cash', $3)", [s.org.branchId, invoiceA, t.org.owner.id, s.org.orgId]),
    ];
    for (const p of tries) expect(await code(p())).not.toBe("ok");
    expect(await books(s)).toEqual(before);
  });

  it("at the same moment: an honest receipt in B and a hand-written receipt of A on the same invoice of B; only the honest one stays", async () => {
    const { s, branchB, invoiceB } = await twoBranches("محل إيصال فرعين متزامن");
    const g = gate();
    const hand = code(withOrg(s.org.owner.id, s.org.orgId, async (tx, ctx) => {
      await handReceipt(tx as PoolClient, ctx, s, { receiptBranch: s.org.branchId, invoiceId: invoiceB, paymentBranch: s.org.branchId, entryBranch: s.org.branchId });
      await g.p; // holds the invoice row (its paid was updated) while the honest one starts
    }));
    await sleep(300);
    const honest = code(own(s, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 10000, method: "transfer", allocations: [{ invoiceId: invoiceB, amount: 10000 }] })));
    await sleep(300);
    g.open();
    expect(await hand).not.toBe("ok");
    expect(await honest).toBe("ok");
    const after = await q<{ paid: string; rows: string; branch: string }>(s.org.owner, s.org.orgId,
      "SELECT i.paid::text, (SELECT string_agg(y.branch_id::text, ',') FROM payments y WHERE y.invoice_id = i.id) AS rows, i.branch_id::text AS branch FROM invoices i WHERE i.id = $1", [invoiceB]);
    expect(after[0]).toEqual({ paid: "10000", rows: branchB, branch: branchB });
  });
});

describe("A3: the report of old rows compares HOW money went back, not only how much, and changes nothing", () => {
  async function oldReturn(name: string) {
    const s = await shop(name);
    const sale = await own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 3 }] }));
    const line = (await own(s, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", sale.id))).lines[0]!.sourceLineId;
    const r = await own(s, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "رجّع", lines: [{ sourceLineId: line, qty: 3, condition: "sellable" }] }));
    await own(s, (tx, ctx) => submitReturn(tx, ctx, r.id));
    await own(s, (tx, ctx) => approveReturn(tx, ctx, r.id));
    await own(s, (tx, ctx) => postReturn(tx, ctx, r.id));
    return { s, returnId: r.id, saleId: sale.id };
  }
  const report = (s: Shop) => q<{ source: string; reason: string; amount: string; parts: string | null }>(s.org.owner, s.org.orgId,
    "SELECT source, reason, amount::text, parts::text FROM money_back_inconsistencies ORDER BY source, reason");
  const rows = (s: Shop) => q<{ refunds: string; parts: string; returns: string }>(s.org.owner, s.org.orgId,
    `SELECT (SELECT string_agg(amount::text || method, ',' ORDER BY id) FROM refunds) AS refunds,
            (SELECT string_agg(amount::text || back_as, ',' ORDER BY id) FROM return_refund_parts) AS parts,
            (SELECT string_agg(refunded::text || '/' || credited::text, ',') FROM return_documents) AS returns`).then((r) => r[0]!);

  it("an old refund recorded as 100 cash whose part went back as 100 purchase credit is listed, by its method", async () => {
    const { s, returnId, saleId } = await oldReturn("محل رد قديم وسيلة مختلفة");
    // History: a refund in the old single method (cash) with one part of the same amount that went back as purchase credit.
    await asHistory(s.org.orgId, ["refunds", "return_refund_parts", "return_documents"], async (c) => {
      const f = (await c.query<{ id: string }>("INSERT INTO refunds (org_id, return_id, amount, method, pos_session_id, paid_by) VALUES (app_current_org(), $1, 10000, 'cash', $2, $3) RETURNING id", [returnId, s.sessionId, s.org.owner.id])).rows[0]!.id;
      await c.query(`INSERT INTO return_refund_parts (org_id, branch_id, return_id, refund_id, pos_sale_id, method, back_as, amount)
        VALUES (app_current_org(), $1, $2, $3, $4, 'cash', 'customer_credit', 10000)`, [s.org.branchId, returnId, f, saleId]);
      await c.query("UPDATE return_documents SET refunded = refunded + 10000 WHERE id = $1", [returnId]);
    });
    const before = await rows(s);
    const listed = await report(s);
    // the totals agree (100 = 100), the ways do not: both the refund and the return are listed
    expect(listed).toEqual([
      { source: "refund", reason: "refund_method_not_its_parts", amount: "10000", parts: "10000" },
      { source: "return", reason: "return_not_its_parts", amount: "10000", parts: "10000" },
    ]);
    expect(await rows(s)).toEqual(before); // reading the report changed nothing
  });

  it("an old return that says 100 refunded while its part went back as 100 purchase credit is listed", async () => {
    const { s, returnId, saleId } = await oldReturn("محل مرتجع قديم مقلوب");
    await asHistory(s.org.orgId, ["return_refund_parts", "return_documents"], async (c) => {
      await c.query(`INSERT INTO return_refund_parts (org_id, branch_id, return_id, pos_sale_id, method, back_as, amount)
        VALUES (app_current_org(), $1, $2, $3, 'cash', 'customer_credit', 10000)`, [s.org.branchId, returnId, saleId]);
      await c.query("UPDATE return_documents SET refunded = refunded + 10000 WHERE id = $1", [returnId]);
    });
    const before = await rows(s);
    expect(await report(s)).toEqual([{ source: "return", reason: "return_not_its_parts", amount: "10000", parts: "10000" }]);
    expect(await rows(s)).toEqual(before);
  });

  it("guard (listed on both versions): an old cash refund of 100 with no parts", async () => {
    const { s, returnId } = await oldReturn("محل رد قديم بلا أجزاء ٢");
    await asHistory(s.org.orgId, ["refunds", "return_documents"], async (c) => {
      await c.query("INSERT INTO refunds (org_id, return_id, amount, method, pos_session_id, paid_by) VALUES (app_current_org(), $1, 10000, 'cash', $2, $3)", [returnId, s.sessionId, s.org.owner.id]);
      await c.query("UPDATE return_documents SET refunded = refunded + 10000 WHERE id = $1", [returnId]);
    });
    expect((await report(s)).map((r) => `${r.source}:${r.reason}`)).toEqual(["refund:refund_without_parts", "return:money_back_untraced"]);
  });
});
