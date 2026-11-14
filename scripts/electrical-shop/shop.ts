// The electrical tools shop used by the business flow check and by the local
// demo: «محل لفتة للأدوات الكهربائية». Everything is synthetic (example.com
// emails, 0100000xxxx phones, made-up suppliers and customers) and goes through
// the same services the app uses, so stock, books and permissions follow the
// real rules. Nothing here deletes anything.
import { setVatStatus } from "@/modules/tax/status";
import { randomUUID } from "node:crypto";
import { withNewOrg, withOrg, withUser, type Ctx, type Tx } from "@/server/kernel/db";
import { createUser, findUserByEmail } from "@/modules/identity/service";
import { addMember, createBranch, createOrganization, newOrgId } from "@/modules/orgs/service";
import { createCustomer } from "@/modules/catalog/service";
import { recordPayment } from "@/modules/billing/service";
import { changeItemPrice, createItem, createWarehouse, setItemDecimals } from "@/modules/inventory/service";
import {
  approvePurchaseOrder, cancelPurchaseOrder, createPurchaseOrder, createSupplier, createVendorBill, paySupplier, receivePurchaseOrder,
} from "@/modules/purchasing/service";
import { closeSession, createRegister, openSession, sell, type SaleResult } from "@/modules/pos/service";
import { cancelSalesOrder, confirmSalesOrder, createQuote, deliverSalesOrder, invoiceSalesOrder } from "@/modules/sales/service";
import { addActivity, convertLead, createLead, qualifyLead } from "@/modules/crm/service";
import { approveManualEntry, createManualEntry } from "@/modules/ledger/service";
import { approveReturn, createReturn, returnableLines, submitReturn } from "@/modules/returns/service";
import { bookBalance, recordBankStatement } from "@/modules/treasury/service";
import { addException } from "@/modules/orgs/exceptions";
import { orgToday } from "@/server/kernel/numbers";

export const SHOP_NAME = "محل لفتة للأدوات الكهربائية";

export type Run = <T>(fn: (tx: Tx, ctx: Ctx) => Promise<T>) => Promise<T>;
export const runAs = (userId: string, orgId: string): Run => (fn) => withOrg(userId, orgId, fn);

/** Pounds to piasters. */
export const EGP = (pounds: number) => Math.round(pounds * 100);

export const ITEMS = [
  { key: "led9", sku: "LED-09", name: "لمبة LED 9 وات", unit: "قطعة", salePrice: EGP(45), cost: EGP(28), reorderLevel: 20 },
  { key: "led18", sku: "LED-18", name: "لمبة LED 18 وات", unit: "قطعة", salePrice: EGP(85), cost: EGP(55), reorderLevel: 10 },
  { key: "cable2", sku: "CBL-2MM", name: "سلك نحاس 2 مم", unit: "متر", salePrice: EGP(18), cost: EGP(11.5), reorderLevel: 100 },
  { key: "cable3roll", sku: "CBL-3MM-100", name: "سلك نحاس 3 مم (لفة 100 متر)", unit: "لفة", salePrice: EGP(1650), cost: EGP(1200), reorderLevel: 2 },
  { key: "switch1", sku: "SW-1", name: "مفتاح إنارة مفرد", unit: "قطعة", salePrice: EGP(35), cost: EGP(20), reorderLevel: 15 },
  { key: "switch2", sku: "SW-2", name: "مفتاح إنارة مزدوج", unit: "قطعة", salePrice: EGP(55), cost: EGP(32), reorderLevel: 10 },
  { key: "socketBox", sku: "SKT-10", name: "بريزة (علبة 10 قطع)", unit: "علبة", salePrice: EGP(400), cost: EGP(260), reorderLevel: 3 },
  { key: "flood50", sku: "FL-50", name: "كشاف LED 50 وات", unit: "قطعة", salePrice: EGP(480), cost: EGP(300), reorderLevel: 0 },
] as const;
export type ItemKey = (typeof ITEMS)[number]["key"];

