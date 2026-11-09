// Item prices with a history, and receipts and invoices that keep what was
// printed on them when they were issued.
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ownerPool } from "./helpers";
import { createShop, EGP, poLines, runAs, type Shop } from "../scripts/electrical-shop/shop";
import { AppError } from "@/server/kernel/errors";
import { changeItemPrice, itemPriceHistory, createItem } from "@/modules/inventory/service";
import { approvePurchaseOrder, createPurchaseOrder, receivePurchaseOrder } from "@/modules/purchasing/service";
import { getReceipt, openSession, recentSales, sell } from "@/modules/pos/service";
import { confirmSalesOrder, createQuote, deliverSalesOrder, invoiceSalesOrder } from "@/modules/sales/service";
import { getInvoiceDocument, recordPayment } from "@/modules/billing/service";
import { addException } from "@/modules/orgs/exceptions";

const code = async (p: Promise<unknown>) => {
  try { await p; return "ok"; } catch (e) { return e instanceof AppError ? e.code : (e as Error).message; }
};

async function shop(): Promise<Shop> {
  const tag = randomUUID().slice(0, 8);
  return createShop({ ownerEmail: `doc-${tag}@example.com`, ownerName: "مالك", ownerPassword: `Pw-${tag}-long`, teamDomain: `doc-${tag}.example.com` });
}

async function stock(s: Shop, itemId: string, qty: number, wh = s.whA) {
  const owner = runAs(s.owner.id, s.orgId);
  const po = await owner((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: s.suppliers.nour, warehouseId: wh, lines: [{ itemId, qty, unitCost: EGP(10) }] }));
  await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, po.id));
  const l = await poLines(owner, po.id);
  await owner((tx, ctx) => receivePurchaseOrder(tx, ctx, po.id, { lines: [{ lineId: l.get(itemId)!, qty }] }));
}

/** Runs SQL as the table owner inside one company (to simulate old data). */
async function asTableOwner(orgId: string, sql: string, params: unknown[]) {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
    const r = await c.query(sql, params);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

describe("item price changes", () => {
  it("only someone with price.manage changes a price, with a reason, and every change is kept", async () => {
    const s = await shop();
    const owner = runAs(s.owner.id, s.orgId);
    const mgrA = runAs(s.team.managerA.id, s.orgId);
    const cashier = runAs(s.team.cashierA.id, s.orgId);
    const admin = runAs(s.team.admin.id, s.orgId);

    expect(await code(mgrA((tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.items.led9, newPrice: EGP(50), reason: "زيادة المورد" })))).toBe("forbidden");
    expect(await code(cashier((tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.items.led9, newPrice: EGP(50), reason: "زيادة المورد" })))).toBe("forbidden");
    expect(await code(owner((tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.items.led9, newPrice: EGP(50), reason: "" })))).toBe("price_reason");
    const before = (await owner(async (tx) => (await tx.query<{ sale_price: string }>("SELECT sale_price FROM items WHERE id = $1", [s.items.led9])).rows[0]!.sale_price));
    expect(await code(owner((tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.items.led9, newPrice: Number(before), reason: "نفس السعر" })))).toBe("same_price");

    const r = await admin((tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.items.led9, newPrice: EGP(50), reason: "زيادة سعر المورد" }));
    expect(r).toEqual({ oldPrice: Number(before), newPrice: EGP(50) });
    const hist = await owner((tx, ctx) => itemPriceHistory(tx, ctx, s.items.led9));
    expect(hist[0]).toMatchObject({ oldPrice: Number(before), newPrice: EGP(50), reason: "زيادة سعر المورد", changedBy: s.team.admin.name });
    // The price the item was created with is the first row.
    expect(hist.at(-1)).toMatchObject({ oldPrice: null, newPrice: Number(before) });
    const logged = await owner(async (tx) => (await tx.query("SELECT 1 FROM audit_log WHERE action = 'item.price_change' AND entity_id = $1", [s.items.led9])).rowCount);
    expect(logged).toBe(1);

    // The history is written once: the app cannot edit or delete it.
    expect(await code(owner(async (tx) => tx.query("UPDATE item_price_changes SET new_price = 1 WHERE item_id = $1", [s.items.led9])))).toMatch(/permission denied/);
    expect(await code(owner(async (tx) => tx.query("DELETE FROM item_price_changes WHERE item_id = $1", [s.items.led9])))).toMatch(/permission denied/);
  });

  it("an exception can give price.manage to one person, and another company cannot touch the item", async () => {
    const s = await shop();
    const other = await shop();
    const otherOwner = runAs(other.owner.id, other.orgId);
    expect(await code(otherOwner((tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.items.led9, newPrice: EGP(1), reason: "محاولة" })))).toBe("not_found");
    expect(await otherOwner((tx, ctx) => itemPriceHistory(tx, ctx, s.items.led9))).toEqual([]);
    // A company-wide exception lets one branch manager change prices; a branch-only one does not.
    const owner = runAs(s.owner.id, s.orgId);
    const mgrA = runAs(s.team.managerA.id, s.orgId);
    const mgrB = runAs(s.team.managerB.id, s.orgId);
    const mem = async (userId: string) => owner(async (tx) => (await tx.query<{ id: string }>("SELECT id FROM memberships WHERE user_id = $1", [userId])).rows[0]!.id);
    await owner(async (tx, ctx) => addException(tx, ctx, { membershipId: await mem(s.team.managerA.id), permission: "price.manage", effect: "allow", branchId: null }));
    await owner(async (tx, ctx) => addException(tx, ctx, { membershipId: await mem(s.team.managerB.id), permission: "price.manage", effect: "allow", branchId: s.branchB }));
    expect(await code(mgrA((tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.items.led9, newPrice: EGP(41), reason: "عرض الأسبوع" })))).toBe("ok");
    expect(await code(mgrB((tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.items.led9, newPrice: EGP(42), reason: "عرض الأسبوع" })))).toBe("forbidden");
    // A new item starts its history with its first price.
    const id = await runAs(s.owner.id, s.orgId)((tx, ctx) => createItem(tx, ctx, { name: "فيشة", salePrice: EGP(12) }));
    expect(await runAs(s.owner.id, s.orgId)((tx, ctx) => itemPriceHistory(tx, ctx, id))).toMatchObject([{ oldPrice: null, newPrice: EGP(12) }]);
  });
});

