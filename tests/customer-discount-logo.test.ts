// ERP phase 2, slice F: a customer's fixed discount, and the shop's logo on its documents.
// The discount is the owner's price decision for one customer: it comes off every line of that
// customer's cashier sales from the customer's own record, whoever sells and whatever the request
// says; a sale keeps the rate it was made with. The logo is a small picture checked by its bytes.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { addOpeningStock, createItem } from "@/modules/inventory/service";
import { fixedDiscount, getReceipt, listRegisters, openSession, quoteSale, sell, setupPointOfSale } from "@/modules/pos/service";
import { createCustomer, listCustomers, setCustomerDiscount } from "@/modules/catalog/service";
import { addException } from "@/modules/orgs/exceptions";
import { companyLogo, setCompanyLogo } from "@/modules/orgs/service";
import { decideApproval, executeApproved, requestSaleApproval } from "@/modules/approvals/service";
import { approveReturn, createReturn, postReturn, returnableLines, submitReturn, updateReturnSettings } from "@/modules/returns/service";
import { trialBalance } from "@/modules/ledger/service";
import { setVatStatus } from "@/modules/tax/status";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg, recordReturnPolicyApproval, type TestOrg } from "./helpers";
import { setupTransaction } from "@/server/kernel/lock-order";

const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string; name?: string }) => e.code ?? e.name ?? "error");

async function shop(name: string, vat: "not_registered" | "registered" = "not_registered") {
  const org = await newOrg(name);
  await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, vat));
  const base = await as(org.owner, org.orgId, async (tx, ctx) => {
    setupTransaction(tx); // a fixture: two items and their opening stock at once
    const itemId = await createItem(tx, ctx, { name: "خلاط", salePrice: 100000, taxBp: 1400, refCost: 60000 });
    await addOpeningStock(tx, ctx, { itemId, qty: 50, unitCost: 60000 });
    const odd = await createItem(tx, ctx, { name: "مسمار", salePrice: 333, taxBp: 0, refCost: 100 }); // no tax on this one
    await addOpeningStock(tx, ctx, { itemId: odd, qty: 100, unitCost: 100 });
    const customerId = await createCustomer(tx, ctx, { name: "عميل دايم", phone: null });
    const reg = (await listRegisters(tx, ctx))[0] ?? null;
    const registerId = reg?.id ?? (await setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
    return { itemId, odd, customerId, sessionId: await openSession(tx, ctx, registerId, 0) };
  });
  const cashier = await addTeamMember(org, "receptionist", org.branchId); // sells; no right to give a discount
  return { org, ...base, cashier };
}
const revenue = async (org: TestOrg) => {
  const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
  expect(tb.reduce((a, r) => a + r.debit, 0)).toBe(tb.reduce((a, r) => a + r.credit, 0));
  const r = tb.find((x) => x.code === "4102")!;
  return r.credit - r.debit;
};