export interface Person { id: string; email: string; name: string; role: string }
export interface Shop {
  orgId: string;
  branchA: string;
  branchB: string;
  whA: string;
  whB: string;
  owner: Person;
  team: Record<"admin" | "managerA" | "managerB" | "cashierA" | "accountant", Person>;
  items: Record<ItemKey | "install", string>;
  suppliers: { nour: string; amal: string };
  customers: { contractor: string; walkIn: string };
  registerA: string;
}

/**
 * Creates the company with two branches, a warehouse in each, a team with
 * different permissions, products, suppliers, customers and a cashier register.
 * The owner signs in with ownerPassword; the team have no password (they
 * cannot sign in until someone sets one), which keeps the demo safe.
 */
export async function createShop(opts: { ownerEmail: string; ownerName: string; ownerPassword: string; teamDomain: string }): Promise<Shop> {
  const ownerUser = await withUser(null, (tx) => createUser(tx, { email: opts.ownerEmail, name: opts.ownerName, password: opts.ownerPassword }));
  const orgId = newOrgId();
  const { branchId } = await withNewOrg(ownerUser.id, orgId, (tx) =>
    createOrganization(tx, ownerUser.id, orgId, { name: SHOP_NAME, businessType: "retail", branchName: "فرع التجمع الخامس" }),
  );
  const branchA = branchId!;
  const run = runAs(ownerUser.id, orgId);
  // The demo company charges VAT on its sales (its data was built with the items' own rates): say so explicitly.
  await run((tx, ctx) => setVatStatus(tx, ctx, "registered"));
  const whA = await run(async (tx) => (await tx.query<{ id: string }>("SELECT id FROM warehouses WHERE branch_id = $1", [branchA])).rows[0]!.id);
  const branchB = await run((tx, ctx) => createBranch(tx, ctx, { name: "فرع مدينة نصر", address: "مدينة نصر، القاهرة (عنوان تجريبي)" }));
  const whB = await run((tx, ctx) => createWarehouse(tx, ctx, { name: "مخزن مدينة نصر", branchId: branchB }));

  const plan = [
    ["admin", "مدير النظام (تجريبي)", "admin", null],
    ["managerA", "مدير فرع التجمع (تجريبي)", "branch_manager", branchA],
    ["managerB", "مدير فرع مدينة نصر (تجريبي)", "branch_manager", branchB],
    ["cashierA", "كاشير فرع التجمع (تجريبي)", "receptionist", branchA],
    ["accountant", "المحاسب (تجريبي)", "accountant", null],
  ] as const;
  const team = {} as Shop["team"];
  for (const [key, name, role, branch] of plan) {
    const email = `${key.toLowerCase()}@${opts.teamDomain}`;
    let u = await withUser(null, (tx) => findUserByEmail(tx, email));
    u ??= await withUser(null, (tx) => createUser(tx, { email, name, password: null }));
    await run((tx, ctx) => addMember(tx, ctx, { email, name, roleKey: role, branchId: branch }));
    // A member added without a password starts as "invited"; the demo team is active.
    await run((tx) => tx.query("UPDATE memberships SET status = 'active' WHERE user_id = $1", [u!.id]));
    team[key] = { id: u.id, email, name, role };
  }

  const items = {} as Shop["items"];
  for (const it of ITEMS) {
    items[it.key] = await run((tx, ctx) => createItem(tx, ctx, {
      name: it.name, sku: it.sku, unit: it.unit, kind: "stock", salePrice: it.salePrice, taxBp: 1400, reorderLevel: it.reorderLevel,
    }));
  }
  items.install = await run((tx, ctx) => createItem(tx, ctx, { name: "خدمة تركيب نقطة كهرباء", unit: "خدمة", kind: "service", salePrice: EGP(150), taxBp: 1400 }));

  const nour = await run((tx, ctx) => createSupplier(tx, ctx, { name: "شركة النور للتوريدات الكهربائية (مورد تجريبي)", phone: "01000000101", taxId: "000-000-101" }));
  const amal = await run((tx, ctx) => createSupplier(tx, ctx, { name: "مؤسسة الأمل للكابلات (مورد تجريبي)", phone: "01000000102", taxId: "000-000-102" }));
  const contractor = await run((tx, ctx) => createCustomer(tx, ctx, { name: "شركة المستقبل للمقاولات (عميل تجريبي)", phone: "01000000201", email: "buyer@contractor.example.com" }));
  const walkIn = await run((tx, ctx) => createCustomer(tx, ctx, { name: "أحمد سمير (عميل تجريبي)", phone: "01000000202" }));
  const registerA = await run((tx, ctx) => createRegister(tx, ctx, { name: "كاشير 1 - التجمع", warehouseId: whA }));

  return {
    orgId, branchA, branchB, whA, whB,
    owner: { id: ownerUser.id, email: opts.ownerEmail, name: opts.ownerName, role: "owner" },
    team, items, suppliers: { nour, amal }, customers: { contractor, walkIn }, registerA,
  };
}

