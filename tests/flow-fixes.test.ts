// Regressions for the bugs the electrical shop flow check found (2026-11-09):
// branch lists, cashier price and discount, the same request at the same
// moment, cashier sales on the CRM timeline, supplier invoice numbers.
import { randomUUID } from "node:crypto";
import { upgradeDbName } from "./test-db";
import { describe, expect, it } from "vitest";
import { Client } from "pg";
import "./helpers";
import { buyStock, createShop, EGP, openingCapital, poLines, runAs, type Shop } from "../scripts/electrical-shop/shop";
import { bootstrap } from "../scripts/bootstrap-db";
import { migrate } from "../scripts/migrate";
import { AppError } from "@/server/kernel/errors";
import { closeSession, openSession, sell } from "@/modules/pos/service";
import { listSalesOrders, createQuote, confirmSalesOrder, deliverSalesOrder, invoiceSalesOrder } from "@/modules/sales/service";
import {
  approvePurchaseOrder, createPurchaseOrder, createVendorBill, listBills, listPurchaseOrders, paySupplier, receivePurchaseOrder,
} from "@/modules/purchasing/service";
import { recordPayment } from "@/modules/billing/service";
import { customerTimeline } from "@/modules/crm/service";
import { addException } from "@/modules/orgs/exceptions";

const code = async (p: Promise<unknown>) => {
  try { await p; return "ok"; } catch (e) { return e instanceof AppError ? e.code : (e as Error).message; }
};

async function shop(): Promise<Shop> {
  const tag = randomUUID().slice(0, 8);
  return createShop({ ownerEmail: `fix-${tag}@example.com`, ownerName: "مالك", ownerPassword: `Pw-${tag}-long`, teamDomain: `fix-${tag}.example.com` });
}

/** Puts `qty` of an item in warehouse A through an approved, received order. */
async function stock(s: Shop, itemId: string, qty: number, unitCost = EGP(10), wh = s.whA) {
  const owner = runAs(s.owner.id, s.orgId);
  const po = await owner((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: s.suppliers.nour, warehouseId: wh, lines: [{ itemId, qty, unitCost }] }));
  await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, po.id));
  const l = await poLines(owner, po.id);
  await owner((tx, ctx) => receivePurchaseOrder(tx, ctx, po.id, { lines: [{ lineId: l.get(itemId)!, qty }] }));
  return po;
}

describe("branch lists", () => {
  it("a branch manager sees only their branch's sales orders, purchase orders and supplier bills; the owner sees all", async () => {
    const s = await shop();
    const mgrA = runAs(s.team.managerA.id, s.orgId);
    const mgrB = runAs(s.team.managerB.id, s.orgId);
    const owner = runAs(s.owner.id, s.orgId);
    await stock(s, s.items.led9, 5, EGP(28), s.whB);
    const poB = await mgrB((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: s.suppliers.nour, warehouseId: s.whB, lines: [{ itemId: s.items.led9, qty: 1, unitCost: 1 }] }));
    const soB = await mgrB((tx, ctx) => createQuote(tx, ctx, { customerId: s.customers.walkIn, warehouseId: s.whB, lines: [{ itemId: s.items.led9, qty: 1 }] }));
    const billB = await owner(async (tx, ctx) => {
      const id = (await tx.query<{ id: string }>("SELECT id FROM purchase_orders WHERE warehouse_id = $1 AND status = 'received'", [s.whB])).rows[0]!.id;
      return createVendorBill(tx, ctx, id, { supplierRef: "B-1" });
    });

    expect((await mgrA((tx, ctx) => listSalesOrders(tx, ctx))).some((x) => x.id === soB.id)).toBe(false);
    expect((await mgrA((tx, ctx) => listPurchaseOrders(tx, ctx))).some((x) => x.id === poB.id)).toBe(false);
    expect((await mgrA((tx, ctx) => listBills(tx, ctx))).some((x) => x.id === billB.id)).toBe(false);
    expect((await mgrB((tx, ctx) => listSalesOrders(tx, ctx))).some((x) => x.id === soB.id)).toBe(true);
    expect((await owner((tx, ctx) => listPurchaseOrders(tx, ctx))).some((x) => x.id === poB.id)).toBe(true);
    expect((await owner((tx, ctx) => listBills(tx, ctx))).some((x) => x.id === billB.id)).toBe(true);
  });
});