describe("cashier receipts", () => {
  it("a price change applies to new sales only; the old receipt still shows what was sold", async () => {
    const s = await shop();
    await stock(s, s.items.led18, 10);
    const owner = runAs(s.owner.id, s.orgId);
    const cashier = runAs(s.team.cashierA.id, s.orgId);
    const sid = await cashier((tx, ctx) => openSession(tx, ctx, s.registerA, 0));
    const old = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", customerId: s.customers.contractor, lines: [{ itemId: s.items.led18, qty: 2 }] }));

    await owner((tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.items.led18, newPrice: EGP(95), reason: "زيادة سعر" }));
    await owner(async (tx) => {
      await tx.query("UPDATE items SET name = 'اسم جديد للصنف' WHERE id = $1", [s.items.led18]);
      await tx.query("UPDATE branches SET name = 'اسم جديد للفرع' WHERE id = $1", [s.branchA]);
    });
    const fresh = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "card", lines: [{ itemId: s.items.led18, qty: 1 }] }));

    const r1 = await cashier((tx, ctx) => getReceipt(tx, ctx, old.id));
    expect(r1.rebuilt).toBe(false);
    expect(r1.snapshot).toMatchObject({ kind: "pos_receipt", number: old.number, method: "cash", total: old.total });
    expect(r1.snapshot.lines[0]).toMatchObject({ qty: 2, unitPrice: EGP(85), taxBp: 1400 });
    expect(r1.snapshot.lines[0]!.description).not.toBe("اسم جديد للصنف");
    expect(r1.snapshot.branch.name).not.toBe("اسم جديد للفرع");
    expect(r1.snapshot.customer?.name).toBeTruthy();
    expect(r1.snapshot.cashier).toBe(s.team.cashierA.name);
    const sum = r1.snapshot.lines.reduce((a, l) => a + l.total, 0);
    expect(sum).toBe(r1.snapshot.total);

    const r2 = await cashier((tx, ctx) => getReceipt(tx, ctx, fresh.id));
    expect(r2.snapshot.lines[0]).toMatchObject({ unitPrice: EGP(95), description: "اسم جديد للصنف" });
    expect(r2.snapshot.method).toBe("card");
  });

  it("only people of the sale's branch open its receipt; another company gets not found", async () => {
    const s = await shop();
    await stock(s, s.items.led9, 3);
    const cashier = runAs(s.team.cashierA.id, s.orgId);
    const sid = await cashier((tx, ctx) => openSession(tx, ctx, s.registerA, 0));
    const sale = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: s.items.led9, qty: 1 }] }));

    expect(await code(runAs(s.team.managerA.id, s.orgId)((tx, ctx) => getReceipt(tx, ctx, sale.id)))).toBe("ok");
    expect(await code(runAs(s.team.accountant.id, s.orgId)((tx, ctx) => getReceipt(tx, ctx, sale.id)))).toBe("ok");
    expect(await code(runAs(s.team.managerB.id, s.orgId)((tx, ctx) => getReceipt(tx, ctx, sale.id)))).toBe("forbidden");
    expect((await runAs(s.team.managerB.id, s.orgId)((tx, ctx) => recentSales(tx, ctx))).some((x) => x.id === sale.id)).toBe(false);
    expect((await cashier((tx, ctx) => recentSales(tx, ctx))).some((x) => x.id === sale.id)).toBe(true);
    const other = await shop();
    expect(await code(runAs(other.owner.id, other.orgId)((tx, ctx) => getReceipt(tx, ctx, sale.id)))).toBe("not_found");
    expect(await code(cashier((tx, ctx) => getReceipt(tx, ctx, "not-a-sale")))).toBe("not_found");
    expect(await code(cashier((tx, ctx) => getInvoiceDocument(tx, ctx, "../x")))).toBe("not_found");
  });

  it("a sale made before fixed copies existed is rebuilt from its own amounts and says so", async () => {
    const s = await shop();
    await stock(s, s.items.led9, 3);
    const cashier = runAs(s.team.cashierA.id, s.orgId);
    const sid = await cashier((tx, ctx) => openSession(tx, ctx, s.registerA, 0));
    const sale = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: s.items.led9, qty: 2 }] }));
    const kept = await cashier((tx, ctx) => getReceipt(tx, ctx, sale.id));
    await asTableOwner(s.orgId, "UPDATE pos_sales SET snapshot = NULL WHERE id = $1", [sale.id]);
    await runAs(s.owner.id, s.orgId)((tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.items.led9, newPrice: EGP(99), reason: "زيادة" }));

    const rebuilt = await cashier((tx, ctx) => getReceipt(tx, ctx, sale.id));
    expect(rebuilt.rebuilt).toBe(true);
    expect(rebuilt.snapshot.lines).toEqual(kept.snapshot.lines);
    expect(rebuilt.snapshot).toMatchObject({ number: sale.number, subtotal: kept.snapshot.subtotal, tax: kept.snapshot.tax, total: kept.snapshot.total });
  });
});

