// Returns: from the cashier, from an invoiced order, and to a supplier.
// Partial, full and repeated returns; two at the same moment; approval
// separate from posting and from the refund; posting off until the policy
// is approved; balanced reversing entries; branch and company isolation.
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ownerPool, recordReturnPolicyApproval } from "./helpers";
import { createShop, EGP, poLines, runAs, type Shop } from "../scripts/electrical-shop/shop";
import { AppError } from "@/server/kernel/errors";
import { createItem, inventoryValue, stockLevels } from "@/modules/inventory/service";
import { approvePurchaseOrder, createPurchaseOrder, createVendorBill, receivePurchaseOrder } from "@/modules/purchasing/service";
import { closeSession, openSession, sell } from "@/modules/pos/service";
import { confirmSalesOrder, createQuote, deliverSalesOrder, invoiceSalesOrder } from "@/modules/sales/service";
import { reverseReceipt } from "@/modules/collections/reversal";
import { recordReceipt } from "@/modules/collections/service";
import { trialBalance } from "@/modules/ledger/service";
import { getInvoiceDocument, recordPayment } from "@/modules/billing/service";
import {
  approveReturn, cancelReturn, createReturn, getReturn, listReturns, postReturn, refundReturn, rejectReturn, returnableLines,
  setLineCondition, submitReturn, updateReturnSettings,
} from "@/modules/returns/service";

const code = async (p: Promise<unknown>) => {
  try { await p; return "ok"; } catch (e) { return e instanceof AppError ? e.code : (e as Error).message; }
};

async function shop(): Promise<Shop> {
  const tag = randomUUID().slice(0, 8);
  return createShop({ ownerEmail: `ret-${tag}@example.com`, ownerName: "مالك", ownerPassword: `Pw-${tag}-long`, teamDomain: `ret-${tag}.example.com` });
}

async function buy(s: Shop, itemId: string, qty: number, unitCost: number, opts: { bill?: string } = {}) {
  const owner = runAs(s.owner.id, s.orgId);
  const po = await owner((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: s.suppliers.nour, warehouseId: s.whA, lines: [{ itemId, qty, unitCost }] }));
  await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, po.id));
  const l = await poLines(owner, po.id);
  await owner((tx, ctx) => receivePurchaseOrder(tx, ctx, po.id, { lines: [{ lineId: l.get(itemId)!, qty }] }));
  if (opts.bill) await owner((tx, ctx) => createVendorBill(tx, ctx, po.id, { supplierRef: opts.bill! }));
  return { po, lineId: l.get(itemId)! };
}

async function books(s: Shop) {
  const owner = runAs(s.owner.id, s.orgId);
  const tb = await owner((tx, ctx) => trialBalance(tx, ctx));
  const net = (c: string) => { const r = tb.find((x) => x.code === c); return r ? r.debit - r.credit : 0; };
  return {
    balanced: tb.reduce((a, r) => a + r.debit, 0) === tb.reduce((a, r) => a + r.credit, 0),
    net, stockValue: await owner((tx, ctx) => inventoryValue(tx, ctx)),
  };
}

const enablePosting = async (s: Shop, refundNeedsSecondPerson = true) => {
  await recordReturnPolicyApproval(s.orgId);
  return runAs(s.owner.id, s.orgId)((tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson }));
};