export async function poLines(run: Run, poId: string): Promise<Map<string, string>> {
  return run(async (tx) => {
    const r = await tx.query<{ id: string; item_id: string }>("SELECT id, item_id FROM purchase_order_lines WHERE po_id = $1", [poId]);
    return new Map(r.rows.map((x) => [x.item_id, x.id]));
  });
}

// ---------------------------------------------------------------- journey --

/**
 * The owner puts in the starting money: 60,000 EGP in the bank and 2,000 in
 * the drawer, as a manual entry the accountant drafts and the owner approves
 * (a manual entry needs a second person).
 */
export async function openingCapital(shop: Shop): Promise<string> {
  const acc = runAs(shop.team.accountant.id, shop.orgId);
  const id = await acc(async (tx, ctx) => createManualEntry(tx, ctx, {
    date: await orgToday(tx), memo: "رأس المال الافتتاحي (بيانات تجريبية)",
    lines: [{ accountCode: "1102", debit: EGP(60000) }, { accountCode: "1101", debit: EGP(2000) }, { accountCode: "3101", credit: EGP(62000) }],
  }));
  await runAs(shop.owner.id, shop.orgId)((tx, ctx) => approveManualEntry(tx, ctx, id));
  return id;
}

export interface Purchases {
  po1: { id: string; number: string };
  grn1: { receiptId: string; number: string; value: number };
  bill1: { id: string; total: number };
  pay1: string;
  po2: { id: string; number: string };
  grn2a: { receiptId: string; number: string; value: number };
  bill2a: { id: string; total: number };
  grn2b: { receiptId: string; number: string; value: number };
  bill2b: { id: string; total: number };
  poCancelled: { id: string; number: string };
}

/**
 * Supplier → order → approval → receipt → supplier bill → payment. The branch
 * manager prepares and receives, the owner approves, the accountant bills and
 * pays. PO 2 is received and billed in two parts (acceptance AT-06).
 */
