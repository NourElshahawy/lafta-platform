import { describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg, type TestOrg } from "./helpers";
import { withVisitor } from "@/server/kernel/db";
import { createItem, listWarehouses, stockIn, stockLevels } from "@/modules/inventory/service";
import { trialBalance } from "@/modules/ledger/service";
import {
  cancelOrder, confirmOrder, listOrders, markDelivered, openPublicStore, orderByToken, placeOrder, priceCart, publicCatalog, saveProduct,
  saveStore, shipOrder, storeSummary,
} from "@/modules/store/service";

let n = 0;
const slug = () => `shop-${Date.now().toString(36)}-${n++}`;

async function shop(org: TestOrg, opts: { publish?: boolean; fee?: number; freeOver?: number | null } = {}) {
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const wh = (await listWarehouses(tx, ctx))[0]!.id;
    const s = slug();
    await saveStore(tx, ctx, {
      name: "متجر عسل سيناء", slug: s, warehouseId: wh, deliveryFee: opts.fee ?? 5000, freeDeliveryOver: opts.freeOver ?? null,
      isPublished: opts.publish ?? true,
    });
    const honey = await createItem(tx, ctx, { name: "عسل سدر 1 كيلو", salePrice: 40000 }); // 400 + 14%
    await stockIn(tx, ctx, honey, wh, 3, 3 * 25000, { kind: "adjustment", refType: "test" });
    await saveProduct(tx, ctx, { itemId: honey, description: "عسل طبيعي من جنوب سيناء" });
    return { slug: s, honey, wh };
  });
}

const visit = <T>(s: string, fn: (tx: Parameters<Parameters<typeof withVisitor>[0]>[0]) => Promise<T>) =>
  withVisitor(async (tx, enter) => {
    const store = await openPublicStore(tx, enter, s);
    if (!store) throw new Error("no store");
    return fn(tx);
  });

const order = (honey: string, qty: number, extra: Record<string, unknown> = {}) => ({
  name: "منى عبد الله", phone: "0100 123 4567", address: "12 شارع النصر، المعادي", city: "القاهرة", paymentMethod: "cod" as const,
  lines: [{ itemId: honey, qty }], ...extra,
});

const bal = (tb: { code: string; debit: number; credit: number }[], code: string) => {
  const r = tb.find((x) => x.code === code);
  return r ? r.debit - r.credit : 0;
};