describe("a customer's fixed discount", () => {
  it("5% comes off the customer's sale whoever sells; the cashier needs no right for it and cannot skip it; other customers pay the full price", async () => {
    const s = await shop("محل خصم العميل");
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setCustomerDiscount(tx, ctx, s.customerId, 500));
    expect((await as(s.cashier, s.org.orgId, (tx, ctx) => listCustomers(tx, ctx))).find((c) => c.id === s.customerId)!.discountBp).toBe(500);
    const sale = await as(s.cashier, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] }));
    expect(sale).toMatchObject({ subtotal: 100000, discount: 5000, tax: 0, total: 95000 });
    expect(await revenue(s.org)).toBe(95000);
    expect(await q(s.org.owner, s.org.orgId, "SELECT customer_discount_bp, discount::text FROM pos_sales WHERE id = $1", [sale.id])).toEqual([{ customer_discount_bp: 500, discount: "5000" }]);
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getReceipt(tx, ctx, sale.id))).snapshot).toMatchObject({ discount: 5000, total: 95000, customerDiscountBp: 500 });
    // The request cannot remove it (a discount of 0 is the cashier's own part, not the customer's).
    const forged = await as(s.cashier, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1, discount: 0 }] }));
    expect(forged.total).toBe(95000);
    // …and cannot add to it without the right to give a discount.
    expect(await code(as(s.cashier, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1, discount: 1000 }] })))).toBe("forbidden");
    // No customer, or another customer: no discount.
    const plain = await as(s.cashier, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", lines: [{ itemId: s.itemId, qty: 1 }] }));
    expect(plain).toMatchObject({ discount: 0, total: 100000 });
    // The fixed discount is not the seller's price change: it is not logged as one.
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM audit_log WHERE action = 'pos.price_change'")).toEqual([{ n: 0 }]);
  });

  it("it adds to the seller's own discount, is rounded half up per line, is taxed after, and a sale keeps the rate it was made with", async () => {
    const s = await shop("محل خصم وضريبة", "registered");
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setCustomerDiscount(tx, ctx, s.customerId, 750)); // 7.5%
    expect([fixedDiscount(33300, 750), fixedDiscount(333, 750), fixedDiscount(100000, 0), fixedDiscount(100000, 10000)]).toEqual([2498, 25, 0, 100000]);
    const sale = await as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1, discount: 10000 }, { itemId: s.odd, qty: 100 }] }));
    // Line 1: 1000 − 100 (seller) − 75 (7.5%) = 825, tax 14% = 115.50. Line 2: 333 − 24.98 = 308.02, no tax (the item has none).
    expect(sale).toMatchObject({ subtotal: 133300, discount: 10000 + 7500 + 2498, tax: 11550, total: 133300 - 19998 + 11550 });
    const old = sale.total;
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setCustomerDiscount(tx, ctx, s.customerId, 1000));
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => getReceipt(tx, ctx, sale.id))).snapshot).toMatchObject({ total: old, customerDiscountBp: 750 }); // unchanged
    expect((await as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1 }] }))).discount).toBe(10000);
    // The two discounts together cannot exceed the line.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setCustomerDiscount(tx, ctx, s.customerId, 9000));
    expect(await code(as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "cash", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 1, discount: 20000 }] })))).toBe("invalid");
  });

  it("works with a sale on credit, an approval and a return: what is owed, what a manager reads and what comes back are all after the discount", async () => {
    const s = await shop("محل خصم وآجل");
    await recordReturnPolicyApproval(s.org.orgId);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setCustomerDiscount(tx, ctx, s.customerId, 500));
    const input = { sessionId: s.sessionId, method: "credit" as const, customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 2 }] };
    expect((await as(s.cashier, s.org.orgId, (tx, ctx) => quoteSale(tx, ctx, input))).total).toBe(190000);
    const asked = await as(s.cashier, s.org.orgId, (tx, ctx) => requestSaleApproval(tx, ctx, input));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => decideApproval(tx, ctx, asked.requestId, "approve"));
    const done = await as(s.cashier, s.org.orgId, (tx, ctx) => executeApproved(tx, ctx, asked.requestId));
    expect(done).toMatchObject({ kind: "sale", sale: { total: 190000, discount: 10000, credit: { due: 190000 } } });
    const saleId = done.kind === "sale" ? done.sale.id : "";
    const line = (await as(s.org.owner, s.org.orgId, (tx, ctx) => returnableLines(tx, ctx, "pos_sale", saleId))).lines[0]!.sourceLineId;
    const r = await as(s.org.owner, s.org.orgId, (tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: saleId, reason: "رجّع واحد", lines: [{ sourceLineId: line, qty: 1, condition: "sellable" }] }));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => submitReturn(tx, ctx, r.id));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => approveReturn(tx, ctx, r.id));
    expect(await as(s.org.owner, s.org.orgId, (tx, ctx) => postReturn(tx, ctx, r.id))).toMatchObject({ total: 95000, settled: 95000 }); // one unit at 950, off the debt
    // An approval is void if the customer's discount changed after it (the sale would come to another total).
    const again = await as(s.cashier, s.org.orgId, (tx, ctx) => requestSaleApproval(tx, ctx, input));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => decideApproval(tx, ctx, again.requestId, "approve"));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setCustomerDiscount(tx, ctx, s.customerId, 0));
    expect(await code(as(s.cashier, s.org.orgId, (tx, ctx) => executeApproved(tx, ctx, again.requestId)))).toBe("approval_stale");
  });

  it("is set only by whoever manages prices for the whole company, within 0 to 100%, with the old and new rate audited; another company cannot reach the customer", async () => {
    const s = await shop("محل صلاحية الخصم");
    const set = (u: User, orgId: string, bp: number) => as(u, orgId, (tx, ctx) => setCustomerDiscount(tx, ctx, s.customerId, bp));
    expect(await code(set(s.cashier, s.org.orgId, 500))).toBe("forbidden");
    const manager = await addTeamMember(s.org, "branch_manager", s.org.branchId); // no price.manage
    expect(await code(set(manager, s.org.orgId, 500))).toBe("forbidden");
    // price.manage in one branch only is not enough: a customer is the whole company's.
    const m = (await q<{ id: string }>(s.org.owner, s.org.orgId, "SELECT id FROM memberships WHERE user_id = $1", [manager.id]))[0]!.id;
    await as(s.org.owner, s.org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "price.manage", effect: "allow", branchId: s.org.branchId }));
    expect(await code(set(manager, s.org.orgId, 500))).toBe("forbidden");
    for (const bad of [-1, 10001, 2.5, Number.NaN]) expect(await code(set(s.org.owner, s.org.orgId, bad))).toBe("invalid");
    await set(s.org.owner, s.org.orgId, 500);
    await set(s.org.owner, s.org.orgId, 0);
    expect(await q(s.org.owner, s.org.orgId, "SELECT data FROM audit_log WHERE action = 'customer.discount' ORDER BY id")).toEqual([{ data: { from: 0, to: 500 } }, { data: { from: 500, to: 0 } }]);
    const other = await newOrg("شركة غريبة عن الخصم");
    expect(await code(set(other.owner, other.orgId, 500))).toBe("not_found");
  });
});