export async function buyStock(shop: Shop): Promise<Purchases> {
  const owner = runAs(shop.owner.id, shop.orgId);
  const mgr = runAs(shop.team.managerA.id, shop.orgId);
  const acc = runAs(shop.team.accountant.id, shop.orgId);
  const cost = (k: ItemKey) => ITEMS.find((i) => i.key === k)!.cost;
  const i = shop.items;

  const po1 = await mgr((tx, ctx) => createPurchaseOrder(tx, ctx, {
    supplierId: shop.suppliers.nour, warehouseId: shop.whA, notes: "طلبية افتتاح الفرع",
    lines: [
      { itemId: i.led9, qty: 100, unitCost: cost("led9") },
      { itemId: i.led18, qty: 50, unitCost: cost("led18") },
      { itemId: i.cable2, qty: 500, unitCost: cost("cable2") },
      { itemId: i.switch1, qty: 80, unitCost: cost("switch1") },
      { itemId: i.switch2, qty: 40, unitCost: cost("switch2") },
      { itemId: i.socketBox, qty: 10, unitCost: cost("socketBox") },
      { itemId: i.flood50, qty: 1, unitCost: cost("flood50") },
    ],
  }));
  await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, po1.id));
  const ordered = await mgr(async (tx) =>
    (await tx.query<{ id: string; qty: number }>("SELECT id, qty FROM purchase_order_lines WHERE po_id = $1", [po1.id])).rows);
  const grn1 = await mgr((tx, ctx) => receivePurchaseOrder(tx, ctx, po1.id, {
    lines: ordered.map((l) => ({ lineId: l.id, qty: l.qty })), idempotencyKey: `grn-${po1.id}`,
  }));
  const bill1 = await acc((tx, ctx) => createVendorBill(tx, ctx, po1.id, { supplierRef: "NOUR-INV-1001" }));
  const pay1 = await acc((tx, ctx) => paySupplier(tx, ctx, { billId: bill1.id, amount: EGP(10000), method: "transfer", idempotencyKey: `pay-${bill1.id}-1` }));

  const po2 = await mgr((tx, ctx) => createPurchaseOrder(tx, ctx, {
    supplierId: shop.suppliers.amal, warehouseId: shop.whA, lines: [{ itemId: i.cable3roll, qty: 10, unitCost: cost("cable3roll") }],
  }));
  await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, po2.id));
  const l2 = await poLines(mgr, po2.id);
  const grn2a = await mgr((tx, ctx) => receivePurchaseOrder(tx, ctx, po2.id, { lines: [{ lineId: l2.get(i.cable3roll)!, qty: 4 }], idempotencyKey: `grn-${po2.id}-a` }));
  const bill2a = await acc((tx, ctx) => createVendorBill(tx, ctx, po2.id, { supplierRef: "AMAL-55" }));
  const grn2b = await mgr((tx, ctx) => receivePurchaseOrder(tx, ctx, po2.id, { lines: [{ lineId: l2.get(i.cable3roll)!, qty: 6 }], idempotencyKey: `grn-${po2.id}-b` }));
  const bill2b = await acc((tx, ctx) => createVendorBill(tx, ctx, po2.id, { supplierRef: "AMAL-56" }));

  // An order prepared by mistake and cancelled before any goods came.
  const poCancelled = await mgr((tx, ctx) => createPurchaseOrder(tx, ctx, {
    supplierId: shop.suppliers.nour, warehouseId: shop.whA, notes: "طلبية اتلغت (مثال)", lines: [{ itemId: i.led9, qty: 30, unitCost: cost("led9") }],
  }));
  await mgr((tx, ctx) => cancelPurchaseOrder(tx, ctx, poCancelled.id));

  return { po1, grn1, bill1, pay1, po2, grn2a, bill2a, grn2b, bill2b, poCancelled };
}

export interface Crm { leadId: string; customerId: string; opportunityId: string | null }

/** A walk-in contact becomes a lead, then a customer with a deal (CRM). */
export async function crmCustomer(shop: Shop): Promise<Crm> {
  const mgr = runAs(shop.team.managerA.id, shop.orgId);
  const lead = await mgr((tx, ctx) => createLead(tx, ctx, {
    name: "م. هالة فوزي (عميلة تجريبية)", phone: "01000000203", source: "walk_in", interest: "تشطيب كهرباء شقة: لمبات ومفاتيح",
  }));
  await mgr((tx, ctx) => qualifyLead(tx, ctx, lead.id));
  const conv = await mgr((tx, ctx) => convertLead(tx, ctx, lead.id, { title: "تشطيب كهرباء شقة التجمع", value: EGP(6000) }));
  await mgr((tx, ctx) => addActivity(tx, ctx, { customerId: conv.customerId, opportunityId: conv.opportunityId, kind: "call", subject: "مكالمة متابعة لعرض السعر" }));
  return { leadId: lead.id, customerId: conv.customerId, opportunityId: conv.opportunityId };
}

export interface Pos { sessionId: string; cashSale: SaleResult; cardSale: SaleResult; customerSale: SaleResult; lastUnit: SaleResult; retried: SaleResult; close: { expected: number; counted: number; difference: number } }