describe("online store", () => {
  it("a visitor orders, stock is reserved at once, and the last piece cannot be sold twice", async () => {
    const org = await newOrg("عسل سيناء");
    const s = await shop(org);
    const cat = await visit(s.slug, (tx) => publicCatalog(tx));
    expect(cat).toEqual([expect.objectContaining({ name: "عسل سدر 1 كيلو", price: 40000, priceWithTax: 45600, available: 3 })]);

    const placed = await visit(s.slug, (tx) => placeOrder(tx, order(s.honey, 2, { idempotencyKey: "checkout-key-1" })));
    expect(placed.total).toBe(2 * 45600 + 5000);
    const again = await visit(s.slug, (tx) => placeOrder(tx, order(s.honey, 2, { idempotencyKey: "checkout-key-1" })));
    expect(again.number).toBe(placed.number);

    await expect(visit(s.slug, (tx) => placeOrder(tx, order(s.honey, 2)))).rejects.toMatchObject({ code: "insufficient_stock" });
    expect((await visit(s.slug, (tx) => publicCatalog(tx)))[0]!.available).toBe(1);

    const seen = await visit(s.slug, (tx) => orderByToken(tx, placed.token));
    expect(seen).toMatchObject({ status: "placed", total: 96200, phone: "01001234567" });
  });

  it("confirm, ship and deliver post the sale, its cost and the cash collected", async () => {
    const org = await newOrg();
    const s = await shop(org);
    const placed = await visit(s.slug, (tx) => placeOrder(tx, order(s.honey, 2)));
    const id = (await as(org.owner, org.orgId, (tx, ctx) => listOrders(tx, ctx)))[0]!.id;

    await expect(as(org.owner, org.orgId, (tx, ctx) => shipOrder(tx, ctx, id))).rejects.toMatchObject({ code: "bad_transition" });
    const c = await as(org.owner, org.orgId, (tx, ctx) => confirmOrder(tx, ctx, id));
    expect(c.salesOrderNumber).toMatch(/^SO-/);
    // The reservation moved to the sales order, it was not doubled.
    expect((await as(org.owner, org.orgId, (tx, ctx) => stockLevels(tx, ctx)))[0]).toMatchObject({ qty: 3, reserved: 2 });
    await as(org.owner, org.orgId, (tx, ctx) => shipOrder(tx, ctx, id));
    const d = await as(org.owner, org.orgId, (tx, ctx) => markDelivered(tx, ctx, id));
    expect(d.invoiceNumber).toMatch(/^INV-/);

    const o = (await as(org.owner, org.orgId, (tx, ctx) => listOrders(tx, ctx)))[0]!;
    expect(o).toMatchObject({ status: "delivered", paid: true, total: placed.total });
    const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(bal(tb, "4102")).toBe(-(80000 + 5000)); // two jars + delivery fee
    expect(bal(tb, "2201")).toBe(-11200);
    expect(bal(tb, "5102")).toBe(50000);
    expect(bal(tb, "1101")).toBe(96200);
    expect(bal(tb, "1201")).toBe(0);
    expect((await as(org.owner, org.orgId, (tx, ctx) => stockLevels(tx, ctx)))[0]).toMatchObject({ qty: 1, reserved: 0 });
    expect(await as(org.owner, org.orgId, (tx, ctx) => storeSummary(tx, ctx))).toMatchObject({ monthSales: 96200, waiting: 0 });
  });

  it("cancelling gives the stock back; a shipped order cannot be cancelled", async () => {
    const org = await newOrg();
    const s = await shop(org);
    await visit(s.slug, (tx) => placeOrder(tx, order(s.honey, 1)));
    await visit(s.slug, (tx) => placeOrder(tx, order(s.honey, 1)));
    const [a, b] = await as(org.owner, org.orgId, (tx, ctx) => listOrders(tx, ctx));
    await expect(as(org.owner, org.orgId, (tx, ctx) => cancelOrder(tx, ctx, a!.id, " "))).rejects.toMatchObject({ code: "reason_required" });
    await as(org.owner, org.orgId, (tx, ctx) => cancelOrder(tx, ctx, a!.id, "العميل مش بيرد"));
    await as(org.owner, org.orgId, (tx, ctx) => confirmOrder(tx, ctx, b!.id));
    await as(org.owner, org.orgId, (tx, ctx) => cancelOrder(tx, ctx, b!.id, "غيّر رأيه"));
    expect((await as(org.owner, org.orgId, (tx, ctx) => stockLevels(tx, ctx)))[0]).toMatchObject({ qty: 3, reserved: 0 });

    await visit(s.slug, (tx) => placeOrder(tx, order(s.honey, 1)));
    const c = (await as(org.owner, org.orgId, (tx, ctx) => listOrders(tx, ctx, "placed")))[0]!;
    await as(org.owner, org.orgId, (tx, ctx) => confirmOrder(tx, ctx, c.id));
    await as(org.owner, org.orgId, (tx, ctx) => shipOrder(tx, ctx, c.id));
    await expect(as(org.owner, org.orgId, (tx, ctx) => cancelOrder(tx, ctx, c.id, "x"))).rejects.toMatchObject({ code: "bad_transition" });
  });

  it("free delivery over a total, and prices always come from the store", async () => {
    const org = await newOrg();
    const s = await shop(org, { fee: 5000, freeOver: 80000 });
    const one = await visit(s.slug, (tx) => priceCart(tx, [{ itemId: s.honey, qty: 1 }]));
    expect(one.deliveryFee).toBe(5000);
    const two = await visit(s.slug, (tx) => priceCart(tx, [{ itemId: s.honey, qty: 2 }]));
    expect(two).toMatchObject({ deliveryFee: 0, total: 91200 });
    // A visitor cannot send their own price: there is no such field, and extra fields are ignored.
    const placed = await visit(s.slug, (tx) => placeOrder(tx, { ...order(s.honey, 1), lines: [{ itemId: s.honey, qty: 1, unitPrice: 1 } as never] }));
    expect(placed.total).toBe(45600 + 5000);
  });

  it("an unpublished store or product is invisible, and store addresses are unique", async () => {
    const org = await newOrg();
    const s = await shop(org, { publish: false });
    expect(await withVisitor((tx, enter) => openPublicStore(tx, enter, s.slug))).toBeNull();
    expect(await withVisitor((tx, enter) => openPublicStore(tx, enter, "no-such-store"))).toBeNull();

    const other = await newOrg();
    await expect(as(other.owner, other.orgId, async (tx, ctx) =>
      saveStore(tx, ctx, { name: "x", slug: s.slug, warehouseId: (await listWarehouses(tx, ctx))[0]!.id }))).rejects.toMatchObject({ code: "slug_taken" });

    const pub = await shop(other);
    await as(other.owner, other.orgId, (tx, ctx) => saveProduct(tx, ctx, { itemId: pub.honey, isPublished: false }));
    expect(await visit(pub.slug, (tx) => publicCatalog(tx))).toHaveLength(0);
    await expect(visit(pub.slug, (tx) => placeOrder(tx, order(pub.honey, 1)))).rejects.toMatchObject({ code: "unavailable" });
  });

  it("a visitor of one store never sees another company's orders, and the directory cannot be hijacked", async () => {
    const a = await newOrg();
    const b = await newOrg();
    const sa = await shop(a);
    const sb = await shop(b);
    const placedA = await visit(sa.slug, (tx) => placeOrder(tx, order(sa.honey, 1)));
    expect(await visit(sb.slug, (tx) => orderByToken(tx, placedA.token))).toBeNull();
    // Inside company B, the app cannot move company A's store address.
    const moved = await as(b.owner, b.orgId, (tx) => tx.query("UPDATE store_directory SET is_published = false WHERE slug = $1", [sa.slug]));
    expect(moved.rowCount).toBe(0);
  });

  it("a receptionist cannot run the store", async () => {
    const org = await newOrg();
    const s = await shop(org);
    await visit(s.slug, (tx) => placeOrder(tx, order(s.honey, 1)));
    const r = await addTeamMember(org, "receptionist", org.branchId);
    await expect(as(r, org.orgId, (tx, ctx) => listOrders(tx, ctx))).rejects.toMatchObject({ status: 403 });
  });
});
