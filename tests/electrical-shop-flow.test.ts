// The electrical shop journey used by the flow check and the local demo
// (scripts/electrical-shop), run on the test database: it must keep working
// and leave balanced books that agree with the stock.
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buyStock, cashierShift, contractorOrder, createShop, crmCustomer, EGP, loadShop, newFeatureExamples, openingCapital, runAs,
} from "../scripts/electrical-shop/shop";
import { inventoryValue } from "@/modules/inventory/service";
import { trialBalance } from "@/modules/ledger/service";

describe("electrical shop journey", () => {
  it("buys, sells at the cashier and to a customer, and the books match the stock", async () => {
    const tag = randomUUID().slice(0, 8);
    const shop = await createShop({ ownerEmail: `shop-${tag}@example.com`, ownerName: "مالك", ownerPassword: `Pw-${tag}-long`, teamDomain: `shop-${tag}.example.com` });
    await openingCapital(shop);
    const p = await buyStock(shop);
    const crm = await crmCustomer(shop);
    const pos = await cashierShift(shop, crm.customerId);
    const so = await contractorOrder(shop);
    const owner = runAs(shop.owner.id, shop.orgId);

    expect(pos.retried.id).toBe(pos.lastUnit.id);
    expect(pos.close.difference).toBe(-EGP(1));
    expect(p.bill2a.total + p.bill2b.total).toBe(EGP(1200) * 10 + Math.round(EGP(1200) * 10 * 0.14));

    const tb = await owner((tx, ctx) => trialBalance(tx, ctx));
    const net = (code: string) => { const r = tb.find((x) => x.code === code)!; return r.debit - r.credit; };
    expect(tb.reduce((s, r) => s + r.debit, 0)).toBe(tb.reduce((s, r) => s + r.credit, 0));
    expect(net("1301")).toBe(await owner((tx, ctx) => inventoryValue(tx, ctx)));
    expect(net("2102")).toBe(0);
    expect(net("1201")).toBe(so.invoice.total - EGP(3000));
    expect(net("1102")).toBeGreaterThan(0);

    // The demo adds examples of newer functions to an existing shop without
    // touching what is there, and a second run adds nothing.
    const counts = () => owner(async (tx) => (await tx.query<{ sales: number; invoices: number; pos: number; entries: number }>(
      `SELECT (SELECT count(*)::int FROM pos_sales) AS sales, (SELECT count(*)::int FROM invoices) AS invoices,
              (SELECT count(*)::int FROM purchase_orders) AS pos, (SELECT count(*)::int FROM journal_entries) AS entries`)).rows[0]!);
    const before = await counts();
    const loaded = await loadShop(shop.owner.id, shop.owner.email, `shop-${tag}.example.com`);
    expect(loaded).toMatchObject({ orgId: shop.orgId, items: shop.items, team: { cashierA: { id: shop.team.cashierA.id } }, registerA: shop.registerA });
    const added = await newFeatureExamples(loaded);
    expect(added).toHaveLength(5);
    const after = await counts();
    expect(after).toMatchObject({ sales: before.sales + 1, invoices: before.invoices, pos: before.pos });
    expect(await newFeatureExamples(loaded)).toEqual([]);
    expect(await counts()).toEqual(after);
    const ret = await owner(async (tx) => (await tx.query<{ status: string }>("SELECT status FROM return_documents ORDER BY number")).rows.map((r) => r.status));
    expect(ret).toEqual(["approved", "pending_review"]);
    const tb2 = await owner((tx, ctx) => trialBalance(tx, ctx));
    expect(tb2.reduce((s, r) => s + r.debit, 0)).toBe(tb2.reduce((s, r) => s + r.credit, 0));
  });
});