/** A cashier shift: cash and card sales, one with a customer, a retried request, and a close with 1 EGP short. */
export async function cashierShift(shop: Shop, customerId: string): Promise<Pos> {
  const cashier = runAs(shop.team.cashierA.id, shop.orgId);
  const owner = runAs(shop.owner.id, shop.orgId);
  const i = shop.items;
  // Discounts need their own permission; the owner lets this cashier give them in this branch.
  const membership = await owner(async (tx) => (await tx.query<{ id: string }>("SELECT id FROM memberships WHERE user_id = $1", [shop.team.cashierA.id])).rows[0]!.id);
  await owner((tx, ctx) => addException(tx, ctx, {
    membershipId: membership, permission: "discount.give", effect: "allow", branchId: shop.branchA, reason: "مثال: الكاشير ده مسموح له يدي خصم في فرعه",
  }));
  const sessionId = await cashier((tx, ctx) => openSession(tx, ctx, shop.registerA, EGP(500)));
  const cashSale = await cashier((tx, ctx) => sell(tx, ctx, {
    sessionId, method: "cash", idempotencyKey: `sale-${sessionId}-1`,
    lines: [{ itemId: i.led9, qty: 3 }, { itemId: i.cable2, qty: 10, discount: EGP(5) }],
  }));
  const cardSale = await cashier((tx, ctx) => sell(tx, ctx, {
    sessionId, method: "card", idempotencyKey: `sale-${sessionId}-2`, lines: [{ itemId: i.switch2, qty: 4 }, { itemId: i.socketBox, qty: 1 }],
  }));
  const customerSale = await cashier((tx, ctx) => sell(tx, ctx, {
    sessionId, method: "cash", customerId, idempotencyKey: `sale-${sessionId}-3`, lines: [{ itemId: i.led18, qty: 6 }, { itemId: i.switch1, qty: 8 }],
  }));
  const lastUnit = await cashier((tx, ctx) => sell(tx, ctx, {
    sessionId, method: "cash", idempotencyKey: `sale-${sessionId}-4`, lines: [{ itemId: i.flood50, qty: 1 }],
  }));
  // The same request sent again after a dropped connection: no second sale.
  const retried = await cashier((tx, ctx) => sell(tx, ctx, {
    sessionId, method: "cash", idempotencyKey: `sale-${sessionId}-4`, lines: [{ itemId: i.flood50, qty: 1 }],
  }));
  const cashIn = [cashSale, customerSale, lastUnit].reduce((s, x) => s + x.total, 0);
  const close = await cashier((tx, ctx) => closeSession(tx, ctx, sessionId, EGP(500) + cashIn - EGP(1)));
  return { sessionId, cashSale, cardSale, customerSale, lastUnit, retried, close };
}

export interface Sales { so: { id: string; number: string }; invoice: { id: string; number: string; total: number }; paymentId: string; soCancelled: { id: string; number: string } }

/** A contractor's order: quote → confirmed (stock held) → delivered → invoiced → part paid. */
export async function contractorOrder(shop: Shop): Promise<Sales> {
  const mgr = runAs(shop.team.managerA.id, shop.orgId);
  const owner = runAs(shop.owner.id, shop.orgId);
  const i = shop.items;
  const so = await mgr((tx, ctx) => createQuote(tx, ctx, {
    customerId: shop.customers.contractor, warehouseId: shop.whA, notes: "توريد موقع عمارة المستقبل",
    lines: [{ itemId: i.led18, qty: 20 }, { itemId: i.switch1, qty: 30 }, { itemId: i.cable3roll, qty: 2 }, { itemId: i.install, qty: 5 }],
  }));
  await mgr((tx, ctx) => confirmSalesOrder(tx, ctx, so.id));
  await mgr((tx, ctx) => deliverSalesOrder(tx, ctx, so.id));
  const invoice = await owner((tx, ctx) => invoiceSalesOrder(tx, ctx, so.id));
  const pay = await owner((tx, ctx) => recordPayment(tx, ctx, { invoiceId: invoice.id, amount: EGP(3000), method: "transfer", idempotencyKey: `pay-${invoice.id}-1` }));

  const soCancelled = await mgr((tx, ctx) => createQuote(tx, ctx, {
    customerId: shop.customers.walkIn, warehouseId: shop.whA, notes: "عرض سعر اتلغى (مثال)", lines: [{ itemId: i.led9, qty: 10 }],
  }));
  await mgr((tx, ctx) => confirmSalesOrder(tx, ctx, soCancelled.id));
  await mgr((tx, ctx) => cancelSalesOrder(tx, ctx, soCancelled.id));
  return { so, invoice: { id: invoice.id, number: invoice.number, total: invoice.total }, paymentId: pay.paymentId, soCancelled };
}