describe("the shop's logo", () => {
  const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  it("a small PNG, JPEG or WebP is kept; a file that is not what it says, an SVG, or a big one is refused; only the owner; never another company's", async () => {
    const org = await newOrg("محل اللوجو");
    const other = await newOrg("محل جنبه من غير لوجو");
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    expect(await as(org.owner, org.orgId, (tx) => companyLogo(tx))).toBeNull();
    await as(org.owner, org.orgId, (tx, ctx) => setCompanyLogo(tx, ctx, PNG));
    expect(await as(cashier, org.orgId, (tx) => companyLogo(tx))).toBe(PNG); // every member prints with it
    expect(await as(other.owner, other.orgId, (tx) => companyLogo(tx))).toBeNull();
    const b64 = (bytes: number[]) => Buffer.from(bytes).toString("base64");
    const tries: [string, string][] = [
      ["data:image/svg+xml;base64," + Buffer.from("<svg onload='alert(1)'/>").toString("base64"), "bad_logo"],
      ["data:image/png;base64," + b64([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), "bad_logo"],        // a JPEG wearing a PNG's name
      ["data:image/jpeg;base64," + Buffer.from("<script>alert(1)</script>").toString("base64"), "bad_logo"],
      ["data:text/html;base64," + Buffer.from("<b>x</b>").toString("base64"), "bad_logo"],
      ["https://example.com/logo.png", "bad_logo"],
      ["data:image/png;base64," + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(210 * 1024)]).toString("base64"), "logo_too_big"],
    ];
    for (const [logo, expected] of tries) expect([logo.slice(0, 40), await code(as(org.owner, org.orgId, (tx, ctx) => setCompanyLogo(tx, ctx, logo)))]).toEqual([logo.slice(0, 40), expected]);
    expect(await as(org.owner, org.orgId, (tx) => companyLogo(tx))).toBe(PNG); // unchanged by the refused ones
    expect(await code(as(cashier, org.orgId, (tx, ctx) => setCompanyLogo(tx, ctx, PNG)))).toBe("forbidden");
    expect(await code(as(cashier, org.orgId, (tx, ctx) => setCompanyLogo(tx, ctx, null)))).toBe("forbidden");
    // The audit record says a logo was set, without carrying the picture.
    const log = await q<{ data: Record<string, unknown> }>(org.owner, org.orgId, "SELECT data FROM audit_log WHERE action = 'org.logo'");
    expect(log).toEqual([{ data: { type: "image/png", bytes: 70 } }]);
    await as(org.owner, org.orgId, (tx, ctx) => setCompanyLogo(tx, ctx, null));
    expect(await as(org.owner, org.orgId, (tx) => companyLogo(tx))).toBeNull();
    // The table itself refuses anything that is not a small picture.
    expect(await code(q(org.owner, org.orgId, "UPDATE organizations SET logo = 'javascript:alert(1)' WHERE id = app_current_org()"))).toBe("rejected");
  });
});