describe("customer invoices", () => {
  it("an invoice keeps its issued copy; payments show beside it; the copy cannot be changed", async () => {
    const s = await shop();
    await stock(s, s.items.switch1, 10);
    const owner = runAs(s.owner.id, s.orgId);
    const mgr = runAs(s.team.managerA.id, s.orgId);
    const so = await mgr((tx, ctx) => createQuote(tx, ctx, { customerId: s.customers.contractor, warehouseId: s.whA, lines: [{ itemId: s.items.switch1, qty: 4 }] }));
    await mgr((tx, ctx) => confirmSalesOrder(tx, ctx, so.id));
    await mgr((tx, ctx) => deliverSalesOrder(tx, ctx, so.id));
    const inv = await mgr((tx, ctx) => invoiceSalesOrder(tx, ctx, so.id));
    await owner((tx, ctx) => changeItemPrice(tx, ctx, { itemId: s.items.switch1, newPrice: EGP(1000), reason: "تجربة" }));
    await owner((tx, ctx) => recordPayment(tx, ctx, { invoiceId: inv.id, amount: EGP(10), method: "transfer" }));

    const doc = await mgr((tx, ctx) => getInvoiceDocument(tx, ctx, inv.id));
    expect(doc.rebuilt).toBe(false);
    expect(doc.snapshot).toMatchObject({ kind: "invoice", number: inv.number, source: so.number, total: inv.total, method: null });
    expect(doc.snapshot.lines[0]).toMatchObject({ qty: 4 });
    expect(doc.snapshot.lines[0]!.unitPrice).not.toBe(EGP(1000));
    expect(doc.paid).toBe(EGP(10));
    expect(doc.payments).toMatchObject([{ amount: EGP(10), method: "transfer" }]);

    expect(await code(runAs(s.team.managerB.id, s.orgId)((tx, ctx) => getInvoiceDocument(tx, ctx, inv.id)))).toBe("forbidden");
    const other = await shop();
    expect(await code(runAs(other.owner.id, other.orgId)((tx, ctx) => getInvoiceDocument(tx, ctx, inv.id)))).toBe("not_found");
    // Even with rights to update invoices, the printed copy does not change.
    expect(await code(owner(async (tx) => tx.query("UPDATE invoices SET snapshot = '{}'::jsonb WHERE id = $1", [inv.id])))).toBe("rejected");
    // Recording a payment still updates the invoice itself.
    expect((await mgr((tx, ctx) => getInvoiceDocument(tx, ctx, inv.id))).snapshot).toEqual(doc.snapshot);
  });
});