export const newKey = () => randomUUID();

// ---------------------------------------------------- an existing demo shop --

/** Reads an already built shop back from its database (for adding examples without rebuilding it). */
export async function loadShop(ownerId: string, ownerEmail: string, teamDomain: string): Promise<Shop> {
  const orgs = await withUser(ownerId, (tx) => tx.query<{ org_id: string }>(
    "SELECT m.org_id FROM memberships m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = $1 AND o.name = $2", [ownerId, SHOP_NAME]));
  const orgId = orgs.rows[0]?.org_id;
  if (!orgId) throw new Error(`${ownerEmail} has no "${SHOP_NAME}"`);
  return runAs(ownerId, orgId)(async (tx) => {
    const one = async (sql: string, p: unknown[] = []) => (await tx.query<{ id: string }>(sql, p)).rows[0]!.id;
    const branchA = await one("SELECT id FROM branches WHERE name = 'فرع التجمع الخامس'");
    const branchB = await one("SELECT id FROM branches WHERE name = 'فرع مدينة نصر'");
    const team = {} as Shop["team"];
    for (const key of ["admin", "managerA", "managerB", "cashierA", "accountant"] as const) {
      const email = `${key.toLowerCase()}@${teamDomain}`;
      const u = (await tx.query<{ id: string; name: string }>("SELECT u.id, u.name FROM users u JOIN memberships m ON m.user_id = u.id WHERE u.email = $1", [email])).rows[0]!;
      team[key] = { id: u.id, email, name: u.name, role: key };
    }
    const items = {} as Shop["items"];
    for (const it of ITEMS) items[it.key] = await one("SELECT id FROM items WHERE sku = $1", [it.sku]);
    items.install = await one("SELECT id FROM items WHERE kind = 'service' ORDER BY created_at LIMIT 1");
    return {
      orgId, branchA, branchB,
      whA: await one("SELECT id FROM warehouses WHERE branch_id = $1", [branchA]),
      whB: await one("SELECT id FROM warehouses WHERE branch_id = $1", [branchB]),
      owner: { id: ownerId, email: ownerEmail, name: "", role: "owner" },
      team, items,
      suppliers: { nour: await one("SELECT id FROM suppliers WHERE phone = '01000000101'"), amal: await one("SELECT id FROM suppliers WHERE phone = '01000000102'") },
      customers: { contractor: await one("SELECT id FROM customers WHERE phone = '01000000201'"), walkIn: await one("SELECT id FROM customers WHERE phone = '01000000202'") },
      registerA: await one("SELECT id FROM pos_registers WHERE warehouse_id = (SELECT id FROM warehouses WHERE branch_id = $1) ORDER BY created_at LIMIT 1", [branchA]),
    };
  });
}

/**
 * Examples of the newer functions, added to a shop without changing or
 * deleting what is there. Each step is skipped when its example already
 * exists, so this can run again safely. Returns what it added.
 */