/** A cashier sale of 4 lamps at 85 with 10 off the line, paid cash. */
async function lampSale(s: Shop) {
  await buy(s, s.items.led18, 10, EGP(50));
  const cashier = runAs(s.team.cashierA.id, s.orgId);
  const sid = await cashier((tx, ctx) => openSession(tx, ctx, s.registerA, 0));
  const sale = await runAs(s.owner.id, s.orgId)((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", customerId: s.customers.contractor, lines: [{ itemId: s.items.led18, qty: 4, discount: EGP(10) }] }));
  const lines = await cashier((tx, ctx) => returnableLines(tx, ctx, "pos_sale", sale.id));
  return { sale, sid, lineId: lines.lines[0]!.sourceLineId, cashier };
}

describe("cashier returns", () => {
  it("goes draft → review → approved, but does not post while the return policy is not approved", async () => {
    const s = await shop();
    const { sale, lineId, cashier } = await lampSale(s);
    const owner = runAs(s.owner.id, s.orgId);
    const r = await cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "العميل غيّر رأيه", lines: [{ sourceLineId: lineId, qty: 1, condition: "sellable" }] }));
    // A quarter of the line: (4 × 85 − 10) / 4 = 82.50, and its tax.
    expect(r.total).toBe(EGP(82.5) + Math.round(EGP(82.5) * 0.14));
    expect(await code(cashier((tx, ctx) => approveReturn(tx, ctx, r.id)))).toBe("forbidden");
    await cashier((tx, ctx) => submitReturn(tx, ctx, r.id));
    await owner((tx, ctx) => approveReturn(tx, ctx, r.id));
    const before = await books(s);
    expect(await code(owner((tx, ctx) => postReturn(tx, ctx, r.id)))).toBe("posting_disabled");
    expect(await code(owner((tx, ctx) => refundReturn(tx, ctx, r.id, { amount: 100, method: "cash" })))).toBe("bad_transition");
    const after = await books(s);
    expect(after.net("1301")).toBe(before.net("1301"));
    expect(after.net("4103")).toBe(0);
    expect((await owner((tx, ctx) => getReturn(tx, ctx, r.id))).status).toBe("approved");
  });

  it("partial then full return: stock, credit notes, reversing entries and the refund balance; a third return is refused", async () => {
    const s = await shop();
    await enablePosting(s);
    const { sale, lineId, cashier, sid } = await lampSale(s);
    const owner = runAs(s.owner.id, s.orgId);
    const admin = runAs(s.team.admin.id, s.orgId);
    const stockBefore = (await owner((tx, ctx) => stockLevels(tx, ctx))).find((l) => l.itemId === s.items.led18)!;

    const one = await cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "لمبة واحدة زيادة", lines: [{ sourceLineId: lineId, qty: 1, condition: "sellable" }] }));
    await cashier((tx, ctx) => submitReturn(tx, ctx, one.id));
    await owner((tx, ctx) => approveReturn(tx, ctx, one.id));
    const p1 = await owner((tx, ctx) => postReturn(tx, ctx, one.id));
    expect(p1.noteNumber).toMatch(/^CN-\d{4}-\d{6}$/);
    expect(p1.cost).toBe(EGP(50));

    const three = await cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "الباقي بايظ", lines: [{ sourceLineId: lineId, qty: 3, condition: "inspect" }] }));
    expect(await code(cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "تاني", lines: [{ sourceLineId: lineId, qty: 1, condition: "sellable" }] })))).toBe("over_return");
    await cashier((tx, ctx) => submitReturn(tx, ctx, three.id));
    await owner((tx, ctx) => approveReturn(tx, ctx, three.id));
    expect(await code(owner((tx, ctx) => postReturn(tx, ctx, three.id)))).toBe("needs_inspection");
    const d3 = await owner((tx, ctx) => getReturn(tx, ctx, three.id));
    await owner((tx, ctx) => setLineCondition(tx, ctx, three.id, d3.lines[0]!.id, "damaged"));
    const p3 = await owner((tx, ctx) => postReturn(tx, ctx, three.id));

    // Both notes together give back the whole sale, to the piaster.
    expect(p1.total + p3.total).toBe(sale.total);
    const stockAfter = (await owner((tx, ctx) => stockLevels(tx, ctx))).find((l) => l.itemId === s.items.led18)!;
    expect(stockAfter.qty).toBe(stockBefore.qty + 1); // damaged ones do not go back on the shelf
    const b = await books(s);
    expect(b.balanced).toBe(true);
    expect(b.net("1301")).toBe(b.stockValue);
    expect(b.net("4103")).toBe(sale.subtotal - sale.discount);
    expect(b.net("2201")).toBe(0); // the VAT of the sale is fully reversed
    expect(b.net("2103")).toBe(-sale.total);
    expect(b.net("5110")).toBe(EGP(150));
    expect(b.net("5102")).toBe(0);

    // The approver cannot pay; someone else with return.refund pays, from the open drawer.
    expect(await code(owner((tx, ctx) => refundReturn(tx, ctx, one.id, { amount: p1.total, method: "cash" })))).toBe("same_person");
    expect(await code(cashier((tx, ctx) => refundReturn(tx, ctx, one.id, { amount: p1.total, method: "cash" })))).toBe("forbidden");
    await admin((tx, ctx) => refundReturn(tx, ctx, one.id, { amount: p1.total, method: "cash" }));
    expect(await code(admin((tx, ctx) => refundReturn(tx, ctx, one.id, { amount: 1, method: "cash" })))).toBe("invalid");
    const closed = await cashier((tx, ctx) => closeSession(tx, ctx, sid, sale.total - p1.total));
    expect(closed.difference).toBe(0);

    // A posted return never changes.
    expect(await code(owner(async (tx) => tx.query("UPDATE return_documents SET total = 0, subtotal = 0, tax = 0 WHERE id = $1", [one.id])))).toBe("rejected");
    expect(await code(owner(async (tx) => tx.query("UPDATE return_lines SET qty = 2 WHERE return_id = $1", [one.id])))).toBe("rejected");
    const doc = await owner((tx, ctx) => getReturn(tx, ctx, one.id));
    expect(doc.snapshot).toMatchObject({ kind: "credit_note", number: p1.noteNumber, source: sale.number, sourceLabel: "إيصال بيع" });
    expect(doc.refunded).toBe(p1.total);
  });

  it("two returns of the last units at the same moment: only one is accepted", async () => {
    const s = await shop();
    const { sale, lineId, cashier } = await lampSale(s);
    const mgr = runAs(s.team.managerA.id, s.orgId);
    const tries = await Promise.all([
      code(cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "مرتجع 1", lines: [{ sourceLineId: lineId, qty: 3, condition: "sellable" }] }))),
      code(mgr((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "مرتجع 2", lines: [{ sourceLineId: lineId, qty: 3, condition: "sellable" }] }))),
    ]);
    expect(tries.sort()).toEqual(["ok", "over_return"]);
    // The same request sent twice with one key is recorded once; other content under that key is refused.
    const key = randomUUID();
    const a = await cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "مكرر", lines: [{ sourceLineId: lineId, qty: 1, condition: "sellable" }], idempotencyKey: key }));
    const b = await cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "مكرر", lines: [{ sourceLineId: lineId, qty: 1, condition: "sellable" }], idempotencyKey: key }));
    expect(b.id).toBe(a.id);
    expect(await code(cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "مختلف", lines: [{ sourceLineId: lineId, qty: 1, condition: "sellable" }], idempotencyKey: key })))).toBe("idempotency_conflict");
    // Cancelling or rejecting frees the quantity again.
    await cashier((tx, ctx) => cancelReturn(tx, ctx, a.id));
    const c = await cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "بعد الإلغاء", lines: [{ sourceLineId: lineId, qty: 1, condition: "sellable" }] }));
    await cashier((tx, ctx) => submitReturn(tx, ctx, c.id));
    expect(await code(runAs(s.owner.id, s.orgId)((tx, ctx) => rejectReturn(tx, ctx, c.id, "")))).toBe("reject_reason");
    await runAs(s.owner.id, s.orgId)((tx, ctx) => rejectReturn(tx, ctx, c.id, "مش من المحل"));
    expect((await cashier((tx, ctx) => returnableLines(tx, ctx, "pos_sale", sale.id))).lines[0]!.returnable).toBe(1);
  });

  it("other branches and other companies cannot see or touch the return", async () => {
    const s = await shop();
    const { sale, lineId, cashier } = await lampSale(s);
    const r = await cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "تجربة", lines: [{ sourceLineId: lineId, qty: 1, condition: "sellable" }] }));
    const mgrB = runAs(s.team.managerB.id, s.orgId);
    expect(await code(mgrB((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "من فرع تاني", lines: [{ sourceLineId: lineId, qty: 1, condition: "sellable" }] })))).toBe("forbidden");
    expect(await code(mgrB((tx, ctx) => getReturn(tx, ctx, r.id)))).toBe("forbidden");
    expect((await mgrB((tx, ctx) => listReturns(tx, ctx))).some((x) => x.id === r.id)).toBe(false);
    expect((await cashier((tx, ctx) => listReturns(tx, ctx))).some((x) => x.id === r.id)).toBe(true);
    const other = await shop();
    const intruder = runAs(other.owner.id, other.orgId);
    expect(await code(intruder((tx, ctx) => getReturn(tx, ctx, r.id)))).toBe("not_found");
    expect(await code(intruder((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "سرقة", lines: [{ sourceLineId: lineId, qty: 1 }] })))).toBe("not_found");
    // Turning posting on in one company does not turn it on in another, and a branch manager cannot turn it on.
    await recordReturnPolicyApproval(other.orgId);
    await intruder((tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
    expect(await code(runAs(s.team.managerA.id, s.orgId)((tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false })))).toBe("forbidden");
    await cashier((tx, ctx) => submitReturn(tx, ctx, r.id));
    await runAs(s.owner.id, s.orgId)((tx, ctx) => approveReturn(tx, ctx, r.id));
    expect(await code(runAs(s.owner.id, s.orgId)((tx, ctx) => postReturn(tx, ctx, r.id)))).toBe("posting_disabled");
  });

  it("refuses a return after the window when a window is set", async () => {
    const s = await shop();
    const { sale, lineId, cashier } = await lampSale(s);
    await runAs(s.owner.id, s.orgId)((tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: false, windowDays: 2, refundNeedsSecondPerson: true }));
    expect(await code(cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "النهارده", lines: [{ sourceLineId: lineId, qty: 1, condition: "sellable" }] })))).toBe("ok");
    // The same sale, three days old.
    const c = await ownerPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.org_id', $1, true)", [s.orgId]);
      await c.query("UPDATE pos_sales SET created_at = now() - interval '3 days' WHERE id = $1", [sale.id]);
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    expect(await code(cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: sale.id, reason: "متأخر", lines: [{ sourceLineId: lineId, qty: 1, condition: "sellable" }] })))).toBe("return_window");
  });
});