describe("cashier price and discount", () => {
  it("a cashier cannot change the price or give a discount, even through the API; the owner can, and it is in the audit log", async () => {
    const s = await shop();
    await stock(s, s.items.led18, 10);
    const cashier = runAs(s.team.cashierA.id, s.orgId);
    const owner = runAs(s.owner.id, s.orgId);
    const sid = await cashier((tx, ctx) => openSession(tx, ctx, s.registerA, 0));
    expect(await code(cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: s.items.led18, qty: 1, unitPrice: 1 }] })))).toBe("forbidden");
    expect(await code(cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: s.items.led18, qty: 1, discount: EGP(10) }] })))).toBe("forbidden");
    // Sending the item's own price is not a change.
    expect(await code(cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: s.items.led18, qty: 1, unitPrice: EGP(85) }] })))).toBe("ok");

    const sale = await owner((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: s.items.led18, qty: 1, unitPrice: EGP(80), discount: EGP(5) }] }));
    const logged = await owner(async (tx) => (await tx.query<{ data: { lines: { listPrice: number; unitPrice: number; discount: number }[] } }>(
      "SELECT data FROM audit_log WHERE action = 'pos.price_change' AND entity_id = $1", [sale.id])).rows);
    expect(logged[0]!.data.lines[0]).toMatchObject({ listPrice: EGP(85), unitPrice: EGP(80), discount: EGP(5) });

    // An explicit exception lets one cashier give discounts in their branch.
    const m = await owner(async (tx) => (await tx.query<{ id: string }>("SELECT id FROM memberships WHERE user_id = $1", [s.team.cashierA.id])).rows[0]!.id);
    await owner((tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "discount.give", effect: "allow", branchId: s.branchA }));
    expect(await code(cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: s.items.led18, qty: 1, discount: EGP(10) }] })))).toBe("ok");
    expect(await code(cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: s.items.led18, qty: 1, unitPrice: 1 }] })))).toBe("forbidden");
  });

  it("a branch manager cannot quote below the item's price or change its tax", async () => {
    const s = await shop();
    const mgr = runAs(s.team.managerA.id, s.orgId);
    expect(await code(mgr((tx, ctx) => createQuote(tx, ctx, { customerId: s.customers.walkIn, warehouseId: s.whA, lines: [{ itemId: s.items.led9, qty: 1, unitPrice: 1 }] })))).toBe("forbidden");
    expect(await code(mgr((tx, ctx) => createQuote(tx, ctx, { customerId: s.customers.walkIn, warehouseId: s.whA, lines: [{ itemId: s.items.led9, qty: 1, taxBp: 0 }] })))).toBe("forbidden");
    expect(await code(mgr((tx, ctx) => createQuote(tx, ctx, { customerId: s.customers.walkIn, warehouseId: s.whA, lines: [{ itemId: s.items.led9, qty: 1 }] })))).toBe("ok");
  });
});

