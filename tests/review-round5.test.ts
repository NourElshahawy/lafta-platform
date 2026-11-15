// ERP phase 2, review of 9587a77. Two defects, each reproduced first on 9587a77:
//   R5-01  «BANK-011» and «BANK-<U+00AD>011» (soft hyphen) were two references: the bank paid twice in the books;
//   R5-02  a transfer part added straight by the app role after a transfer of 200 committed: parts 300, transfer 200.
// And the run itself: the tests drop and rebuild only an isolated database (tests/test-db.ts).
import { describe, expect, it } from "vitest";
import type { PoolClient } from "pg";
import type { Ctx } from "@/server/kernel/db";
import { orgToday } from "@/server/kernel/numbers";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem, listItems } from "@/modules/inventory/service";
import { listRegisters, openSession, sell, setupPointOfSale } from "@/modules/pos/service";
import { createCustomer } from "@/modules/catalog/service";
import { recordReceipt } from "@/modules/collections/service";
import { creditBalance } from "@/modules/collections/credit";
import { adjustInvoice } from "@/modules/billing/adjustments";
import { TRANSFER_REF_PATTERN } from "@/modules/billing/transfer-ref";
import { approveReturn, createReturn, postReturn, refundReturn, returnableLines, submitReturn, updateReturnSettings } from "@/modules/returns/service";
import { ACCOUNT, postSystemEntry, trialBalance } from "@/modules/ledger/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { as, newOrg, ownerPool, recordReturnPolicyApproval, type TestOrg } from "./helpers";
import { testDbName, upgradeDbName } from "./test-db";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");

async function shop(name: string) {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
  await recordReturnPolicyApproval(org.orgId);
  await as(org.owner, org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const itemId = await createItem(tx, ctx, { name: "كرسي", salePrice: 10000, taxBp: 1400, refCost: 6000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 300, unitCost: 6000 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل الجولة الخامسة", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    const sessionId = await openSession(tx, ctx, registerId, 0);
    return { org, itemId, customerId, registerId, sessionId };
  });
}
type Shop = Awaited<ReturnType<typeof shop>>;
const own = <T,>(s: Shop, fn: Parameters<typeof as<T>>[2]) => as(s.org.owner, s.org.orgId, fn);
const books = async (org: TestOrg) => {
  const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
  expect(tb.reduce((a, r) => a + r.debit, 0)).toBe(tb.reduce((a, r) => a + r.credit, 0));
  const of = (c: string) => { const r = tb.find((x) => x.code === c); return r ? r.debit - r.credit : 0; };
  return { cash: of("1101"), bank: of("1102"), receivable: of("1201"), stock: of("1301"), owedBack: 0 - of("2103"), credit: 0 - of("2104") };
};
/** A sale of 1000 on credit, all of it collected by bank transfer. */
async function paidByTransfer(s: Shop) {
  const sale = await own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, paidNow: 0, lines: [{ itemId: s.itemId, qty: 10 }] }));
  await own(s, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 100000, method: "transfer", allocations: [{ invoiceId: sale.credit!.invoiceId, amount: 100000 }] }));
  return { saleId: sale.id, invoiceId: sale.credit!.invoiceId };
}
async function giveBack(s: Shop, saleId: string, qty: number) {
  const line = (await own(s, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", saleId))).lines[0]!.sourceLineId;
  const r = await own(s, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: saleId, reason: "العميل رجّع بضاعة", lines: [{ sourceLineId: line, qty, condition: "sellable" }] }));
  await own(s, (tx, ctx) => submitReturn(tx, ctx, r.id));
  await own(s, (tx, ctx) => approveReturn(tx, ctx, r.id));
  await own(s, (tx, ctx) => postReturn(tx, ctx, r.id));
  return r.id;
}
const sent = (ref: string, key?: string) => ({ transferSent: true, transferRef: ref, ...(key ? { idempotencyKey: key } : {}) });
const refund = (s: Shop, id: string, amount: number, more: Record<string, unknown> = {}) => own(s, (tx, ctx) => refundReturn(tx, ctx, id, { amount, ...more } as never));
const adjust = (s: Shop, invoiceId: string, amount: number, more: Record<string, unknown> = {}) =>
  own(s, (tx, ctx) => adjustInvoice(tx, ctx, { invoiceId, kind: "value", amount, reason: "قيمة الفاتورة غلط", backAs: "original", ...more } as never));