describe("a document keeps the logo it was issued with (independent review, finding 5)", () => {
  const A = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const B = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

  it("a receipt, an invoice, a credit note and a collection receipt issued under logo A still show A after the owner changes it to B or removes it", async () => {
    const { documentBrand } = await import("@/server/kernel/document");
    const returns = await import("@/modules/returns/service");
    const { recordReturnPolicyApproval } = await import("./helpers");
    const { recordReceipt } = await import("@/modules/collections/service");
    const s = await shop("محل هوية المستند");
    await recordReturnPolicyApproval(s.org.orgId);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => returns.updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
    const brand = (kind: "pos_sale" | "invoice" | "return" | "receipt", id: string) => as(s.org.owner, s.org.orgId, (tx) => documentBrand(tx, kind, id));
    const sellOnCredit = () => as(s.org.owner, s.org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: s.sessionId, method: "credit", customerId: s.customerId, lines: [{ itemId: s.itemId, qty: 2 }] }));
    const returnOne = async (saleId: string) => {
      const line = (await as(s.org.owner, s.org.orgId, (tx, ctx) => returns.returnableLines(tx, ctx, "pos_sale", saleId))).lines[0]!.sourceLineId;
      const r = await as(s.org.owner, s.org.orgId, (tx, ctx) => returns.createReturn(tx, ctx, { kind: "pos_sale", sourceId: saleId, reason: "مرتجع للهوية", lines: [{ sourceLineId: line, qty: 1, condition: "sellable" }] }));
      await as(s.org.owner, s.org.orgId, (tx, ctx) => returns.submitReturn(tx, ctx, r.id));
      await as(s.org.owner, s.org.orgId, (tx, ctx) => returns.approveReturn(tx, ctx, r.id));
      return r.id;
    };
    const collect = (invoiceId: string) => as(s.org.owner, s.org.orgId, (tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customerId, amount: 1000, method: "cash", allocations: [{ invoiceId, amount: 1000 }] }));

    // Issued with no logo at all: that is what they keep.
    const bare = await sellOnCredit();
    // Under logo A: a sale with its invoice, a collection, and a return drafted (not issued yet).
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setCompanyLogo(tx, ctx, A));
    const first = await sellOnCredit();
    const firstReceipt = await collect(first.credit!.invoiceId);
    const draftedUnderA = await returnOne(first.id);
    const postedUnderA = await returnOne(first.id);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => returns.postReturn(tx, ctx, postedUnderA));
    // The owner changes the logo to B.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setCompanyLogo(tx, ctx, B));
    await as(s.org.owner, s.org.orgId, (tx, ctx) => returns.postReturn(tx, ctx, draftedUnderA)); // its note is issued now, under B
    const second = await sellOnCredit();

    const asA = { logo: A, asIssued: true }, asB = { logo: B, asIssued: true }, none = { logo: null, asIssued: true };
    expect(await brand("pos_sale", first.id)).toEqual(asA);
    expect(await brand("invoice", first.credit!.invoiceId)).toEqual(asA);
    expect(await brand("receipt", firstReceipt.id)).toEqual(asA);
    expect(await brand("return", postedUnderA)).toEqual(asA);
    expect(await brand("return", draftedUnderA)).toEqual(asB); // a credit note carries the logo of the day it was issued
    expect(await brand("pos_sale", second.id)).toEqual(asB);
    expect(await brand("pos_sale", bare.id)).toEqual(none);
    expect(await brand("invoice", bare.credit!.invoiceId)).toEqual(none);
    // The logo is removed, then A is used again: old documents do not move, and A is one version, not two.
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setCompanyLogo(tx, ctx, null));
    expect(await brand("pos_sale", first.id)).toEqual(asA);
    expect(await brand("pos_sale", second.id)).toEqual(asB);
    const third = await sellOnCredit();
    expect(await brand("pos_sale", third.id)).toEqual(none);
    await as(s.org.owner, s.org.orgId, (tx, ctx) => setCompanyLogo(tx, ctx, A));
    expect(await q(s.org.owner, s.org.orgId, "SELECT count(*)::int AS n FROM company_logos")).toEqual([{ n: 2 }]);
    // The stamp is the database's: a document's identity cannot be rewritten, and a kept version cannot be edited or removed.
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE invoices SET logo_id = NULL WHERE id = $1", [first.credit!.invoiceId]))).toBe("rejected");
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE invoices SET identity_kept = false WHERE id = $1", [first.credit!.invoiceId]))).toBe("rejected");
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE return_documents SET logo_id = NULL WHERE id = $1", [postedUnderA]))).toBe("rejected");
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE company_logos SET logo = $1", [B]))).toBe("42501");
    expect(await code(q(s.org.owner, s.org.orgId, "DELETE FROM company_logos"))).toBe("42501");
    expect(await code(q(s.org.owner, s.org.orgId, "UPDATE pos_sales SET logo_id = NULL WHERE id = $1", [first.id]))).toBe("42501");
    // The accounting of the old documents was not touched by any of this.
    expect(await q(s.org.owner, s.org.orgId, "SELECT total::text FROM pos_sales WHERE id = $1", [first.id])).toEqual([{ total: String(first.total) }]);
    // Another company sees none of these versions.
    const other = await newOrg("شركة غريبة عن اللوجو");
    expect(await q(other.owner, other.orgId, "SELECT count(*)::int AS n FROM company_logos")).toEqual([{ n: 0 }]);
    expect(await as(other.owner, other.orgId, (tx) => documentBrand(tx, "pos_sale", first.id))).toEqual({ logo: null, asIssued: false });
  });
});