describe("returns of an invoiced order and fractions", () => {
  it("returns 1.5 m of 2.5 m of cable from an invoice, at the original price and cost", async () => {
    const s = await shop();
    await enablePosting(s, false);
    const owner = runAs(s.owner.id, s.orgId);
    const cable = await owner((tx, ctx) => createItem(tx, ctx, { name: "سلك بالمتر", unit: "متر", salePrice: 1250, qtyDecimals: 1 }));
    await buy(s, cable, 20, 800);
    const mgr = runAs(s.team.managerA.id, s.orgId);
    const so = await mgr((tx, ctx) => createQuote(tx, ctx, { customerId: s.customers.contractor, warehouseId: s.whA, lines: [{ itemId: cable, qty: 2.5 }] }));
    // Before the order is invoiced, it cannot be returned.
    expect(await code(mgr((tx, ctx) => returnableLines(tx, ctx, "sales_order", so.id)))).toBe("not_returnable");
    await mgr((tx, ctx) => confirmSalesOrder(tx, ctx, so.id));
    await mgr((tx, ctx) => deliverSalesOrder(tx, ctx, so.id));
    const inv = await mgr((tx, ctx) => invoiceSalesOrder(tx, ctx, so.id));
    // A price change later does not change what comes back.
    const lines = await mgr((tx, ctx) => returnableLines(tx, ctx, "sales_order", so.id));
    expect(lines.number).toBe(inv.number);
    expect(await code(mgr((tx, ctx) => createReturn(tx, ctx, { kind: "sales_order", sourceId: so.id, reason: "زيادة", lines: [{ sourceLineId: lines.lines[0]!.sourceLineId, qty: 1.25, condition: "sellable" }] })))).toBe("bad_quantity");
    const r = await mgr((tx, ctx) => createReturn(tx, ctx, { kind: "sales_order", sourceId: so.id, reason: "زيادة عن الشغل", lines: [{ sourceLineId: lines.lines[0]!.sourceLineId, qty: 1.5, condition: "sellable" }] }));
    await mgr((tx, ctx) => submitReturn(tx, ctx, r.id));
    await owner((tx, ctx) => approveReturn(tx, ctx, r.id));
    const p = await owner((tx, ctx) => postReturn(tx, ctx, r.id));
    expect(p.total).toBe(1875 + 263); // 1.5 × 12.50, and 14% rounded half up from the line's own tax share
    expect(p.cost).toBe(1200);
    expect((await owner((tx, ctx) => stockLevels(tx, ctx))).find((l) => l.itemId === cable)!.qty).toBe(19);
    // The invoice was never paid, so the return takes its value off what the customer owes and
    // nothing is paid back (ERP phase 2, slice E; before it, the unpaid amount was "refunded").
    expect(p.settled).toBe(p.total);
    expect(await code(owner((tx, ctx) => refundReturn(tx, ctx, r.id, { amount: p.total, method: "transfer" })))).toBe("invalid");
    expect((await owner((tx, ctx) => getInvoiceDocument(tx, ctx, inv.id))).paid).toBe(p.total);
    const b = await books(s);
    expect(b.balanced).toBe(true);
    expect(b.net("1301")).toBe(b.stockValue);
    expect(b.net("2103")).toBe(0);
    const doc = await owner((tx, ctx) => getReturn(tx, ctx, r.id));
    expect(doc.snapshot?.lines[0]).toMatchObject({ qty: 1.5, unit: "متر", unitPrice: 1250 });
    expect(doc.snapshot).toMatchObject({ source: inv.number, sourceLabel: "فاتورة" });
  });
});