/** Everything a refused operation could have written. */
const state = async (s: Shop) => ({
  books: await books(s.org),
  onHand: (await own(s, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === s.itemId)!.onHand,
  credit: await own(s, (tx) => creditBalance(tx, s.customerId)),
  rows: (await q<Record<string, number>>(s.org.owner, s.org.orgId,
    `SELECT (SELECT count(*)::int FROM journal_entries) AS entries, (SELECT count(*)::int FROM journal_lines) AS lines, (SELECT count(*)::int FROM refunds) AS refunds,
            (SELECT count(*)::int FROM return_refund_parts) AS parts, (SELECT count(*)::int FROM invoice_adjustments) AS adjustments, (SELECT count(*)::int FROM invoice_adjustment_refunds) AS adjustment_parts,
            (SELECT count(*)::int FROM bank_refund_transfers) AS transfers, (SELECT count(*)::int FROM stock_moves) AS stock, (SELECT count(*)::int FROM payments) AS payments,
            (SELECT COALESCE(sum(refunded), 0)::int FROM return_documents) AS refunded, (SELECT count(*)::int FROM audit_log) AS audited`))[0]!,
});
/** The database's own verdict on a reference (the rule the CHECK and the service use). */
const verdict = (s: Shop, ref: string) => q<{ problem: string | null; key: string }>(s.org.owner, s.org.orgId, "SELECT app_transfer_ref_problem($1) AS problem, app_transfer_ref_match_key($1) AS key", [ref]).then((r) => r[0]!);

describe("R5-01: a bank reference that could hide a character is refused, and the same reference is recognised in every honest spelling", () => {
  const HIDDEN: [string, string][] = [
    ["soft hyphen U+00AD", "BANK-­011"], ["soft hyphen at the end", "BANK-011­"], ["zero-width space", "BANK-0​11"], ["zero-width joiner", "BANK‍-011"],
    ["left-to-right mark", "‎BANK-011"], ["right-to-left mark", "BANK-011‏"], ["first-strong isolate", "⁨BANK-011⁩"], ["right-to-left override", "‮BANK-011‬"],
    ["word joiner", "BANK-⁠011"], ["byte order mark", "﻿BANK-011"], ["Arabic letter mark", "BANK-؜011"], ["variation selector", "BANK-0️11"],
    ["no-break space", "BANK- 011"], ["figure space", "BANK - 011"], ["ideographic space", "BANK　-011"], ["tab", "BANK-\t011"], ["new line", "BANK-011\n"],
    ["non-breaking hyphen U+2011", "BANK‑011"], ["en dash", "BANK–011"], ["minus sign", "BANK−011"], ["fullwidth letters", "ＢＡＮＫ-011"],
    ["Cyrillic В and А", "ВАNK-011"], ["Arabic letters", "بنك-011"], ["control character", "BANK-\u0007011"],
  ];

  it("the reproduction: BANK-011, then BANK-<soft hyphen>011 on another return and other hidden spellings on a correction, are refused before anything is written", async () => {
    const s = await shop("محل الشرطة الناعمة");
    const [a, b, c] = [await paidByTransfer(s), await paidByTransfer(s), await paidByTransfer(s)];
    const ra = await giveBack(s, a.saleId, 2), rb = await giveBack(s, b.saleId, 2);
    await refund(s, ra, 20000, sent("BANK-011", "r5-plain-0001"));
    const before = await state(s);
    for (const [i, [why, ref]] of HIDDEN.entries()) {
      expect(await code(refund(s, rb, 20000, sent(ref, `r5-hidden-${i}`))), why).toBe("transfer_ref_invalid");
      expect(await code(adjust(s, c.invoiceId, 20000, sent(ref))), why).toBe("transfer_ref_invalid");
    }
    expect(await state(s)).toEqual(before); // no refund, part, transfer, entry, stock, credit or audit line
    // The database says the same of every one of them, and would compare each to BANK-011 if one had got in before the rule.
    for (const [why, ref] of HIDDEN.filter(([w]) => !/Cyrillic|Arabic letters/.test(w))) expect(await verdict(s, ref), why).toEqual({ problem: "chars", key: "BANK-011" });
    // Written straight into the table by the app role: the CHECK refuses it too.
    const branch = s.org.branchId;
    expect(await code(q(s.org.owner, s.org.orgId, "INSERT INTO bank_refund_transfers (org_id, branch_id, reference, amount, refund_id, confirmed_by) VALUES (app_current_org(), $1, $2, 1, (SELECT id FROM refunds LIMIT 1), $3)", [branch, "BANK-­011", s.org.owner.id]))).toBe("rejected");
  });

  it("honest spellings of one reference are one reference (spaces, letter case, Arabic and Persian digits), in both directions between a return and a correction; - / _ . stay different", async () => {
    const s = await shop("محل نفس المرجع");
    const [a, b, c, d] = [await paidByTransfer(s), await paidByTransfer(s), await paidByTransfer(s), await paidByTransfer(s)];
    const ra = await giveBack(s, a.saleId, 2), rb = await giveBack(s, b.saleId, 2);
    // return → correction
    await refund(s, ra, 20000, sent("BANK-011"));
    for (const same of ["bank-011", " Bank - 011 ", "BANK-٠١١", "BANK-۰۱۱", "B A N K-0 1 1"]) expect(await code(adjust(s, c.invoiceId, 20000, sent(same))), same).toBe("transfer_ref_used");
    // correction → return
    await adjust(s, d.invoiceId, 20000, sent("ADJ/2026/77"));
    for (const same of ["adj/2026/77", "ADJ / ٢٠٢٦ / ٧٧"]) expect(await code(refund(s, rb, 20000, sent(same))), same).toBe("transfer_ref_used");
    // References a bank tells apart stay apart: no punctuation is removed.
    const distinct = ["BANK011", "BANK_011", "BANK/011", "BANK.011", "BANK-0110", "BANK:011", "BANK#011"];
    const rc = await giveBack(s, c.saleId, 8);
    for (const other of distinct) expect(await code(refund(s, rc, 10000, sent(other))), other).toBe("ok");
    const keys = (await q<{ match_key: string }>(s.org.owner, s.org.orgId, "SELECT match_key FROM bank_refund_transfers")).map((r) => r.match_key).sort();
    expect(keys).toEqual(["ADJ/2026/77", "BANK#011", "BANK-011", "BANK-0110", "BANK.011", "BANK/011", "BANK011", "BANK:011", "BANK_011"]);
    // What was written is kept as written, apart from ordinary spaces at its ends.
    expect(await q(s.org.owner, s.org.orgId, "SELECT reference FROM bank_refund_transfers WHERE match_key = 'BANK-011'")).toEqual([{ reference: "BANK-011" }]);
    // Too little to be a reference is not a confirmation.
    for (const empty of ["", "   ", "ab", "1 2", "--/--"]) expect(await code(refund(s, rc, 10000, sent(empty))), JSON.stringify(empty)).toBe("refund_transfer_unconfirmed");
  });

  it("two different requests at the same moment with one reference written two honest ways: one is recorded, from a return and from a correction", async () => {
    const s = await shop("محل مرجع متزامن");
    const [a, b, c] = [await paidByTransfer(s), await paidByTransfer(s), await paidByTransfer(s)];
    const ra = await giveBack(s, a.saleId, 3), rb = await giveBack(s, b.saleId, 3);
    const before = await books(s.org);
    const three = await Promise.all([
      code(refund(s, ra, 30000, sent("RACE-55", "r5-race-a-0001"))),
      code(refund(s, rb, 30000, sent("race-٥٥", "r5-race-b-0002"))),
      code(adjust(s, c.invoiceId, 30000, sent(" Race-55 ", "r5-race-c-0003"))),
    ]);
    expect([...three].sort()).toEqual(["ok", "transfer_ref_used", "transfer_ref_used"]);
    expect((await books(s.org)).bank).toBe(before.bank - 30000);
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM bank_refund_transfers")).toEqual([{ n: 1 }]);
  });

  it("the screens pre-check with the same rule the database decides by", async () => {
    const s = await shop("محل نفس القاعدة");
    const browser = new RegExp(`^(?:${TRANSFER_REF_PATTERN})$`, "v"); // what <input pattern> does
    const samples = ["BANK-011", "bank 011", "ADJ/2026/77", "A_B.C:D#1", "BANK-٠١١", "BANK-۰۱۱", "ABC", ...[
      "BANK-­011", "BANK‑011", "BANK- 011", "﻿BANK", "بنك-011", "ВANK-011", "BANK\t011", "BANK(011)", "BANK+011", "BANK,011", "ＢＡＮＫ",
    ]];
    for (const x of samples) {
      const db = (await verdict(s, x)).problem;
      expect(browser.test(x), JSON.stringify(x)).toBe(db === null);
    }
  });

  it("the test run itself only ever drops an isolated test database", () => {
    expect(testDbName({})).toBe("lafta_test");
    expect(testDbName({ LAFTA_TEST_DB: "lafta_test_qa1" })).toBe("lafta_test_qa1");
    expect(upgradeDbName("refs", { LAFTA_TEST_DB: "lafta_test_qa1" })).toBe("lafta_test_qa1_upgrade_refs");
    for (const bad of ["lafta", "lafta_acceptance_erp", "lafta_acceptance_checks_p2r6", "postgres", "lafta_test-x", "LAFTA_TEST", "lafta_test_a;drop"]) {
      expect(() => testDbName({ LAFTA_TEST_DB: bad }), bad).toThrow(/refusing/);
    }
    expect(process.env.LAFTA_TEST_DB).toBe(testDbName()); // the config handed the checked name to this file
  });
});

describe("R5-02: a transfer back is always exactly the parts that went back by it, at commit, whoever writes", () => {
  /** A posted return of a transfer-paid sale with a refund of 200 by transfer, and the ids a direct write needs. */
  async function refunded(name: string) {
    const s = await shop(name);
    const a = await paidByTransfer(s);
    const r = await giveBack(s, a.saleId, 5); // 500 owed back
    const done = await refund(s, r, 20000, sent("PAID-200"));
    const pay = (await q<{ id: string }>(s.org.owner, s.org.orgId, "SELECT id FROM payments WHERE invoice_id = $1 AND method = 'transfer'", [a.invoiceId]))[0]!.id;
    return { s, a, returnId: r, refundId: done.id, pay, branch: s.org.branchId };
  }
  const part = (x: Awaited<ReturnType<typeof refunded>>, amount: number, refundId = x.refundId): [string, unknown[]] =>
    ["INSERT INTO return_refund_parts (org_id, branch_id, return_id, refund_id, payment_id, method, back_as, amount) VALUES (app_current_org(), $1, $2, $3, $4, 'transfer', 'transfer', $5)", [x.branch, x.returnId, refundId, x.pay, amount]];
  /** Runs statements as the app role in one transaction and fires the deferred checks now (SET CONSTRAINTS ALL IMMEDIATE), then rolls back. */
  const tryInTx = (x: Awaited<ReturnType<typeof refunded>>, fn: (tx: PoolClient, ctx: Ctx) => Promise<void>) => code(withOrg(x.s.org.owner.id, x.s.org.orgId, async (tx, ctx) => {
    await fn(tx as PoolClient, ctx);
    await tx.query("SET CONSTRAINTS ALL IMMEDIATE");
    throw Object.assign(new Error("checked, rolled back"), { code: "passed" });
  }));
  /**
   * A refund of `amount` written by hand, straight in the tables, as other code could: its row, its
   * posted entry (Dr 2103 / Cr the account named) and the return's figure. The caller adds the
   * transfer and the parts, in the order it chooses. Returns the refund's id.
   */
  async function handRefund(tx: PoolClient, ctx: Ctx, x: Awaited<ReturnType<typeof refunded>>, amount: number, creditAccount: string = ACCOUNT.bank, refundedNow: number = amount): Promise<string> {
    const id = (await tx.query<{ id: string }>("INSERT INTO refunds (org_id, return_id, amount, method, paid_by, transfer_ref) VALUES (app_current_org(), $1, $2, 'original', $3, 'ROW-1') RETURNING id", [x.returnId, amount, x.s.org.owner.id])).rows[0]!.id;
    const entry = await postSystemEntry(tx, ctx, { date: await orgToday(tx), branchId: x.branch, memo: "رد مكتوب باليد", sourceType: "refund", sourceId: id,
      lines: [{ accountCode: ACCOUNT.refundsPayable, debit: amount }, { accountCode: creditAccount, credit: amount }] });
    await tx.query("UPDATE refunds SET journal_entry_id = $2 WHERE id = $1", [id, entry]);
    await tx.query("UPDATE return_documents SET refunded = refunded + $2 WHERE id = $1", [x.returnId, refundedNow]);
    return id;
  }

  it("the reproduction: one more transfer part of 100 written straight by the app role after a transfer of 200 is refused at commit; nothing stays", async () => {
    const x = await refunded("محل جزء زيادة");
    const before = await state(x.s);
    expect(await code(q(x.s.org.owner, x.s.org.orgId, ...part(x, 10000)))).toBe("rejected");
    expect(await state(x.s)).toEqual(before);
    expect(await q(x.s.org.owner, x.s.org.orgId, "SELECT t.amount::int AS transfer, (SELECT sum(amount)::int FROM return_refund_parts p WHERE p.refund_id = t.refund_id AND p.back_as = 'transfer') AS parts FROM bank_refund_transfers t"))
      .toEqual([{ transfer: 20000, parts: 20000 }]);
    // A whole second refund of 100 written by hand: correct in either order, refused as soon as any one piece disagrees.
    const transfer = (refundId: string, amount: number, ref = "ROW-1"): [string, unknown[]] =>
      ["INSERT INTO bank_refund_transfers (org_id, branch_id, reference, amount, refund_id, confirmed_by) VALUES (app_current_org(), $1, $2, $3, $4, $5)", [x.branch, ref, amount, refundId, x.s.org.owner.id]];
    // The check is at commit, so the order of writing gives no false refusal.
    expect(await tryInTx(x, async (tx, ctx) => { const id = await handRefund(tx, ctx, x, 10000); await tx.query(...transfer(id, 10000)); await tx.query(...part(x, 10000, id)); })).toBe("passed");
    expect(await tryInTx(x, async (tx, ctx) => { const id = await handRefund(tx, ctx, x, 10000); await tx.query(...part(x, 10000, id)); await tx.query(...transfer(id, 10000)); })).toBe("passed");
    // One piece off, each alone: the parts are more than the refund; the transfer is not its part; a part with no transfer; a
    // transfer with no part; the entry pays it out of the cash box; the return does not say it; the refund is not «original».
    expect(await tryInTx(x, async (tx, ctx) => { const id = await handRefund(tx, ctx, x, 10000); await tx.query(...transfer(id, 10000)); await tx.query(...part(x, 15000, id)); })).toBe("rejected");
    expect(await tryInTx(x, async (tx, ctx) => { const id = await handRefund(tx, ctx, x, 10000); await tx.query(...part(x, 10000, id)); await tx.query(...transfer(id, 5000)); })).toBe("rejected");
    expect(await tryInTx(x, async (tx, ctx) => { const id = await handRefund(tx, ctx, x, 10000); await tx.query(...part(x, 10000, id)); })).toBe("rejected");
    expect(await tryInTx(x, async (tx, ctx) => { const id = await handRefund(tx, ctx, x, 10000); await tx.query(...transfer(id, 10000)); })).toBe("rejected");
    expect(await tryInTx(x, async (tx, ctx) => { const id = await handRefund(tx, ctx, x, 10000, ACCOUNT.cash); await tx.query(...transfer(id, 10000)); await tx.query(...part(x, 10000, id)); })).toBe("rejected");
    expect(await tryInTx(x, async (tx, ctx) => { const id = await handRefund(tx, ctx, x, 10000, ACCOUNT.bank, 0); await tx.query(...transfer(id, 10000)); await tx.query(...part(x, 10000, id)); })).toBe("rejected");
    expect(await tryInTx(x, async (tx) => { await tx.query("INSERT INTO refunds (org_id, return_id, amount, method, paid_by) VALUES (app_current_org(), $1, 10000, 'cash', $2)", [x.returnId, x.s.org.owner.id]); })).toBe("rejected");
    expect(await state(x.s)).toEqual(before);
  });

  it("the app role cannot rewrite or delete a part or a transfer, nor switch the checks off; the table owner cannot rewrite them either, and a delete that unbalances is refused", async () => {
    const x = await refunded("محل تعديل مباشر");
    const before = await state(x.s);
    const app = (sql: string) => code(q(x.s.org.owner, x.s.org.orgId, sql));
    expect(await app("UPDATE bank_refund_transfers SET amount = 30000")).toBe("42501");
    expect(await app("UPDATE return_refund_parts SET amount = 30000")).toBe("42501");
    expect(await app("DELETE FROM return_refund_parts")).toBe("42501");
    expect(await app("DELETE FROM bank_refund_transfers")).toBe("42501");
    expect(await app("UPDATE invoice_adjustment_refunds SET amount = 1")).toBe("42501");
    expect(await app("UPDATE refunds SET amount = 1")).toBe("42501");
    expect(await app("SET session_replication_role = replica")).toBe("42501"); // triggers cannot be skipped by the app
    expect(await app("ALTER TABLE return_refund_parts DISABLE TRIGGER ALL")).toBe("42501");
    // The table owner (migrations), within the company's row-level security: an update is refused by the table itself,
    // and a delete of a transfer part that would leave the transfer unequal is refused at commit.
    const asOwner = async (sql: string) => {
      const c = await ownerPool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT set_config('app.org_id', $1, true)", [x.s.org.orgId]);
        await c.query(sql);
        await c.query("COMMIT");
        return "ok";
      } catch (e) {
        await c.query("ROLLBACK").catch(() => {});
        return (e as { code?: string }).code ?? "error";
      } finally { c.release(); }
    };
    expect(await asOwner("UPDATE bank_refund_transfers SET amount = 30000")).toBe("23514");
    expect(await asOwner("UPDATE return_refund_parts SET amount = 30000")).toBe("23514");
    expect(await asOwner("DELETE FROM return_refund_parts WHERE back_as = 'transfer'")).toBe("23514");
    expect(await state(x.s)).toEqual(before);
  });

  it("the honest path in one transaction, a failed one, and a direct extra part racing a real refund: only the real refund stays, and it balances", async () => {
    const x = await refunded("محل مسار سليم");
    // A real refund whose transaction then fails: nothing of it stays.
    const before = await state(x.s);
    expect(await code(own(x.s, async (tx, ctx) => { await refundReturn(tx, ctx, x.returnId, { amount: 10000, ...sent("PAID-100") }); throw Object.assign(new Error("boom"), { code: "boom" }); }))).toBe("boom");
    expect(await state(x.s)).toEqual(before);
    // A real refund and a direct extra part on it at the same moment.
    const [real, extra] = await Promise.all([
      code(refund(x.s, x.returnId, 10000, sent("PAID-100", "r5-real-0001"))),
      code(q(x.s.org.owner, x.s.org.orgId, ...part(x, 5000))), // aimed at the first refund's transfer of 200
    ]);
    expect([real, extra]).toEqual(["ok", "rejected"]);
    const t = await q<{ reference: string; transfer: number; parts: number }>(x.s.org.owner, x.s.org.orgId,
      "SELECT t.reference, t.amount::int AS transfer, (SELECT sum(amount)::int FROM return_refund_parts p WHERE p.refund_id = t.refund_id AND p.back_as = 'transfer') AS parts FROM bank_refund_transfers t ORDER BY t.created_at");
    expect(t).toEqual([{ reference: "PAID-200", transfer: 20000, parts: 20000 }, { reference: "PAID-100", transfer: 10000, parts: 10000 }]);
    expect(await books(x.s.org)).toMatchObject({ bank: 70000, owedBack: 20000 });
  });

  it("a correction's transfer obeys the same rule", async () => {
    const s = await shop("محل تصحيح متوازن");
    // 1000 on credit, collected by two transfers of 500: the correction gives 300 back from the newer one.
    const sale = await own(s, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, paidNow: 0, lines: [{ itemId: s.itemId, qty: 10 }] }));
    const invoiceId = sale.credit!.invoiceId;
    for (let i = 0; i < 2; i++) await own(s, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 50000, method: "transfer", allocations: [{ invoiceId, amount: 50000 }] }));
    const fix = await adjust(s, invoiceId, 30000, sent("ADJ-300"));
    // A part from the OTHER transfer payment: within what that payment brought in, so only the balance rule can refuse it.
    const pay = (await q<{ id: string }>(s.org.owner, s.org.orgId,
      "SELECT y.id FROM payments y WHERE y.invoice_id = $1 AND y.method = 'transfer' AND NOT EXISTS (SELECT 1 FROM invoice_adjustment_refunds f WHERE f.payment_id = y.id)", [invoiceId]))[0]!.id;
    const before = await state(s);
    expect(await code(q(s.org.owner, s.org.orgId,
      "INSERT INTO invoice_adjustment_refunds (org_id, branch_id, adjustment_id, payment_id, method, back_as, amount) VALUES (app_current_org(), $1, $2, $3, 'transfer', 'transfer', 10000)", [s.org.branchId, fix.id, pay]))).toBe("rejected");
    expect(await state(s)).toEqual(before);
    expect(await q(s.org.owner, s.org.orgId, "SELECT amount::int AS transfer FROM bank_refund_transfers")).toEqual([{ transfer: 30000 }]);
  });
});