export async function newFeatureExamples(shop: Shop): Promise<string[]> {
  const owner = runAs(shop.owner.id, shop.orgId);
  const cashier = runAs(shop.team.cashierA.id, shop.orgId);
  const acc = runAs(shop.team.accountant.id, shop.orgId);
  const i = shop.items;
  const done: string[] = [];
  const n = async (sql: string, p: unknown[]) => owner(async (tx) => (await tx.query<{ n: number }>(sql, p)).rows[0]!.n);

  // 1. A price change, kept in the item's history; old receipts keep their price.
  if (await n("SELECT count(*)::int AS n FROM item_price_changes WHERE item_id = $1 AND old_price IS NOT NULL", [i.led18]) === 0) {
    await owner((tx, ctx) => changeItemPrice(tx, ctx, { itemId: i.led18, newPrice: EGP(90), reason: "زيادة سعر المورد (مثال)" }));
    done.push("price of LED 18 W: 85 → 90 EGP, for new sales only");
  }
  // 2. Cable sold by the metre with fractions.
  if (await n("SELECT qty_decimals::int AS n FROM items WHERE id = $1", [i.cable2]) === 0) {
    await owner((tx, ctx) => setItemDecimals(tx, ctx, i.cable2, 2));
    done.push("2 mm cable now sold in fractions of a metre (2 decimals)");
  }
  // 3. A cashier sale of 2.5 m, and 4. two returns of it (posting stays off).
  let saleId = await owner(async (tx) => (await tx.query<{ id: string }>(
    "SELECT sale_id AS id FROM pos_sale_lines WHERE item_id = $1 AND qty = 2.5 LIMIT 1", [i.cable2])).rows[0]?.id);
  if (!saleId) {
    const open = await owner(async (tx) => (await tx.query<{ id: string }>(
      "SELECT id FROM pos_sessions WHERE register_id = $1 AND status = 'open'", [shop.registerA])).rows[0]?.id);
    const sessionId = open ?? await cashier((tx, ctx) => openSession(tx, ctx, shop.registerA, EGP(300)));
    const sale = await cashier((tx, ctx) => sell(tx, ctx, {
      sessionId, method: "cash", customerId: shop.customers.walkIn, idempotencyKey: `demo-cable-${sessionId}`, lines: [{ itemId: i.cable2, qty: 2.5 }],
    }));
    saleId = sale.id;
    done.push(`cashier sale ${sale.number}: 2.5 m of cable for ${(sale.total / 100).toFixed(2)} EGP (printable receipt)`);
    if (!open) {
      const expected = await cashier(async (tx) => (await tx.query<{ n: number }>(
        "SELECT (opening_cash + coalesce((SELECT sum(total) FROM pos_sales WHERE session_id = $1 AND method = 'cash'), 0))::bigint AS n FROM pos_sessions WHERE id = $1", [sessionId])).rows[0]!.n);
      await cashier((tx, ctx) => closeSession(tx, ctx, sessionId, Number(expected)));
    }
  }
  if (await n("SELECT count(*)::int AS n FROM return_documents", []) === 0) {
    const lines = await cashier((tx, ctx) => returnableLines(tx, ctx, "pos_sale", saleId!));
    const lineId = lines.lines[0]!.sourceLineId;
    const a = await cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: saleId!, reason: "العميل اشترى زيادة (مثال)", lines: [{ sourceLineId: lineId, qty: 1, condition: "sellable" }] }));
    await cashier((tx, ctx) => submitReturn(tx, ctx, a.id));
    await owner((tx, ctx) => approveReturn(tx, ctx, a.id, "سليم ومتغلّف (مثال)"));
    const b = await cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: saleId!, reason: "جزء مقطوع (مثال)", lines: [{ sourceLineId: lineId, qty: 0.5 }] }));
    await cashier((tx, ctx) => submitReturn(tx, ctx, b.id));
    done.push(`returns ${a.number} (approved, not posted: the return policy is not approved yet) and ${b.number} (waiting for review, needs inspection)`);
  }
  // 5. The real bank balance next to the book balance.
  if (await n("SELECT count(*)::int AS n FROM bank_statement_balances", []) === 0) {
    const book = await acc((tx) => bookBalance(tx, "1102"));
    const today = await acc((tx) => orgToday(tx));
    await acc((tx, ctx) => recordBankStatement(tx, ctx, { statementDate: today, balance: book - EGP(75), note: "مصاريف بنك لسه ماتقيّدتش (مثال)" }));
    done.push("bank statement balance 75 EGP below the books (bank fees not yet entered)");
  }
  return done;
}