describe("the refund of an invoiced order's return follows how the invoice was paid", () => {
  it("paid by transfer: goes back by a transfer the person confirms with its reference; paid in cash outside a till: not from any drawer; never a free choice", async () => {
    const s = await shop();
    await enablePosting(s, false);
    const owner = runAs(s.owner.id, s.orgId);
    const mgr = runAs(s.team.managerA.id, s.orgId);
    const cable = await owner((tx, ctx) => createItem(tx, ctx, { name: "سلك للرد", unit: "متر", salePrice: 1000, qtyDecimals: 1 }));
    await buy(s, cable, 40, 800);
    const order = async (method: "transfer" | "cash") => {
      const so = await mgr((tx, ctx) => createQuote(tx, ctx, { customerId: s.customers.contractor, warehouseId: s.whA, lines: [{ itemId: cable, qty: 10 }] }));
      await mgr((tx, ctx) => confirmSalesOrder(tx, ctx, so.id));
      await mgr((tx, ctx) => deliverSalesOrder(tx, ctx, so.id));
      const inv = await mgr((tx, ctx) => invoiceSalesOrder(tx, ctx, so.id));
      await owner((tx, ctx) => recordPayment(tx, ctx, { invoiceId: inv.id, amount: inv.total, method }));
      const line = (await mgr((tx, ctx) => returnableLines(tx, ctx, "sales_order", so.id))).lines[0]!.sourceLineId;
      const r = await mgr((tx, ctx) => createReturn(tx, ctx, { kind: "sales_order", sourceId: so.id, reason: "رجّع الطلب", lines: [{ sourceLineId: line, qty: 10, condition: "sellable" }] }));
      await mgr((tx, ctx) => submitReturn(tx, ctx, r.id));
      await owner((tx, ctx) => approveReturn(tx, ctx, r.id));
      const p = await owner((tx, ctx) => postReturn(tx, ctx, r.id));
      expect(p).toMatchObject({ total: inv.total, settled: 0 }); // paid in full: all of it is owed back
      return { id: r.id, total: p.total };
    };
    const byTransfer = await order("transfer");
    const before = await books(s);
    expect(await code(owner((tx, ctx) => refundReturn(tx, ctx, byTransfer.id, { amount: byTransfer.total, method: "cash" })))).toBe("refund_back_original_only");
    expect(await code(owner((tx, ctx) => refundReturn(tx, ctx, byTransfer.id, { amount: byTransfer.total })))).toBe("refund_transfer_unconfirmed");
    expect(await code(owner((tx, ctx) => refundReturn(tx, ctx, byTransfer.id, { amount: byTransfer.total, transferSent: true })))).toBe("refund_transfer_unconfirmed");
    expect((await books(s)).net("1102")).toBe(before.net("1102"));
    expect((await books(s)).net("2103")).toBe(before.net("2103"));
    await owner((tx, ctx) => refundReturn(tx, ctx, byTransfer.id, { amount: byTransfer.total, transferSent: true, transferRef: "TRX-9001" }));
    const after = await books(s);
    expect(after.balanced).toBe(true);
    expect(after.net("1102")).toBe(before.net("1102") - byTransfer.total);
    expect(after.net("1101")).toBe(before.net("1101")); // no cash moved
    expect(after.net("2103")).toBe(before.net("2103") + byTransfer.total); // the liability is cleared (credit-normal account)
    // Paid in cash at the office: there is no drawer it came into, and it does not become a transfer.
    const byCash = await order("cash");
    const mid = await books(s);
    expect(await code(owner((tx, ctx) => refundReturn(tx, ctx, byCash.id, { amount: byCash.total })))).toBe("refund_back_no_till");
    expect(await code(owner((tx, ctx) => refundReturn(tx, ctx, byCash.id, { amount: byCash.total, method: "transfer", transferSent: true, transferRef: "TRX-9002" })))).toBe("refund_back_original_only");
    const end = await books(s);
    expect([end.net("1101"), end.net("1102"), end.net("2103")]).toEqual([mid.net("1101"), mid.net("1102"), mid.net("2103")]);
  });
});