describe("the same request at the same moment", () => {
  it("a cashier sale, a customer payment, a supplier payment and a receipt are each recorded once and every copy gets the first result", async () => {
    const s = await shop();
    const owner = runAs(s.owner.id, s.orgId);
    const cashier = runAs(s.team.cashierA.id, s.orgId);
    await stock(s, s.items.led9, 20, EGP(28));
    const sid = await cashier((tx, ctx) => openSession(tx, ctx, s.registerA, 0));

    const k1 = `sale-${randomUUID()}`;
    const sales = await Promise.all([0, 1, 2].map(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", idempotencyKey: k1, lines: [{ itemId: s.items.led9, qty: 2 }] }))));
    expect(new Set(sales.map((x) => x.id)).size).toBe(1);
    const levels = await owner(async (tx) => (await tx.query<{ qty: number }>("SELECT qty FROM stock_levels WHERE item_id = $1 AND warehouse_id = $2", [s.items.led9, s.whA])).rows[0]!.qty);
    expect(Number(levels)).toBe(18);
    expect(await code(cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", idempotencyKey: k1, lines: [{ itemId: s.items.led9, qty: 3 }] })))).toBe("idempotency_conflict");

    const so = await owner((tx, ctx) => createQuote(tx, ctx, { customerId: s.customers.walkIn, warehouseId: s.whA, lines: [{ itemId: s.items.led9, qty: 1 }] }));
    await owner((tx, ctx) => confirmSalesOrder(tx, ctx, so.id));
    await owner((tx, ctx) => deliverSalesOrder(tx, ctx, so.id));
    const inv = await owner((tx, ctx) => invoiceSalesOrder(tx, ctx, so.id));
    const k2 = `pay-${randomUUID()}`;
    const pays = await Promise.all([0, 1].map(() => owner((tx, ctx) => recordPayment(tx, ctx, { invoiceId: inv.id, amount: 100, method: "cash", idempotencyKey: k2 }))));
    expect(pays[0]!.paymentId).toBe(pays[1]!.paymentId);
    expect(await code(owner((tx, ctx) => recordPayment(tx, ctx, { invoiceId: inv.id, amount: 200, method: "cash", idempotencyKey: k2 })))).toBe("idempotency_conflict");

    const po = await owner((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: s.suppliers.nour, warehouseId: s.whA, lines: [{ itemId: s.items.switch1, qty: 10, unitCost: EGP(20) }] }));
    await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, po.id));
    const line = (await poLines(owner, po.id)).get(s.items.switch1)!;
    const k3 = `grn-${randomUUID()}`;
    const grns = await Promise.all([0, 1].map(() => owner((tx, ctx) => receivePurchaseOrder(tx, ctx, po.id, { lines: [{ lineId: line, qty: 4 }], idempotencyKey: k3 }))));
    expect(grns[0]!.receiptId).toBe(grns[1]!.receiptId);
    const received = await owner(async (tx) => (await tx.query<{ received_qty: number }>("SELECT received_qty FROM purchase_order_lines WHERE id = $1", [line])).rows[0]!.received_qty);
    expect(Number(received)).toBe(4);

    const bill = await owner((tx, ctx) => createVendorBill(tx, ctx, po.id, { supplierRef: "TWIN-1" }));
    const k4 = `sp-${randomUUID()}`;
    const sps = await Promise.all([0, 1].map(() => owner((tx, ctx) => paySupplier(tx, ctx, { billId: bill.id, amount: 500, method: "cash", idempotencyKey: k4 }))));
    expect(sps[0]).toBe(sps[1]);
    expect(await code(owner((tx, ctx) => paySupplier(tx, ctx, { billId: bill.id, amount: 600, method: "cash", idempotencyKey: k4 })))).toBe("idempotency_conflict");
    await cashier((tx, ctx) => closeSession(tx, ctx, sid, sales[0]!.total));
  });
});

describe("CRM timeline", () => {
  it("shows the customer's cashier purchases, only for branches the viewer may see", async () => {
    const s = await shop();
    const cashier = runAs(s.team.cashierA.id, s.orgId);
    await stock(s, s.items.led9, 5);
    const sid = await cashier((tx, ctx) => openSession(tx, ctx, s.registerA, 0));
    const sale = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", customerId: s.customers.walkIn, lines: [{ itemId: s.items.led9, qty: 1 }] }));
    const ownerView = await runAs(s.owner.id, s.orgId)((tx, ctx) => customerTimeline(tx, ctx, s.customers.walkIn));
    expect(ownerView.find((e) => e.kind === "pos_sale")).toMatchObject({ title: sale.number, detail: String(sale.total) });
    const otherBranch = await runAs(s.team.managerB.id, s.orgId)((tx, ctx) => customerTimeline(tx, ctx, s.customers.walkIn));
    expect(otherBranch.some((e) => e.kind === "pos_sale")).toBe(false);
  });
});

describe("supplier invoice numbers", () => {
  it("the same number in other letters or with spaces is a duplicate, also when entered at the same moment", async () => {
    const s = await shop();
    await openingCapital(s);
    await buyStock(s);
    const owner = runAs(s.owner.id, s.orgId);
    const pos = [await stock(s, s.items.switch1, 5), await stock(s, s.items.switch1, 5), await stock(s, s.items.switch1, 5)];
    expect(await code(owner((tx, ctx) => createVendorBill(tx, ctx, pos[0]!.id, { supplierRef: "nour-inv-1001" })))).toBe("duplicate_bill");
    expect(await code(owner((tx, ctx) => createVendorBill(tx, ctx, pos[0]!.id, { supplierRef: " NOUR - INV-1001 " })))).toBe("duplicate_bill");
    const race = await Promise.all([pos[1]!, pos[2]!].map((po) => code(owner((tx, ctx) => createVendorBill(tx, ctx, po.id, { supplierRef: po === pos[1] ? "X 77" : "x77" })))));
    expect(race.sort()).toEqual(["duplicate_bill", "ok"]);
    // The same number from another supplier is a different bill.
    const other = await owner((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: s.suppliers.amal, warehouseId: s.whA, lines: [{ itemId: s.items.switch1, qty: 1, unitCost: 1 }] }));
    await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, other.id));
    const l = await poLines(owner, other.id);
    await owner((tx, ctx) => receivePurchaseOrder(tx, ctx, other.id, { lines: [{ lineId: l.get(s.items.switch1)!, qty: 1 }] }));
    expect(await code(owner((tx, ctx) => createVendorBill(tx, ctx, other.id, { supplierRef: "NOUR-INV-1001" })))).toBe("ok");
  });

  it("the upgrade keeps old bills that differ only by letter case, and does not add the unique index over them", async () => {
    const host = process.env.PGHOST ?? "localhost";
    const port = process.env.PGPORT ?? "5432";
    const adminUrl = process.env.ADMIN_DATABASE_URL ?? `postgres://postgres:postgres@${host}:${port}/postgres`;
    const dbName = upgradeDbName("refs"); // dropped and rebuilt: derived from the isolated test database (tests/test-db.ts)
    await bootstrap({ adminUrl, dbName, ownerPassword: "lafta_owner", appPassword: "lafta_app", reset: true });
    await migrate(`postgres://lafta_owner:lafta_owner@${host}:${port}/${dbName}`, () => {}, "0015_ocr_quota_accounting.sql");
    const su = new Client({ connectionString: adminUrl.replace(/\/[^/]*$/, `/${dbName}`) });
    await su.connect();
    try {
      const org = (await su.query<{ id: string }>("INSERT INTO organizations (name, business_type) VALUES ('قديمة', 'retail') RETURNING id")).rows[0]!.id;
      const user = (await su.query<{ id: string }>("INSERT INTO users (email, name) VALUES ('old@example.com', 'قديم') RETURNING id")).rows[0]!.id;
      const br = (await su.query<{ id: string }>("INSERT INTO branches (org_id, name) VALUES ($1, 'ف') RETURNING id", [org])).rows[0]!.id;
      const wh = (await su.query<{ id: string }>("INSERT INTO warehouses (org_id, branch_id, name) VALUES ($1, $2, 'م') RETURNING id", [org, br])).rows[0]!.id;
      const sup = (await su.query<{ id: string }>("INSERT INTO suppliers (org_id, name) VALUES ($1, 'مورد') RETURNING id", [org])).rows[0]!.id;
      const po = (await su.query<{ id: string }>("INSERT INTO purchase_orders (org_id, branch_id, number, supplier_id, warehouse_id, created_by) VALUES ($1, $2, 'PO-1', $3, $4, $5) RETURNING id", [org, br, sup, wh, user])).rows[0]!.id;
      for (const ref of ["abc-1", "ABC-1"]) {
        await su.query("INSERT INTO vendor_bills (org_id, branch_id, supplier_id, po_id, supplier_ref, bill_date, subtotal, tax, total, status, created_by) VALUES ($1, $2, $3, $4, $5, current_date, 0, 0, 0, 'paid', $6)", [org, br, sup, po, ref, user]);
      }
      await migrate(`postgres://lafta_owner:lafta_owner@${host}:${port}/${dbName}`, () => {});
      expect((await su.query("SELECT supplier_ref FROM vendor_bills ORDER BY supplier_ref COLLATE \"C\"")).rows.map((r) => r.supplier_ref)).toEqual(["ABC-1", "abc-1"]);
      const idx = await su.query("SELECT indexname FROM pg_indexes WHERE tablename = 'vendor_bills' AND indexname LIKE 'vendor_bills_norm_ref%'");
      expect(idx.rows.map((r) => r.indexname)).toEqual(["vendor_bills_norm_ref_idx"]);
    } finally {
      await su.end();
    }
  });
});