describe("a receipt on an invoiced order is not reversed once money is owed back on that invoice (review of e43cdb3)", () => {
  it("the order's return owes the customer money because the receipt paid the invoice: the receipt is not reversed, by the service or straight in the tables", async () => {
    const s = await shop();
    await enablePosting(s, false);
    const owner = runAs(s.owner.id, s.orgId);
    const mgr = runAs(s.team.managerA.id, s.orgId);
    const cable = await owner((tx, ctx) => createItem(tx, ctx, { name: "سلك للعكس", unit: "متر", salePrice: 1000, qtyDecimals: 1 }));
    await buy(s, cable, 40, 800);
    const so = await mgr((tx, ctx) => createQuote(tx, ctx, { customerId: s.customers.contractor, warehouseId: s.whA, lines: [{ itemId: cable, qty: 10 }] }));
    await mgr((tx, ctx) => confirmSalesOrder(tx, ctx, so.id));
    await mgr((tx, ctx) => deliverSalesOrder(tx, ctx, so.id));
    const inv = await mgr((tx, ctx) => invoiceSalesOrder(tx, ctx, so.id));
    const receipt = await owner((tx, ctx) => recordReceipt(tx, ctx, { customerId: s.customers.contractor, amount: inv.total, method: "transfer", allocations: [{ invoiceId: inv.id, amount: inv.total }] }));
    const line = (await mgr((tx, ctx) => returnableLines(tx, ctx, "sales_order", so.id))).lines[0]!.sourceLineId;
    const r = await mgr((tx, ctx) => createReturn(tx, ctx, { kind: "sales_order", sourceId: so.id, reason: "رجّع جزء", lines: [{ sourceLineId: line, qty: 4, condition: "sellable" }] }));
    await mgr((tx, ctx) => submitReturn(tx, ctx, r.id));
    await owner((tx, ctx) => approveReturn(tx, ctx, r.id));
    const p = await owner((tx, ctx) => postReturn(tx, ctx, r.id));
    expect(p.settled).toBe(0); // paid in full by the receipt: all of it is owed back
    const before = await books(s);
    // e43cdb3 looked for returns of a cashier sale only (pos_sale_id): an order's return did not count.
    expect(await code(owner((tx, ctx) => reverseReceipt(tx, ctx, { receiptId: receipt.id, reason: "اتسجّل على العميل بالغلط" })))).toBe("reversal_needs_review");
    expect(await code(owner(async (tx) => { await tx.query(`WITH v AS (
        INSERT INTO receipt_reversals (org_id, branch_id, receipt_id, number, reason, amount, credit_taken_back, journal_entry_id, created_by)
        SELECT org_id, branch_id, id, 'REV-Z', 'مباشر', amount, credit_kept, journal_entry_id, $2 FROM receipts WHERE id = $1 RETURNING id)
      UPDATE payments SET reversal_id = (SELECT id FROM v) WHERE receipt_id = $1`, [receipt.id, s.owner.id]); }))).toBe("rejected");
    const after = await books(s);
    expect([after.net("1102"), after.net("1201"), after.net("2103")]).toEqual([before.net("1102"), before.net("1201"), before.net("2103")]);
  });
});

describe("supplier returns", () => {
  it("sends back billed goods: stock out at average cost, the supplier owes the purchase price, the books balance", async () => {
    const s = await shop();
    await enablePosting(s, false);
    await buy(s, s.items.switch1, 10, EGP(20), { bill: "SW-1" });
    const second = await buy(s, s.items.switch1, 10, EGP(30), { bill: "SW-2" });
    const owner = runAs(s.owner.id, s.orgId);
    const mgr = runAs(s.team.managerA.id, s.orgId);
    // Average cost is now 25; the second order was bought at 30.
    const lines = await mgr((tx, ctx) => returnableLines(tx, ctx, "supplier", second.po.id));
    expect(lines.lines[0]!.returnable).toBe(10);
    expect(await code(mgr((tx, ctx) => createReturn(tx, ctx, { kind: "supplier", sourceId: second.po.id, reason: "عيب صناعة", lines: [{ sourceLineId: second.lineId, qty: 11 }] })))).toBe("over_return");
    const r = await mgr((tx, ctx) => createReturn(tx, ctx, { kind: "supplier", sourceId: second.po.id, reason: "عيب صناعة", lines: [{ sourceLineId: second.lineId, qty: 4 }] }));
    await mgr((tx, ctx) => submitReturn(tx, ctx, r.id));
    await owner((tx, ctx) => approveReturn(tx, ctx, r.id));
    const p = await owner((tx, ctx) => postReturn(tx, ctx, r.id));
    expect(p.noteNumber).toMatch(/^DN-/);
    expect(p.total).toBe(EGP(120) + Math.round(EGP(120) * 0.14));
    expect(p.cost).toBe(EGP(100));
    await owner((tx, ctx) => refundReturn(tx, ctx, r.id, { amount: p.total, method: "cash" }));
    const b = await books(s);
    expect(b.balanced).toBe(true);
    expect(b.net("1301")).toBe(b.stockValue);
    expect(b.net("5111")).toBe(-EGP(20)); // bought at 30, left at an average of 25
    expect((await owner((tx, ctx) => stockLevels(tx, ctx))).find((l) => l.itemId === s.items.switch1)!.qty).toBe(16);
    // A purchase order that was received but not billed has nothing to send back on a debit note yet.
    const unbilled = await buy(s, s.items.switch2, 3, EGP(40));
    expect((await mgr((tx, ctx) => returnableLines(tx, ctx, "supplier", unbilled.po.id))).lines).toEqual([]);
  });
});
