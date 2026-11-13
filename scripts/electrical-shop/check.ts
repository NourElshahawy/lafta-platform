// Business flow check for an electrical tools shop, end to end, on a
// throwaway database. It builds the shop, runs the whole journey (purchases,
// CRM, cashier, customer order, stock, books, reports) and the edge cases
// (concurrency, retries, failures half way, permissions, other companies,
// duplicates, bad numbers, fractions, returns, prices, receipts, cash and
// bank limits, cancel and repeat, a closed period), and writes what it expected, what happened and the evidence.
//
//   npx tsx scripts/electrical-shop/check.ts [output-dir]
//
// It always works on its own database, lafta_flow_check, which it drops and
// recreates (ADMIN_DATABASE_URL). It refuses any other name, so it can never
// touch the app database, lafta_test or the demo. No paid service is called.
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { execSync } from "node:child_process";
import { Pool } from "pg";
import { ZodError } from "zod";
import { bootstrap } from "../bootstrap-db";
import { migrate } from "../migrate";
import { setPool, withNewOrg, withOrg, withUser, type Ctx, type Tx } from "@/server/kernel/db";
import { AppError } from "@/server/kernel/errors";
import { taxOf } from "@/server/kernel/money";
import { createUser } from "@/modules/identity/service";
import { createOrganization, newOrgId } from "@/modules/orgs/service";
import { addException } from "@/modules/orgs/exceptions";
import { changeItemPrice, createItem, inventoryValue, listItems, setItemDecimals, stockLevels, transferStock } from "@/modules/inventory/service";
import { approveReturn, createReturn, postReturn, refundReturn, returnableLines, submitReturn, updateReturnSettings } from "@/modules/returns/service";
import { fundsOverview, listBalanceExceptions, recordBankStatement, reviewBalanceException } from "@/modules/treasury/service";
import {
  approvePurchaseOrder, cancelPurchaseOrder, createPurchaseOrder, createVendorBill, listPurchaseOrders, paySupplier, receivePurchaseOrder,
} from "@/modules/purchasing/service";
import { closeSession, createRegister, getReceipt, listRegisters, openSession, sell } from "@/modules/pos/service";
import {
  cancelSalesOrder, confirmSalesOrder, createQuote, deliverSalesOrder, invoiceSalesOrder, listSalesOrders,
} from "@/modules/sales/service";
import { getInvoiceDocument, recordPayment } from "@/modules/billing/service";
import { customerTimeline } from "@/modules/crm/service";
import { approveManualEntry, closePeriod, createManualEntry, trialBalance } from "@/modules/ledger/service";
import { balanceSheet, incomeStatement, payables, receivables } from "@/modules/reports/service";
import {
  buyStock, cashierShift, contractorOrder, createShop, crmCustomer, EGP, ITEMS, openingCapital, poLines, runAs,
  type ItemKey, type Run, type Shop,
} from "./shop";

const DB = "lafta_flow_check";

type Status = "PASS" | "FAIL" | "BLOCKED" | "NOT IMPLEMENTED";
type Kind = "bug" | "missing" | "decision" | null;
interface Result {
  id: string; area: string; title: string; expected: string; actual: string; status: Status;
  kind: Kind; decision: string | null; tables: string[]; files: string[]; evidence: unknown;
}
const results: Result[] = [];
function record(r: Omit<Result, "kind" | "decision" | "tables" | "files" | "evidence"> & Partial<Result>) {
  const full: Result = { kind: null, decision: null, tables: [], files: [], evidence: null, ...r };
  results.push(full);
  console.log(`${full.status.padEnd(15)} ${full.id} ${full.title}`);
}

/** Runs fn and returns the error code it failed with, or "ok". */
async function outcome(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return "ok";
  } catch (e) {
    if (e instanceof AppError) return `${e.status} ${e.code}`;
    if (e instanceof ZodError) return `zod: ${e.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`;
    return `error: ${(e as Error).message}`;
  }
}

// ---------------------------------------------------------------- snapshots --
let shop: Shop;
let ownerDbUrl = "";
let owner: Run;
const itemName = (k: ItemKey | "install") => (k === "install" ? "خدمة تركيب" : ITEMS.find((i) => i.key === k)!.name);

async function stockOf(keys: (ItemKey)[], wh = shop.whA) {
  return owner(async (tx) => {
    const r = await tx.query<{ item_id: string; qty: number; reserved: number; value: string }>(
      "SELECT item_id, qty, reserved, value FROM stock_levels WHERE warehouse_id = $1 AND item_id = ANY($2)",
      [wh, keys.map((k) => shop.items[k])],
    );
    const out: Record<string, { qty: number; reserved: number; value: number }> = {};
    for (const k of keys) {
      const row = r.rows.find((x) => x.item_id === shop.items[k]);
      out[itemName(k)] = { qty: row?.qty ?? 0, reserved: row?.reserved ?? 0, value: Number(row?.value ?? 0) };
    }
    return out;
  });
}

async function entriesFor(sourceIds: string[]) {
  return owner(async (tx) => {
    const r = await tx.query<{ id: string; source_type: string; memo: string; status: string; code: string; debit: string; credit: string }>(
      `SELECT e.id, e.source_type, e.memo, e.status, a.code, l.debit, l.credit
         FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id JOIN accounts a ON a.id = l.account_id
        WHERE e.source_id = ANY($1) ORDER BY e.created_at, l.debit DESC, a.code`,
      [sourceIds],
    );
    const by = new Map<string, { source: string; memo: string; status: string; lines: string[]; dr: number; cr: number }>();
    for (const x of r.rows) {
      const e = by.get(x.id) ?? { source: x.source_type, memo: x.memo, status: x.status, lines: [], dr: 0, cr: 0 };
      const d = Number(x.debit), c = Number(x.credit);
      e.lines.push(d ? `Dr ${x.code} ${d / 100}` : `Cr ${x.code} ${c / 100}`);
      e.dr += d; e.cr += c;
      by.set(x.id, e);
    }
    return [...by.values()];
  });
}

/** Net balance per account code (debit minus credit), posted entries only. */
async function balances(): Promise<Record<string, number>> {
  return owner(async (tx, ctx) => Object.fromEntries((await trialBalance(tx, ctx)).map((r) => [r.code, r.debit - r.credit])));
}

async function count(sql: string, params: unknown[] = []): Promise<number> {
  return owner(async (tx) => Number((await tx.query<{ n: string }>(sql, params)).rows[0]!.n));
}

const pounds = (p: number) => p / 100;
const cost = (k: ItemKey) => ITEMS.find((i) => i.key === k)!.cost;
const price = (k: ItemKey) => ITEMS.find((i) => i.key === k)!.salePrice;

// ------------------------------------------------------------- integrity --
async function integrity(label: string) {
  const unbalanced = await count(
    `SELECT count(*) AS n FROM (SELECT entry_id FROM journal_lines GROUP BY entry_id HAVING sum(debit) <> sum(credit)) x`,
  );
  const tb = await owner((tx, ctx) => trialBalance(tx, ctx));
  const dr = tb.reduce((s, r) => s + r.debit, 0);
  const cr = tb.reduce((s, r) => s + r.credit, 0);
  const levelsVsMoves = await count(
    `SELECT count(*) AS n FROM stock_levels l
       LEFT JOIN (SELECT item_id, warehouse_id, sum(qty) AS q, sum(value) AS v FROM stock_moves GROUP BY 1, 2) m
         ON m.item_id = l.item_id AND m.warehouse_id = l.warehouse_id
      WHERE l.qty <> coalesce(m.q, 0) OR l.value <> coalesce(m.v, 0)`,
  );
  const negative = await count("SELECT count(*) AS n FROM stock_levels WHERE qty < 0 OR reserved < 0 OR reserved > qty OR value < 0");
  const bal = await balances();
  const invValue = await owner((tx, ctx) => inventoryValue(tx, ctx));
  const ok = unbalanced === 0 && dr === cr && levelsVsMoves === 0 && negative === 0 && (bal["1301"] ?? 0) === invValue;
  return {
    ok,
    evidence: {
      label, unbalancedEntries: unbalanced, trialBalance: { debit: pounds(dr), credit: pounds(cr) },
      stockLevelsNotMatchingMoves: levelsVsMoves, negativeOrOverReserved: negative,
      inventoryAccount1301: pounds(bal["1301"] ?? 0), inventoryValueFromStock: pounds(invValue),
    },
  };
}

// ==================================================================== main ==
async function main() {
  const outDir = path.resolve(process.argv[2] ?? "flow-check-output");
  const base = new URL(process.env.DATABASE_URL ?? "postgres://lafta_app:lafta_app@localhost:5432/lafta");
  const ownerBase = new URL(process.env.OWNER_DATABASE_URL ?? "postgres://lafta_owner:lafta_owner@localhost:5432/lafta");
  base.pathname = `/${DB}`;
  ownerBase.pathname = `/${DB}`;
  if (base.pathname !== `/${DB}`) throw new Error("refusing: not the flow check database");
  await bootstrap({
    adminUrl: process.env.ADMIN_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres",
    dbName: DB, ownerPassword: "lafta_owner", appPassword: "lafta_app", reset: true,
  });
  await migrate(ownerBase.toString(), () => {});
  ownerDbUrl = ownerBase.toString();
  const pool = new Pool({ connectionString: base.toString(), max: 12 });
  setPool(pool);
  const commit = execSync("git rev-parse HEAD").toString().trim();
  const startedAt = new Date().toISOString();

  // --------------------------------------------------------------- J-01 --
  shop = await createShop({ ownerEmail: "owner@flow-check.example.com", ownerName: "مالك تجريبي", ownerPassword: `Flow-${randomBytes(9).toString("base64url")}`, teamDomain: "flow-check.example.com" });
  owner = runAs(shop.owner.id, shop.orgId);
  const mgr = runAs(shop.team.managerA.id, shop.orgId);
  const mgrB = runAs(shop.team.managerB.id, shop.orgId);
  const cashier = runAs(shop.team.cashierA.id, shop.orgId);
  const acc = runAs(shop.team.accountant.id, shop.orgId);
  const i = shop.items;

  const setup = await owner(async (tx) => (await tx.query(
    `SELECT (SELECT name FROM organizations) AS company, (SELECT business_type FROM organizations) AS activity,
            (SELECT json_agg(name ORDER BY created_at) FROM branches) AS branches,
            (SELECT json_agg(w.name || ' ← ' || b.name) FROM warehouses w JOIN branches b ON b.id = w.branch_id) AS warehouses,
            (SELECT json_agg(r.key || coalesce(' @' || b.name, ' (كل الفروع)') ORDER BY r.key)
               FROM role_assignments ra JOIN roles r ON r.id = ra.role_id LEFT JOIN branches b ON b.id = ra.branch_id) AS roles`,
  )).rows[0]);
  record({
    id: "J-01", area: "Setup", title: "Company, branches, warehouses, team with different permissions",
    expected: "Company with primary activity, 2 branches each with a warehouse, owner + admin + 2 branch managers + branch cashier + accountant",
    actual: `Created. Activity is "retail" (محل بيع): the starting activity list has no "electrical tools" entry.`,
    status: "PASS", kind: "decision", decision: "The final activity list is an open question (D-ORG-002 list); 'electrical tools' is not in the starting list.",
    tables: ["organizations", "branches", "warehouses", "memberships", "role_assignments", "roles"],
    files: ["src/modules/orgs/service.ts", "src/modules/orgs/activities.ts", "src/modules/inventory/service.ts"], evidence: setup,
  });

  // --------------------------------------------------------------- J-02 --
  const items = await owner((tx, ctx) => listItems(tx, ctx));
  record({
    id: "J-02", area: "Products", title: "Bulbs, cables and switches with different units, prices and costs",
    expected: "Items with units قطعة/متر/لفة/علبة, sale price and 14% tax; cost known per item",
    actual: "8 stock items + 1 service created with their units and prices. An item has no cost field: cost exists only after goods are received (weighted average from receipts).",
    status: "PASS", kind: "decision",
    decision: "Is a standard/list cost on the item card needed (for quotes and margins before the first receipt)? Today cost comes only from receipts.",
    tables: ["items"], files: ["src/modules/inventory/service.ts"],
    evidence: items.map((x) => ({ name: x.name, unit: x.unit, kind: x.kind, salePrice: pounds(x.salePrice), taxBp: x.taxBp })),
  });

  // --------------------------------------------------------------- J-03 --
  const mgrApprove = await (async () => {
    const po = await mgr((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: shop.suppliers.nour, warehouseId: shop.whA, lines: [{ itemId: i.led9, qty: 1, unitCost: 1 }] }));
    const o = await outcome(() => mgr((tx, ctx) => approvePurchaseOrder(tx, ctx, po.id)));
    await mgr((tx, ctx) => cancelPurchaseOrder(tx, ctx, po.id));
    return o;
  })();
  await openingCapital(shop);
  const balBefore = await balances();
  const stockBefore = await stockOf(["led9", "led18", "cable2", "switch1", "switch2", "socketBox", "flood50", "cable3roll"]);
  const p = await buyStock(shop);
  const stockAfterBuy = await stockOf(["led9", "led18", "cable2", "switch1", "switch2", "socketBox", "flood50", "cable3roll"]);
  const balAfterBuy = await balances();
  const po1Value = EGP(28) * 100 + EGP(55) * 50 + EGP(11.5) * 500 + EGP(20) * 80 + EGP(32) * 40 + EGP(260) * 10 + EGP(300) * 1;
  const po1Tax = taxOf(EGP(28) * 100, 1400) + taxOf(EGP(55) * 50, 1400) + taxOf(EGP(11.5) * 500, 1400) + taxOf(EGP(20) * 80, 1400)
    + taxOf(EGP(32) * 40, 1400) + taxOf(EGP(260) * 10, 1400) + taxOf(EGP(300), 1400);
  const buyEntries = await entriesFor([p.grn1.receiptId, p.bill1.id, p.pay1]);
  const j03ok = mgrApprove.startsWith("403") && p.grn1.value === po1Value && p.bill1.total === po1Value + po1Tax
    && stockAfterBuy[itemName("led9")]!.qty === 100 && stockAfterBuy[itemName("led9")]!.value === EGP(28) * 100
    && buyEntries.every((e) => e.dr === e.cr) && buyEntries.length === 3;
  record({
    id: "J-03", area: "Purchasing", title: "Supplier → PO → approval → receipt → supplier bill → payment; stock and accounts",
    expected: `Branch manager cannot approve; owner approves; stock +qty at cost; Dr 1301 / Cr 2102 ${pounds(po1Value)}; bill Dr 2102 + Dr 1401 VAT / Cr 2101 ${pounds(po1Value + po1Tax)}; payment Dr 2101 / Cr 1102`,
    actual: `Manager approve → ${mgrApprove}. Receipt ${p.grn1.number} = ${pounds(p.grn1.value)}; bill = ${pounds(p.bill1.total)}; 3 balanced entries.`,
    status: j03ok ? "PASS" : "FAIL",
    tables: ["suppliers", "purchase_orders", "purchase_order_lines", "goods_receipts", "goods_receipt_lines", "stock_levels", "stock_moves", "vendor_bills", "vendor_bill_lines", "supplier_payments", "journal_entries", "journal_lines"],
    files: ["src/modules/purchasing/service.ts", "src/modules/inventory/service.ts", "src/modules/ledger/service.ts"],
    evidence: { stockBefore, stockAfter: stockAfterBuy, entries: buyEntries,
      balanceChange: Object.fromEntries(["1301", "1401", "2101", "2102", "1102"].map((c) => [c, pounds((balAfterBuy[c] ?? 0) - (balBefore[c] ?? 0))])) },
  });

  // --------------------------------------------------------------- J-04 --
  const po2 = await owner(async (tx) => (await tx.query("SELECT status, (SELECT json_agg(json_build_object('qty', qty, 'received', received_qty, 'billed', billed_qty)) FROM purchase_order_lines WHERE po_id = $1) AS lines FROM purchase_orders WHERE id = $1", [p.po2.id])).rows[0]);
  const part = await entriesFor([p.grn2a.receiptId, p.bill2a.id, p.grn2b.receiptId, p.bill2b.id]);
  const j04ok = p.grn2a.value === EGP(1200) * 4 && p.grn2b.value === EGP(1200) * 6 && p.bill2a.total === EGP(1200) * 4 + taxOf(EGP(1200) * 4, 1400)
    && po2.status === "received" && part.length === 4 && (balAfterBuy["2102"] ?? 0) === 0;
  record({
    id: "J-04", area: "Purchasing", title: "Partial receipt and partial bill (acceptance AT-06)",
    expected: "Receive 4 of 10, bill 4, receive 6, bill 6: stock and payable grow in parts, one entry per step, 2102 back to 0",
    actual: `PO status ${po2.status}; entries ${part.length}; 2102 balance ${pounds(balAfterBuy["2102"] ?? 0)}`,
    status: j04ok ? "PASS" : "FAIL", tables: ["purchase_order_lines", "goods_receipts", "vendor_bills"], files: ["src/modules/purchasing/service.ts"],
    evidence: { po2, entries: part },
  });

  // --------------------------------------------------------------- J-05 --
  const crm = await crmCustomer(shop);
  const pos = await cashierShift(shop, crm.customerId);
  const timeline = await owner((tx, ctx) => customerTimeline(tx, ctx, crm.customerId));
  const posLinked = await count("SELECT count(*) AS n FROM pos_sales WHERE customer_id = $1", [crm.customerId]);
  const showsSale = timeline.some((e) => e.title === pos.customerSale.number || e.detail.includes(String(pos.customerSale.total)));
  record({
    id: "J-05", area: "CRM", title: "CRM customer (from a lead) linked to their purchases",
    expected: "Lead → qualified → customer + deal; the customer's cashier purchase appears on the customer's timeline",
    actual: `Lead converted; the sale is stored with customer_id (${posLinked} row), but the CRM timeline shows ${timeline.length} events and ${showsSale ? "includes" : "does NOT include"} the cashier sale.`,
    status: showsSale ? "PASS" : "FAIL", kind: showsSale ? null : "bug",
    tables: ["crm_leads", "customers", "crm_opportunities", "crm_activities", "pos_sales"], files: ["src/modules/crm/service.ts", "src/modules/pos/service.ts"],
    evidence: { timeline, posSalesWithCustomer: posLinked },
  });

  // --------------------------------------------------------------- J-06 --
  const posEntries = await entriesFor([pos.cashSale.id, pos.cardSale.id, pos.customerSale.id, pos.lastUnit.id]);
  const exp1Sub = price("led9") * 3 + price("cable2") * 10;
  const exp1Tax = taxOf(price("led9") * 3, 1400) + taxOf(price("cable2") * 10 - EGP(5), 1400);
  const exp1Cost = cost("led9") * 3 + cost("cable2") * 10;
  const j06ok = pos.cashSale.subtotal === exp1Sub && pos.cashSale.discount === EGP(5) && pos.cashSale.tax === exp1Tax
    && pos.cashSale.total === exp1Sub - EGP(5) + exp1Tax && pos.cashSale.cost === exp1Cost && posEntries.length === 4 && posEntries.every((e) => e.dr === e.cr);
  record({
    id: "J-06", area: "POS", title: "Cash sale and card sale at the cashier, with discount and 14% VAT",
    expected: `Cash sale: subtotal ${pounds(exp1Sub)}, discount 5, VAT ${pounds(exp1Tax)}, total ${pounds(exp1Sub - EGP(5) + exp1Tax)}, cost ${pounds(exp1Cost)}; one balanced entry each (Dr 1101/1102, Cr 4102, Cr 2201, Dr 5102, Cr 1301)`,
    actual: `Cash ${pos.cashSale.number} total ${pounds(pos.cashSale.total)}; card ${pos.cardSale.number} total ${pounds(pos.cardSale.total)}; ${posEntries.length} entries, all balanced`,
    status: j06ok ? "PASS" : "FAIL", tables: ["pos_sessions", "pos_sales", "pos_sale_lines", "stock_moves", "journal_entries"],
    files: ["src/modules/pos/service.ts"], evidence: { cashSale: pos.cashSale, cardSale: pos.cardSale, entries: posEntries },
  });
  const receipt = await cashier((tx, ctx) => getReceipt(tx, ctx, pos.cashSale.id));
  const receiptOk = !receipt.rebuilt && receipt.snapshot.kind === "pos_receipt" && receipt.snapshot.number === pos.cashSale.number
    && receipt.snapshot.lines.length === 2 && receipt.snapshot.total === pos.cashSale.total;
  const receiptOther = await outcome(() => runAs(shop.team.managerB.id, shop.orgId)((tx, ctx) => getReceipt(tx, ctx, pos.cashSale.id)));
  record({
    id: "J-06b", area: "POS", title: "Receipt printed or shown to the customer",
    expected: "After a sale the cashier can show or print a receipt (shop name, number, lines, VAT, total), kept as issued; other branches cannot open it",
    actual: `Receipt ${receipt.snapshot.number}: ${receipt.snapshot.lines.length} lines, VAT ${pounds(receipt.snapshot.tax)}, total ${pounds(receipt.snapshot.total)}, stored when sold (rebuilt: ${receipt.rebuilt}); branch B manager → ${receiptOther}. Page /app/erp/pos/receipts/:id with a print button; marked as an internal receipt, not an Egyptian Tax Authority e-receipt.`,
    status: receiptOk && receiptOther.startsWith("403") ? "PASS" : "FAIL",
    tables: ["pos_sales.snapshot"], files: ["src/modules/pos/service.ts", "src/server/kernel/document.ts", "src/app/app/erp/pos/receipts/[saleId]/page.tsx"],
    decision: "The ETA e-receipt (tax number, QR, submission) is not built and needs the accountant; it may involve a paid or registered service (D-COST-001).",
    evidence: { snapshot: receipt.snapshot },
  });

  // --------------------------------------------------------------- J-07 --
  const flood = await stockOf(["flood50"]);
  const sameSale = pos.retried.id === pos.lastUnit.id;
  const lastSalesCount = await count("SELECT count(*) AS n FROM pos_sales WHERE idempotency_key = $1", [`sale-${pos.sessionId}-4`]);
  const oversell = await (async () => {
    const sid = await cashier((tx, ctx) => openSession(tx, ctx, shop.registerA, 0));
    const o = await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: sid, method: "cash", lines: [{ itemId: i.flood50, qty: 1 }] })));
    await cashier((tx, ctx) => closeSession(tx, ctx, sid, 0));
    return o;
  })();
  record({
    id: "E-01", area: "Inventory", title: "Selling the last unit, then trying to sell it again",
    expected: "Last unit sells (stock 0, value 0); the next sale is refused (no negative stock)",
    actual: `Stock after: ${JSON.stringify(flood[itemName("flood50")])}; next sale → ${oversell}`,
    status: flood[itemName("flood50")]!.qty === 0 && flood[itemName("flood50")]!.value === 0 && oversell.startsWith("409 insufficient_stock") ? "PASS" : "FAIL",
    tables: ["stock_levels"], files: ["src/modules/inventory/service.ts"], evidence: { flood, oversell },
  });
  record({
    id: "E-03a", area: "POS", title: "Same sale sent again after a connection problem (sequential retry)",
    expected: "The retry returns the first sale; one sale row, stock taken once, one entry",
    actual: `Retry returned ${sameSale ? "the same sale" : "a different sale"}; rows with that key: ${lastSalesCount}`,
    status: sameSale && lastSalesCount === 1 ? "PASS" : "FAIL", tables: ["pos_sales"], files: ["src/modules/pos/service.ts"],
  });
  const closeEntries = await entriesFor([pos.sessionId]);
  record({
    id: "E-14", area: "POS", title: "Closing the cashier shift with 1 EGP short (acceptance AT-11)",
    expected: "Expected cash = opening + cash sales only (card not mixed in); 1 EGP short posts Dr 5104 / Cr 1101",
    actual: `expected ${pounds(pos.close.expected)}, counted ${pounds(pos.close.counted)}, difference ${pounds(pos.close.difference)}`,
    status: pos.close.difference === -EGP(1) && pos.close.expected === EGP(500) + pos.cashSale.total + pos.customerSale.total + pos.lastUnit.total && closeEntries.length === 1 ? "PASS" : "FAIL",
    tables: ["pos_sessions", "journal_entries"], files: ["src/modules/pos/service.ts"], evidence: { close: pos.close, entries: closeEntries },
  });

  // --------------------------------------------------------------- J-08 --
  const soBefore = await stockOf(["led18", "switch1", "cable3roll"]);
  const sales = await contractorOrder(shop);
  const soAfter = await stockOf(["led18", "switch1", "cable3roll"]);
  const soEntries = await entriesFor([sales.so.id, sales.invoice.id, sales.paymentId]);
  const soSub = price("led18") * 20 + price("switch1") * 30 + price("cable3roll") * 2 + EGP(150) * 5;
  const soTax = taxOf(price("led18") * 20, 1400) + taxOf(price("switch1") * 30, 1400) + taxOf(price("cable3roll") * 2, 1400) + taxOf(EGP(150) * 5, 1400);
  const cancelledReserved = await stockOf(["led9"]);
  const rec = await owner((tx, ctx) => receivables(tx, ctx));
  const j08ok = sales.invoice.total === soSub + soTax && soAfter[itemName("led18")]!.qty === soBefore[itemName("led18")]!.qty - 20
    && soEntries.length === 3 && soEntries.every((e) => e.dr === e.cr) && cancelledReserved[itemName("led9")]!.reserved === 0;
  record({
    id: "J-08", area: "Sales", title: "Customer order: quote → confirm (stock held) → deliver (COGS) → invoice (VAT) → part payment",
    expected: `Invoice ${pounds(soSub + soTax)} (incl. installation service, no stock); delivery Dr 5102 / Cr 1301; invoice Dr 1201 / Cr 4102 / Cr 2201; payment Dr 1102 / Cr 1201; cancelled order releases its hold`,
    actual: `Invoice ${sales.invoice.number} = ${pounds(sales.invoice.total)}; ${soEntries.length} entries; led9 reserved after cancel = ${cancelledReserved[itemName("led9")]!.reserved}`,
    status: j08ok ? "PASS" : "FAIL", tables: ["sales_orders", "sales_order_lines", "invoices", "invoice_lines", "payments", "stock_levels"],
    files: ["src/modules/sales/service.ts", "src/modules/billing/service.ts"],
    evidence: { stockBefore: soBefore, stockAfter: soAfter, entries: soEntries, receivables: rec },
  });
  const invDoc = await owner((tx, ctx) => getInvoiceDocument(tx, ctx, sales.invoice.id));
  const invOk = !invDoc.rebuilt && invDoc.snapshot.kind === "invoice" && invDoc.snapshot.total === sales.invoice.total && invDoc.snapshot.lines.length === 4;
  record({
    id: "J-08b", area: "Sales", title: "Customer invoice shown or printed",
    expected: "An invoice page the shop can print, with the lines, VAT, total and payments so far, kept as issued",
    actual: `Invoice ${invDoc.snapshot.number}: ${invDoc.snapshot.lines.length} lines, total ${pounds(invDoc.snapshot.total)}, paid ${pounds(invDoc.paid)}, stored when issued (rebuilt: ${invDoc.rebuilt}). Page /app/erp/invoices/:id with a print button; marked internal, not an ETA e-invoice.`,
    status: invOk ? "PASS" : "FAIL", tables: ["invoices.snapshot"], files: ["src/modules/billing/service.ts", "src/app/app/erp/invoices/[invoiceId]/page.tsx"],
    decision: "The Egyptian e-invoice (ETA) is not built: it needs the accountant and possibly a registered or paid service (D-COST-001).",
    evidence: { snapshot: invDoc.snapshot, payments: invDoc.payments },
  });

  // --------------------------------------------------------------- J-09 --
  const bal = await balances();
  const revenueExpected = [pos.cashSale, pos.cardSale, pos.customerSale, pos.lastUnit].reduce((s, x) => s + x.subtotal - x.discount, 0) + soSub;
  const vatOutExpected = [pos.cashSale, pos.cardSale, pos.customerSale, pos.lastUnit].reduce((s, x) => s + x.tax, 0) + soTax;
  const cogsExpected = [pos.cashSale, pos.cardSale, pos.customerSale, pos.lastUnit].reduce((s, x) => s + x.cost, 0)
    + (await count("SELECT cost AS n FROM sales_orders WHERE id = $1", [sales.so.id]));
  const vatInExpected = p.bill1.total - po1Value + (p.bill2a.total - EGP(1200) * 4) + (p.bill2b.total - EGP(1200) * 6);
  const integ = await integrity("after the journey");
  const accChecks = {
    "4102 sales revenue": [-(bal["4102"] ?? 0), revenueExpected],
    "2201 VAT payable": [-(bal["2201"] ?? 0), vatOutExpected],
    "5102 cost of goods sold": [bal["5102"] ?? 0, cogsExpected],
    "1401 VAT receivable": [bal["1401"] ?? 0, vatInExpected],
    "2102 received not billed": [bal["2102"] ?? 0, 0],
    "2101 payable": [-(bal["2101"] ?? 0), p.bill1.total + p.bill2a.total + p.bill2b.total - EGP(10000)],
    "1201 receivable": [bal["1201"] ?? 0, sales.invoice.total - EGP(3000)],
    "5104 cash short": [bal["5104"] ?? 0, EGP(1)],
  } as Record<string, [number, number]>;
  const accOk = integ.ok && Object.values(accChecks).every(([a, b]) => a === b);
  record({
    id: "J-09", area: "Accounting", title: "Purchase and sale entries, COGS, VAT, balances; every entry balanced",
    expected: "Each account equals the sum of the original documents; all entries balanced; inventory account = stock value",
    actual: Object.entries(accChecks).map(([k, [a, b]]) => `${k}: books ${pounds(a)} vs documents ${pounds(b)}`).join("; "),
    status: accOk ? "PASS" : "FAIL", tables: ["journal_entries", "journal_lines", "accounts", "stock_levels"],
    files: ["src/modules/ledger/service.ts"], evidence: { integrity: integ.evidence, accounts: Object.fromEntries(Object.entries(accChecks).map(([k, [a, b]]) => [k, { books: pounds(a), documents: pounds(b) }])) },
  });

  // --------------------------------------------------------------- J-10 --
  const today = await owner(async (tx) => (await tx.query<{ d: string }>("SELECT to_char(now() AT TIME ZONE (SELECT timezone FROM organizations), 'YYYY-MM-DD') AS d")).rows[0]!.d);
  const monthStart = `${today.slice(0, 8)}01`;
  const is = await owner((tx, ctx) => incomeStatement(tx, ctx, monthStart, today));
  const bs = await owner((tx, ctx) => balanceSheet(tx, ctx, today));
  const pay = await owner((tx, ctx) => payables(tx, ctx));
  const recv = await owner((tx, ctx) => receivables(tx, ctx));
  const sumAge = (rows: unknown[]) => (rows as Record<string, unknown>[]).reduce((s, r) => s + Number(r.total ?? r.due ?? r.amount ?? 0), 0);
  const netExpected = revenueExpected - cogsExpected - EGP(1);
  const repOk = is.totalRevenue === revenueExpected && is.netIncome === netExpected && bs.totalAssets === bs.totalLiabilitiesAndEquity;
  record({
    id: "J-10", area: "Reports", title: "Reports compared with the original transactions",
    expected: `Income statement revenue ${pounds(revenueExpected)}, net ${pounds(netExpected)}; balance sheet balances; receivable/payable lists match open documents`,
    actual: `Revenue ${pounds(is.totalRevenue)}, expenses ${pounds(is.totalExpenses)}, net ${pounds(is.netIncome)}; assets ${pounds(bs.totalAssets)} = liabilities+equity ${pounds(bs.totalLiabilitiesAndEquity)}`,
    status: repOk ? "PASS" : "FAIL", tables: ["journal_lines", "invoices", "vendor_bills"], files: ["src/modules/reports/service.ts"],
    evidence: { incomeStatement: is, balanceSheet: { totalAssets: pounds(bs.totalAssets), totalLiabilitiesAndEquity: pounds(bs.totalLiabilitiesAndEquity), currentEarnings: pounds(bs.currentEarnings) }, receivables: recv, payables: pay, sumAgeingRaw: { recv: sumAge(recv), pay: sumAge(pay) } },
  });

  // ============================================================ edge cases ==
  // Two registers sell the very last unit at the same moment.
  const reg2 = await owner((tx, ctx) => createRegister(tx, ctx, { name: "كاشير 2 - التجمع", warehouseId: shop.whA }));
  const flood100 = await owner((tx, ctx) => createItem(tx, ctx, { name: "كشاف LED 100 وات", unit: "قطعة", salePrice: EGP(900), taxBp: 1400 }));
  const poF = await mgr((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: shop.suppliers.nour, warehouseId: shop.whA, lines: [{ itemId: flood100, qty: 1, unitCost: EGP(600) }] }));
  await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, poF.id));
  const lf = await poLines(mgr, poF.id);
  await mgr((tx, ctx) => receivePurchaseOrder(tx, ctx, poF.id, { lines: [{ lineId: lf.get(flood100)!, qty: 1 }] }));
  const s1 = await cashier((tx, ctx) => openSession(tx, ctx, shop.registerA, 0));
  const s2 = await owner((tx, ctx) => openSession(tx, ctx, reg2, 0));
  const race = await Promise.all([
    outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: flood100, qty: 1 }] }))),
    outcome(() => owner((tx, ctx) => sell(tx, ctx, { sessionId: s2, method: "cash", lines: [{ itemId: flood100, qty: 1 }] }))),
  ]);
  const raceStock = await owner(async (tx) => (await tx.query("SELECT qty, reserved, value FROM stock_levels WHERE item_id = $1", [flood100])).rows[0]);
  const raceSales = await count("SELECT count(*) AS n FROM pos_sale_lines WHERE item_id = $1", [flood100]);
  record({
    id: "E-02", area: "Inventory", title: "Two cashiers sell the last unit at the same moment (acceptance AT-07, cashier side)",
    expected: "Exactly one sale succeeds; the other gets a clear 'not enough stock'; stock 0, never negative",
    actual: `Results: ${race.join(" | ")}; sale lines for the item: ${raceSales}; stock ${JSON.stringify(raceStock)}`,
    status: race.filter((r) => r === "ok").length === 1 && race.some((r) => r.startsWith("409 insufficient_stock")) && raceSales === 1 && raceStock.qty === 0 ? "PASS" : "FAIL",
    tables: ["stock_levels", "pos_sales"], files: ["src/modules/inventory/service.ts", "src/modules/pos/service.ts"], evidence: { race, raceStock },
  });

  // Same sale key twice at the same moment (a double tap or a client retry while the first is still running).
  const dupKey = `double-${Date.now()}`;
  const ledBefore = await stockOf(["led9"]);
  const twin = await Promise.all([0, 1].map(() => outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", idempotencyKey: dupKey, lines: [{ itemId: i.led9, qty: 2 }] })))));
  const ledAfter = await stockOf(["led9"]);
  const twinRows = await count("SELECT count(*) AS n FROM pos_sales WHERE idempotency_key = $1", [dupKey]);
  const twinOk = twin.every((r) => r === "ok") && twinRows === 1 && ledBefore[itemName("led9")]!.qty - ledAfter[itemName("led9")]!.qty === 2;
  record({
    id: "E-03b", area: "POS", title: "The same sale sent twice at the same moment (same key, concurrent)",
    expected: "One sale is recorded and both requests get that sale back (no error shown to the cashier)",
    actual: `Results: ${twin.join(" | ")}; rows: ${twinRows}; stock taken: ${ledBefore[itemName("led9")]!.qty - ledAfter[itemName("led9")]!.qty}`,
    status: twinOk ? "PASS" : "FAIL", kind: twinOk ? null : "bug",
    decision: null, tables: ["pos_sales"], files: ["src/modules/pos/service.ts", "src/server/kernel/errors.ts"],
    evidence: { twin, twinRows, ledBefore, ledAfter, note: "No double sale either way; the question is only what the second request returns." },
  });

  // Same supplier payment key twice at the same moment.
  const payKey = `paytwin-${Date.now()}`;
  const payTwin = await Promise.all([0, 1].map(() => outcome(() => acc((tx, ctx) => paySupplier(tx, ctx, { billId: p.bill1.id, amount: EGP(100), method: "cash", idempotencyKey: payKey })))));
  const payRows = await count("SELECT count(*) AS n FROM supplier_payments WHERE idempotency_key = $1", [payKey]);
  record({
    id: "E-03c", area: "Purchasing", title: "Supplier payment retried at the same moment (acceptance AT-09)",
    expected: "One payment, the rest of the payable correct, both requests answered with that payment",
    actual: `Results: ${payTwin.join(" | ")}; payment rows: ${payRows}`,
    status: payTwin.every((r) => r === "ok") && payRows === 1 ? "PASS" : "FAIL", kind: payTwin.every((r) => r === "ok") ? null : "bug",
    tables: ["supplier_payments"], files: ["src/modules/purchasing/service.ts"], evidence: { payTwin, payRows },
  });

  // Failure half way: the second line of a sale cannot be served.
  const halfBefore = { stock: await stockOf(["led9", "flood50"]), sales: await count("SELECT count(*) AS n FROM pos_sales"), entries: await count("SELECT count(*) AS n FROM journal_entries") };
  const half = await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: 5 }, { itemId: i.flood50, qty: 1 }] })));
  // And a crash after the sale was written but before the transaction finished.
  const crash = await outcome(() => cashier(async (tx, ctx) => {
    await sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: 5 }] });
    throw new Error("simulated crash before commit");
  }));
  const halfAfter = { stock: await stockOf(["led9", "flood50"]), sales: await count("SELECT count(*) AS n FROM pos_sales"), entries: await count("SELECT count(*) AS n FROM journal_entries") };
  const halfOk = half.startsWith("409") && crash.includes("simulated crash") && JSON.stringify(halfBefore) === JSON.stringify(halfAfter);
  record({
    id: "E-04", area: "Integrity", title: "Failure in the middle of a sale (second line short; crash before commit)",
    expected: "Nothing is kept: same stock, no sale row, no entry",
    actual: `Short line → ${half}; crash → ${crash}; before/after identical: ${JSON.stringify(halfBefore) === JSON.stringify(halfAfter)}`,
    status: halfOk ? "PASS" : "FAIL", tables: ["pos_sales", "stock_levels", "journal_entries"], files: ["src/server/kernel/db.ts"],
    evidence: { before: halfBefore, after: halfAfter },
  });

  // Permissions and branch isolation.
  const poB = await mgrB((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: shop.suppliers.nour, warehouseId: shop.whB, lines: [{ itemId: i.led9, qty: 5, unitCost: cost("led9") }] }));
  const regB = await owner((tx, ctx) => createRegister(tx, ctx, { name: "كاشير مدينة نصر", warehouseId: shop.whB }));
  const soB = await mgrB((tx, ctx) => createQuote(tx, ctx, { customerId: shop.customers.walkIn, warehouseId: shop.whB, lines: [{ itemId: i.led9, qty: 1 }] }));
  const perm: Record<string, string> = {
    "cashier creates an item": await outcome(() => cashier((tx, ctx) => createItem(tx, ctx, { name: "x", salePrice: 1 }))),
    "cashier approves a PO": await outcome(() => cashier((tx, ctx) => approvePurchaseOrder(tx, ctx, poB.id))),
    "cashier reads the trial balance": await outcome(() => cashier((tx, ctx) => trialBalance(tx, ctx))),
    "cashier reads the income statement": await outcome(() => cashier((tx, ctx) => incomeStatement(tx, ctx, monthStart, today))),
    "cashier opens a shift in the other branch": await outcome(() => cashier((tx, ctx) => openSession(tx, ctx, regB, 0))),
    "cashier enters a supplier bill": await outcome(() => cashier((tx, ctx) => createVendorBill(tx, ctx, p.po1.id, { supplierRef: "X-1" }))),
    "branch A manager receives the branch B order": await outcome(() => mgr((tx, ctx) => receivePurchaseOrder(tx, ctx, poB.id, { lines: [{ lineId: "00000000-0000-4000-8000-000000000000", qty: 1 }] }))),
    "branch A manager confirms the branch B sales order": await outcome(() => mgr((tx, ctx) => confirmSalesOrder(tx, ctx, soB.id))),
    "branch A manager moves stock out of branch B": await outcome(() => mgr((tx, ctx) => transferStock(tx, ctx, { itemId: i.led9, fromWarehouseId: shop.whB, toWarehouseId: shop.whA, qty: 1 }))),
    "accountant creates a quote": await outcome(() => acc((tx, ctx) => createQuote(tx, ctx, { customerId: shop.customers.walkIn, warehouseId: shop.whA, lines: [{ itemId: i.led9, qty: 1 }] }))),
  };
  const permOk = Object.values(perm).every((v) => v.startsWith("403"));
  const mgrStock = await mgr((tx, ctx) => stockLevels(tx, ctx));
  const mgrSeesB = mgrStock.some((r) => r.warehouseId === shop.whB);
  const mgrSos = await mgr((tx, ctx) => listSalesOrders(tx, ctx));
  const mgrSeesBSo = mgrSos.some((s) => s.id === soB.id);
  const mgrPos = await mgr((tx, ctx) => listPurchaseOrders(tx, ctx));
  const mgrSeesBPo = mgrPos.some((x) => x.id === poB.id);
  const cashierRegs = await cashier((tx, ctx) => listRegisters(tx, ctx));
  const cashierSeesB = cashierRegs.some((r) => r.id === regB);
  record({
    id: "E-05", area: "Permissions", title: "Employees reaching a function or branch without permission",
    expected: "Every attempt is refused with 403 and changes nothing",
    actual: Object.entries(perm).map(([k, v]) => `${k} → ${v}`).join("; "),
    status: permOk ? "PASS" : "FAIL", tables: ["role_assignments", "role_permissions"], files: ["src/server/kernel/access.ts", "src/server/kernel/permissions.ts"], evidence: perm,
  });
  record({
    id: "E-05b", area: "Permissions", title: "Branch A manager's lists: stock and sales orders of branch B",
    expected: "A branch manager sees only their own branch",
    actual: `Stock list shows branch B: ${mgrSeesB ? "YES" : "no"}. Cashier registers list shows branch B: ${cashierSeesB ? "YES" : "no"}. Sales order list shows branch B's order ${soB.number}: ${mgrSeesBSo ? "YES" : "no"}. Purchase order list shows branch B's order ${poB.number}: ${mgrSeesBPo ? "YES" : "no"} (supplier bills use the same unfiltered query). Acting on them is refused (E-05); only reading leaks.`,
    status: !mgrSeesB && !mgrSeesBSo && !mgrSeesBPo && !cashierSeesB ? "PASS" : "FAIL", kind: mgrSeesBSo || mgrSeesBPo ? "bug" : null,
    decision: mgrSeesBSo || mgrSeesBPo ? "Sales or purchase lists show another branch." : null,
    tables: ["sales_orders", "purchase_orders", "vendor_bills"], files: ["src/modules/sales/service.ts (listSalesOrders)", "src/modules/purchasing/service.ts (listPurchaseOrders, listBills)"], evidence: { mgrSeesB, cashierSeesB, mgrSeesBSo, mgrSeesBPo },
  });

  // A deny exception on top of the role (acceptance AT-03).
  const cashierMembership = await owner(async (tx) => (await tx.query<{ id: string }>("SELECT id FROM memberships WHERE user_id = $1", [shop.team.cashierA.id])).rows[0]!.id);
  await owner((tx, ctx) => addException(tx, ctx, { membershipId: cashierMembership, permission: "pos.sell", effect: "deny", branchId: shop.branchA, reason: "check" }));
  const denied = await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: 1 }] })));
  await owner(async (tx) => tx.query("DELETE FROM permission_exceptions WHERE membership_id = $1 AND permission = 'pos.sell'", [cashierMembership]));
  record({
    id: "E-05c", area: "Permissions", title: "Role allows, exception denies, at branch level (acceptance AT-03)",
    expected: "Refused", actual: `sell → ${denied}`, status: denied.startsWith("403") ? "PASS" : "FAIL",
    tables: ["permission_exceptions"], files: ["src/modules/orgs/exceptions.ts", "src/server/kernel/access.ts"],
  });

  // Self approval: the owner prepares and approves the same order.
  const selfPo = await owner((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: shop.suppliers.nour, warehouseId: shop.whA, lines: [{ itemId: i.led9, qty: 1, unitCost: EGP(28) }] }));
  const selfApprove = await outcome(() => owner((tx, ctx) => approvePurchaseOrder(tx, ctx, selfPo.id)));
  await owner((tx, ctx) => cancelPurchaseOrder(tx, ctx, selfPo.id));
  const cheap = await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led18, qty: 1, unitPrice: 1 }] })));
  const cheapB = await outcome(() => runAs(shop.team.managerB.id, shop.orgId)(async (tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led18, qty: 1, discount: EGP(10) }] })));
  const priceAudit = await count("SELECT count(*) AS n FROM audit_log WHERE action = 'pos.price_change'");
  record({
    id: "E-05d", area: "Permissions", title: "Cashier changing the price or giving a discount through the API",
    expected: "A price other than the item's needs price.override and a discount needs discount.give (owner/admin, or given per person); refused otherwise, in the API too; allowed ones are audited",
    actual: `Cashier sells an 85 EGP bulb at 0.01 EGP → ${cheap}; branch B manager on branch A's shift with a discount → ${cheapB}; the branch A cashier's discounts (given by exception) are allowed and audited: ${priceAudit} audit rows.`,
    status: cheap === "403 forbidden" && cheapB.startsWith("403") && priceAudit > 0 ? "PASS" : "FAIL",
    decision: "Limits (how much discount, up to which price) are not decided; today it is the permission alone.",
    tables: ["pos_sale_lines", "audit_log", "permission_exceptions"], files: ["src/modules/pos/service.ts"],
  });
  record({
    id: "E-05e", area: "Permissions", title: "Approving one's own purchase order",
    expected: "Company policy decides (AT-30): an independent approval above a limit",
    actual: `Owner approves own PO → ${selfApprove}. Allowed today; no limit and no second person.`,
    status: "FAIL", kind: "decision",
    decision: "Should an order need a second person above an amount, and what amount? Not decided, not built.",
    tables: ["purchase_orders"], files: ["src/modules/purchasing/service.ts"],
  });

  // Another company.
  const other = await withUser(null, (tx) => createUser(tx, { email: "owner2@other-co.example.com", name: "شركة تانية", password: `Other-${randomBytes(9).toString("base64url")}` }));
  const org2 = newOrgId();
  await withNewOrg(other.id, org2, (tx) => createOrganization(tx, other.id, org2, { name: "شركة اختبار تانية", businessType: "retail", branchName: "فرع" }));
  const run2 = runAs(other.id, org2);
  const reg2b = await run2(async (tx, ctx) => createRegister(tx, ctx, { name: "c", warehouseId: (await tx.query<{ id: string }>("SELECT id FROM warehouses")).rows[0]!.id }));
  const s2b = await run2((tx, ctx) => openSession(tx, ctx, reg2b, 0));
  const cross: Record<string, string> = {
    "other owner enters our company": await outcome(() => withOrg(other.id, shop.orgId, async () => "entered")),
    "our manager enters the other company": await outcome(() => withOrg(shop.team.managerA.id, org2, async () => "entered")),
    "other company sells our item by id": await outcome(() => run2((tx, ctx) => sell(tx, ctx, { sessionId: s2b, method: "cash", lines: [{ itemId: i.led9, qty: 1 }] }))),
    "other company quotes our customer": await outcome(() => run2(async (tx, ctx) => createQuote(tx, ctx, { customerId: shop.customers.contractor, warehouseId: (await tx.query<{ id: string }>("SELECT id FROM warehouses")).rows[0]!.id, lines: [{ itemId: i.led9, qty: 1 }] }))),
    "other company pays our supplier bill": await outcome(() => run2((tx, ctx) => paySupplier(tx, ctx, { billId: p.bill1.id, amount: 1, method: "cash" }))),
    "other company reads our invoice payment": await outcome(() => run2((tx, ctx) => recordPayment(tx, ctx, { invoiceId: sales.invoice.id, amount: 1, method: "cash" }))),
  };
  const seen = await run2(async (tx) => (await tx.query<{ n: string }>("SELECT (SELECT count(*) FROM items) + (SELECT count(*) FROM customers) + (SELECT count(*) FROM journal_entries) + (SELECT count(*) FROM pos_sales) AS n")).rows[0]!.n);
  const crossOk = cross["other owner enters our company"]!.startsWith("403") && cross["our manager enters the other company"]!.startsWith("403")
    && Object.entries(cross).slice(2).every(([, v]) => v.startsWith("404")) && Number(seen) === 0;
  record({
    id: "E-06", area: "Tenant isolation", title: "Another company tries to reach our data (and the reverse)",
    expected: "Not a member → 403; our ids look like they do not exist → 404; the other company sees 0 of our rows",
    actual: Object.entries(cross).map(([k, v]) => `${k} → ${v}`).join("; ") + `; rows of ours visible there: ${seen}`,
    status: crossOk ? "PASS" : "FAIL", tables: ["(all company tables, row level security)"], files: ["db/migrations/*.sql (RLS)", "src/server/kernel/db.ts"], evidence: cross,
  });

  // Price and cost changes after earlier sales.
  const oldLine = await owner(async (tx) => (await tx.query("SELECT unit_price, cost FROM pos_sale_lines WHERE sale_id = $1 AND item_id = $2", [pos.cashSale.id, i.led9])).rows[0]);
  const avgBefore = await stockOf(["led9"]);
  const po3 = await mgr((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: shop.suppliers.nour, warehouseId: shop.whA, lines: [{ itemId: i.led9, qty: 50, unitCost: EGP(32) }] }));
  await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, po3.id));
  const l3 = await poLines(mgr, po3.id);
  await mgr((tx, ctx) => receivePurchaseOrder(tx, ctx, po3.id, { lines: [{ lineId: l3.get(i.led9)!, qty: 50 }] }));
  const avgAfter = await stockOf(["led9"]);
  const q0 = avgBefore[itemName("led9")]!, q1 = avgAfter[itemName("led9")]!;
  const expectedValue = q0.value + EGP(32) * 50;
  const afterSale = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: 10 }] }));
  const expectedCost = Math.round((expectedValue * 10) / q1.qty);
  const oldLineAfter = await owner(async (tx) => (await tx.query("SELECT unit_price, cost FROM pos_sale_lines WHERE sale_id = $1 AND item_id = $2", [pos.cashSale.id, i.led9])).rows[0]);
  record({
    id: "E-07a", area: "Inventory", title: "Cost changes: a second receipt at a higher cost (acceptance AT-08)",
    expected: "Weighted average cost is recomputed; the next sale uses it; earlier sales keep their cost",
    actual: `Stock ${q0.qty} @ value ${pounds(q0.value)} + 50 @ 32 → ${q1.qty} @ ${pounds(q1.value)}; next 10 cost ${pounds(afterSale.cost)} (expected ${pounds(expectedCost)}); old line ${JSON.stringify(oldLine)} → ${JSON.stringify(oldLineAfter)}`,
    status: q1.value === expectedValue && afterSale.cost === expectedCost && JSON.stringify(oldLine) === JSON.stringify(oldLineAfter) ? "PASS" : "FAIL",
    tables: ["stock_levels", "pos_sale_lines"], files: ["src/modules/inventory/service.ts"], evidence: { avgBefore, avgAfter, afterSale },
  });
  const priceByCashier = await outcome(() => cashier((tx, ctx) => changeItemPrice(tx, ctx, { itemId: i.led9, newPrice: EGP(1), reason: "تجربة" })));
  const priceByMgr = await outcome(() => mgr((tx, ctx) => changeItemPrice(tx, ctx, { itemId: i.led9, newPrice: EGP(1), reason: "تجربة" })));
  await owner((tx, ctx) => changeItemPrice(tx, ctx, { itemId: i.led9, newPrice: EGP(50), reason: "زيادة سعر المورد" }));
  const newPriceSale = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: 1 }] }));
  const oldReceipt = await owner((tx, ctx) => getReceipt(tx, ctx, pos.cashSale.id));
  const oldLed = oldReceipt.snapshot.lines.find((l) => l.sku === "LED-09");
  const history = await count("SELECT count(*) AS n FROM item_price_changes WHERE item_id = $1", [i.led9]);
  record({
    id: "E-07b", area: "Products", title: "Changing an item's sale price after earlier sales",
    expected: "Only price.manage (company-wide) changes it, with a reason and history; new sales use it; old receipts and invoices keep the old price",
    actual: `Cashier → ${priceByCashier}; branch manager → ${priceByMgr}; owner 45 → 50 with a reason; next sale unit price ${pounds(newPriceSale.subtotal)}; old receipt still shows ${pounds(oldLed?.unitPrice ?? -1)}; history rows ${history}.`,
    status: priceByCashier.startsWith("403") && priceByMgr.startsWith("403") && newPriceSale.subtotal === EGP(50) && oldLed?.unitPrice === EGP(45) && history === 2 ? "PASS" : "FAIL",
    tables: ["items", "item_price_changes", "pos_sales.snapshot"], files: ["src/modules/inventory/service.ts", "src/app/app/erp/items/[itemId]/page.tsx"],
    evidence: { oldLine: oldLed, newPriceSale },
  });

  // Duplicate supplier bill.
  const poD = await mgr((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: shop.suppliers.nour, warehouseId: shop.whA, lines: [{ itemId: i.switch1, qty: 10, unitCost: EGP(20) }] }));
  const poE = await mgr((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: shop.suppliers.nour, warehouseId: shop.whA, lines: [{ itemId: i.switch1, qty: 10, unitCost: EGP(20) }] }));
  const poG = await mgr((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: shop.suppliers.nour, warehouseId: shop.whA, lines: [{ itemId: i.switch1, qty: 10, unitCost: EGP(20) }] }));
  for (const po of [poD, poE, poG]) {
    await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, po.id));
    const l = await poLines(mgr, po.id);
    await mgr((tx, ctx) => receivePurchaseOrder(tx, ctx, po.id, { lines: [{ lineId: l.get(i.switch1)!, qty: 10 }] }));
  }
  const dupSame = await outcome(() => acc((tx, ctx) => createVendorBill(tx, ctx, poD.id, { supplierRef: "NOUR-INV-1001" })));
  const dupRace = await Promise.all([poD, poE].map((po) => outcome(() => acc((tx, ctx) => createVendorBill(tx, ctx, po.id, { supplierRef: "NOUR-INV-2002" })))));
  const dupSpaced = await outcome(() => acc((tx, ctx) => createVendorBill(tx, ctx, poG.id, { supplierRef: "nour-inv-2002" })));
  const dupBills = await count("SELECT count(*) AS n FROM vendor_bills WHERE upper(replace(supplier_ref, ' ', '')) = 'NOUR-INV-2002'");
  record({
    id: "E-08", area: "Purchasing", title: "A duplicate supplier bill (same number again, two at once, different letter case)",
    expected: "The same supplier invoice number is refused, also when two people enter it at the same moment and when typed in small letters",
    actual: `Same number on another order → ${dupSame}; two at once → ${dupRace.join(" | ")}; same number in small letters → ${dupSpaced}; bills now with that number: ${dupBills}`,
    status: dupSame.startsWith("409 duplicate_bill") && dupRace.filter((r) => r === "ok").length === 1 && dupBills === 1 ? "PASS" : "FAIL",
    kind: dupBills > 1 ? "bug" : null,
    decision: dupBills > 1 ? "Should supplier invoice numbers be compared ignoring letter case and spaces? Likely yes, but it is a rule to confirm." : null, tables: ["vendor_bills"], files: ["src/modules/purchasing/service.ts"], evidence: { dupSame, dupRace, dupSpaced, dupBills },
  });

  // Discounts, tax, zero and negative values.
  const bad: Record<string, string> = {
    "discount larger than the line": await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: 1, discount: EGP(51) }] }))),
    "quantity 0": await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: 0 }] }))),
    "quantity -1": await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: -1 }] }))),
    "negative price": await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: 1, unitPrice: -100 }] }))),
    "negative discount": await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: 1, discount: -100 }] }))),
    "PO quantity 0": await outcome(() => mgr((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: shop.suppliers.nour, warehouseId: shop.whA, lines: [{ itemId: i.led9, qty: 0, unitCost: 1 }] }))),
    "negative opening cash": await outcome(() => cashier((tx, ctx) => openSession(tx, ctx, reg2, -1))),
    "payment above what is due": await outcome(() => owner((tx, ctx) => recordPayment(tx, ctx, { invoiceId: sales.invoice.id, amount: sales.invoice.total, method: "cash" }))),
  };
  // The bulb is 50 EGP since the price change (E-07b).
  const fullDiscount = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: 1, discount: EGP(50) }] }));
  const fullDiscountEntry = await entriesFor([fullDiscount.id]);
  const oddPrice = await owner((tx, ctx) => sell(tx, ctx, { sessionId: s2, method: "cash", lines: [{ itemId: i.cable2, qty: 3, unitPrice: 7 }] }));
  const badOk = Object.values(bad).every((v) => v !== "ok");
  record({
    id: "E-09", area: "Validation", title: "Discounts, tax, zero quantity and negative values",
    expected: "Bad values refused; a 100% discount gives total 0 but still posts the cost; VAT on the discounted amount, rounded to the piaster",
    actual: Object.entries(bad).map(([k, v]) => `${k} → ${v}`).join("; ")
      + `; 100% discount → total ${pounds(fullDiscount.total)}, entry ${JSON.stringify(fullDiscountEntry.map((e) => e.lines))}; 3 × 0.07 EGP → VAT ${oddPrice.tax} piasters (14% of 21 = 2.94 → 3)`,
    status: badOk && fullDiscount.total === 0 && fullDiscountEntry.length === 1 && oddPrice.tax === 3 ? "PASS" : "FAIL",
    tables: ["pos_sales", "journal_entries"], files: ["src/modules/pos/service.ts", "src/server/kernel/money.ts"],
    decision: "VAT is rounded per line (half up). Whether the Egyptian e-invoice rules want per line or per invoice rounding is for the accountant.",
    evidence: { bad, fullDiscount, fullDiscountEntry, oddPrice },
  });

  // Fractions.
  const wholeOnly = await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: 2.5 }] })));
  const decByCashier = await outcome(() => cashier((tx, ctx) => setItemDecimals(tx, ctx, i.cable2, 2)));
  await owner((tx, ctx) => setItemDecimals(tx, ctx, i.cable2, 2));
  const cableBefore = (await stockOf(["cable2"]))[itemName("cable2")]!;
  const fracSale = await cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.cable2, qty: 2.5 }] }));
  const cableAfter = (await stockOf(["cable2"]))[itemName("cable2")]!;
  const frac = {
    "a whole-unit item asked for 2.5": wholeOnly,
    "cashier changes the item's decimals": decByCashier,
    "too many decimals (2.555 m)": await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.cable2, qty: 2.555 }] }))),
    "order 2.5 m from a supplier": await outcome(() => mgr((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: shop.suppliers.amal, warehouseId: shop.whA, lines: [{ itemId: i.cable2, qty: 2.5, unitCost: EGP(11.5) }] }))),
    "quote 2.5 m": await outcome(() => mgr((tx, ctx) => createQuote(tx, ctx, { customerId: shop.customers.walkIn, warehouseId: shop.whA, lines: [{ itemId: i.cable2, qty: 2.5 }] }))),
  };
  const fracEntry = await entriesFor([fracSale.id]);
  const fracOk = wholeOnly.startsWith("400 bad_quantity") && decByCashier.startsWith("403") && frac["too many decimals (2.555 m)"].startsWith("400 bad_quantity")
    && frac["order 2.5 m from a supplier"] === "ok" && frac["quote 2.5 m"] === "ok"
    && fracSale.subtotal === EGP(45) && fracSale.tax === taxOf(EGP(45), 1400) && cableBefore.qty - cableAfter.qty === 2.5
    && cableBefore.value - cableAfter.value === fracSale.cost && fracEntry.length === 1 && fracEntry[0]!.dr === fracEntry[0]!.cr;
  record({
    id: "E-10", area: "Inventory", title: "A fractional quantity: 2.5 m of cable",
    expected: "An item set to allow fractions sells 2.5 m at exactly 2.5 × price, stock and cost in fractions, balanced entry; whole-unit items and too many decimals are refused, never rounded",
    actual: Object.entries(frac).map(([k, v]) => `${k} → ${v}`).join("; ")
      + `; sale ${fracSale.number}: 2.5 × 18 = ${pounds(fracSale.subtotal)} + VAT ${pounds(fracSale.tax)}; stock ${cableBefore.qty} → ${cableAfter.qty}; cost ${pounds(fracSale.cost)}`,
    status: fracOk ? "PASS" : "FAIL", tables: ["items.qty_decimals", "stock_levels", "stock_moves", "pos_sale_lines"],
    files: ["src/server/kernel/quantity.ts", "src/modules/inventory/service.ts", "src/modules/pos/service.ts"],
    decision: "Temporary limits until decided: up to 3 decimals, set per item (not per unit).",
    evidence: { frac, fracSale, cableBefore, cableAfter, entry: fracEntry },
  });

  // Returns.
  const ret = {
    "cancel a delivered order": await outcome(() => mgr((tx, ctx) => cancelSalesOrder(tx, ctx, sales.so.id))),
    "cancel an order that received goods": await outcome(() => mgr((tx, ctx) => cancelPurchaseOrder(tx, ctx, p.po1.id))),
  };
  const admin = runAs(shop.team.admin.id, shop.orgId);
  const cableLine = (await cashier((tx, ctx) => returnableLines(tx, ctx, "pos_sale", pos.cashSale.id))).lines.find((l) => l.itemId === i.cable2)!;
  const r1 = await cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: pos.cashSale.id, reason: "العميل اشترى زيادة", lines: [{ sourceLineId: cableLine.sourceLineId, qty: 4, condition: "sellable" }] }));
  await cashier((tx, ctx) => submitReturn(tx, ctx, r1.id));
  const steps: Record<string, string> = {
    "cashier approves the return": await outcome(() => cashier((tx, ctx) => approveReturn(tx, ctx, r1.id))),
  };
  await owner((tx, ctx) => approveReturn(tx, ctx, r1.id));
  steps["post while the return policy is not approved"] = await outcome(() => owner((tx, ctx) => postReturn(tx, ctx, r1.id)));
  // 6 m are left; two returns of 4 m at the same moment.
  const retRace = await Promise.all([0, 1].map(() => outcome(() => cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: pos.cashSale.id, reason: "مرتجع في نفس اللحظة", lines: [{ sourceLineId: cableLine.sourceLineId, qty: 4 }] })))));
  steps["one more metre than is left"] = await outcome(() => cashier((tx, ctx) => createReturn(tx, ctx, { kind: "pos_sale", sourceId: pos.cashSale.id, reason: "زيادة", lines: [{ sourceLineId: cableLine.sourceLineId, qty: 3 }] })));
  // Holding org.manage is not enough: switching posting on needs the platform's recorded policy approval.
  steps["owner switches posting on without a recorded policy approval"] = await outcome(() => owner((tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: true })));
  // Posting switched on here only, in the throwaway database, after recording a test approval, to prove the stock and the books.
  const ownerPool = new Pool({ connectionString: ownerDbUrl, max: 1 });
  await ownerPool.query(
    `INSERT INTO platform_policy_approvals (policy_key, for_org, policy_version, founder_approval, accountant_approval, reference)
     VALUES ('returns.posting', $1, 'flow-check', 'flow check only', 'flow check only', 'throwaway flow-check database')`, [shop.orgId]);
  await ownerPool.end();
  await owner((tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: true }));
  const retBefore = { stock: (await stockOf(["cable2"]))[itemName("cable2")]!, bal: await balances() };
  const posted = await owner((tx, ctx) => postReturn(tx, ctx, r1.id));
  const retAfter = { stock: (await stockOf(["cable2"]))[itemName("cable2")]!, bal: await balances() };
  steps["the approver pays the refund"] = await outcome(() => owner((tx, ctx) => refundReturn(tx, ctx, r1.id, { amount: posted.total, method: "cash" })));
  steps["another person pays the refund"] = await outcome(() => admin((tx, ctx) => refundReturn(tx, ctx, r1.id, { amount: posted.total, method: "cash" })));
  steps["refund it again"] = await outcome(() => admin((tx, ctx) => refundReturn(tx, ctx, r1.id, { amount: 1, method: "cash" })));
  // Expected: 4/10 of the line net of its 5 EGP discount, its VAT, and 4 m at the cost of the sale.
  const lineNet = price("cable2") * 10 - EGP(5);
  const expNet = Math.round(lineNet * 0.4);
  const swLine = (await mgr((tx, ctx) => returnableLines(tx, ctx, "supplier", p.po1.id))).lines.find((l) => l.itemId === i.switch1)!;
  const sr = await mgr((tx, ctx) => createReturn(tx, ctx, { kind: "supplier", sourceId: p.po1.id, reason: "مفاتيح فيها عيب صناعة", lines: [{ sourceLineId: swLine.sourceLineId, qty: 2 }] }));
  await mgr((tx, ctx) => submitReturn(tx, ctx, sr.id));
  await owner((tx, ctx) => approveReturn(tx, ctx, sr.id));
  const sPosted = await owner((tx, ctx) => postReturn(tx, ctx, sr.id));
  const retEntries = await entriesFor([r1.id, sr.id]);
  const integR = await integrity("after returns");
  const retOk = steps["cashier approves the return"]!.startsWith("403") && steps["post while the return policy is not approved"] === "409 posting_disabled"
    && steps["owner switches posting on without a recorded policy approval"] === "409 policy_not_approved"
    && retRace.filter((r) => r === "ok").length === 1 && retRace.some((r) => r.startsWith("409 over_return")) && steps["one more metre than is left"]!.startsWith("409 over_return")
    && posted.total === expNet + taxOf(expNet, 1400) && retAfter.stock.qty - retBefore.stock.qty === 4 && retAfter.stock.value - retBefore.stock.value === posted.cost
    && (retAfter.bal["4103"] ?? 0) - (retBefore.bal["4103"] ?? 0) === expNet && posted.noteNumber.startsWith("CN-")
    && steps["the approver pays the refund"] === "409 same_person" && steps["another person pays the refund"] === "ok" && steps["refund it again"] !== "ok"
    && sPosted.noteNumber.startsWith("DN-") && retEntries.every((e) => e.dr === e.cr) && integR.ok;
  record({
    id: "E-11", area: "Returns", title: "A return after a sale, with the financial correction document",
    expected: "Partial return linked to the receipt; approval separate from posting and refund; never more than sold, even at the same moment; stock back at the sale's cost, revenue and VAT reversed with a credit note (new entries only); supplier return with a debit note",
    actual: `${Object.entries({ ...ret, ...steps }).map(([k, v]) => `${k} → ${v}`).join("; ")}; two at once → ${retRace.join(" | ")}. `
      + `Posted ${posted.noteNumber}: ${pounds(posted.total)} (4/10 of the line net of discount + VAT), cost ${pounds(posted.cost)}, cable stock +${retAfter.stock.qty - retBefore.stock.qty}; supplier return ${sPosted.noteNumber} ${pounds(sPosted.total)}; books consistent: ${integR.ok}.`,
    status: retOk ? "PASS" : "FAIL", kind: "decision",
    decision: "Built, but posting is OFF for every company until the return policy is approved (window, refund method, cost of returned goods, tax treatment, approver). org.manage alone cannot switch it on: the platform must record the founder's and accountant's approval first. It was switched on here only in the throwaway database, after a test approval record.",
    tables: ["return_documents", "return_lines", "refunds", "stock_moves", "journal_entries"], files: ["src/modules/returns/service.ts", "db/migrations/0019_returns.sql"],
    evidence: { ret, steps, retRace, posted, supplierReturn: sPosted, entries: retEntries, integrity: integR.evidence },
  });

  // Cancel and try again.
  const dLine = (await poLines(mgr, poD.id)).get(i.switch1)!;
  const again = {
    "receive on a cancelled PO": await outcome(() => mgr(async (tx, ctx) => receivePurchaseOrder(tx, ctx, p.poCancelled.id, { lines: [{ lineId: (await tx.query<{ id: string }>("SELECT id FROM purchase_order_lines WHERE po_id = $1", [p.poCancelled.id])).rows[0]!.id, qty: 1 }] }))),
    "approve a cancelled PO": await outcome(() => owner((tx, ctx) => approvePurchaseOrder(tx, ctx, p.poCancelled.id))),
    "cancel it again": await outcome(() => mgr((tx, ctx) => cancelPurchaseOrder(tx, ctx, p.poCancelled.id))),
    "confirm a cancelled sales order": await outcome(() => mgr((tx, ctx) => confirmSalesOrder(tx, ctx, sales.soCancelled.id))),
    "deliver the order twice": await outcome(() => mgr((tx, ctx) => deliverSalesOrder(tx, ctx, sales.so.id))),
    "invoice the order twice": await outcome(() => owner((tx, ctx) => invoiceSalesOrder(tx, ctx, sales.so.id))),
    "close the closed shift again": await outcome(() => cashier((tx, ctx) => closeSession(tx, ctx, pos.sessionId, 0))),
    "sell on the closed shift": await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: pos.sessionId, method: "cash", lines: [{ itemId: i.led9, qty: 1 }] }))),
    "receive again on a fully received PO": await outcome(() => mgr((tx, ctx) => receivePurchaseOrder(tx, ctx, poD.id, { lines: [{ lineId: dLine, qty: 1 }] }))),
  };
  const repaid = await owner((tx, ctx) => recordPayment(tx, ctx, { invoiceId: sales.invoice.id, amount: EGP(3000), method: "transfer", idempotencyKey: `pay-${sales.invoice.id}-1` }));
  const payCount = await count("SELECT count(*) AS n FROM payments WHERE invoice_id = $1", [sales.invoice.id]);
  record({
    id: "E-12", area: "Integrity", title: "Cancelling an operation and trying to repeat it",
    expected: "Every repeat is refused with a clear reason; a repeated payment with the same key is not recorded twice",
    actual: Object.entries(again).map(([k, v]) => `${k} → ${v}`).join("; ") + `; payment repeated with its key → same payment: ${repaid.paymentId === sales.paymentId}, payments on the invoice: ${payCount}`,
    status: Object.values(again).every((v) => v !== "ok") && repaid.paymentId === sales.paymentId && payCount === 1 ? "PASS" : "FAIL",
    tables: ["purchase_orders", "sales_orders", "invoices", "payments", "pos_sessions"],
    files: ["src/modules/purchasing/service.ts", "src/modules/sales/service.ts", "src/modules/billing/service.ts", "src/modules/pos/service.ts"], evidence: again,
  });

  // Books still consistent after all the failures above.
  const integ2 = await integrity("after all edge cases");
  record({
    id: "E-15", area: "Integrity", title: "Books and stock still consistent after all edge cases",
    expected: "All entries balanced; trial balance equal; stock levels = sum of stock moves; nothing negative; inventory account = stock value",
    actual: JSON.stringify(integ2.evidence), status: integ2.ok ? "PASS" : "FAIL",
    tables: ["journal_lines", "stock_levels", "stock_moves"], files: ["src/modules/ledger/service.ts", "src/modules/inventory/service.ts"], evidence: integ2.evidence,
  });

  // Paying more than the bank holds.
  const bankNow = (await balances())["1102"] ?? 0;
  const bigPo = await mgr((tx, ctx) => createPurchaseOrder(tx, ctx, { supplierId: shop.suppliers.amal, warehouseId: shop.whA, lines: [{ itemId: i.cable3roll, qty: 100, unitCost: EGP(1200) }] }));
  await owner((tx, ctx) => approvePurchaseOrder(tx, ctx, bigPo.id));
  const bl = await poLines(mgr, bigPo.id);
  await mgr((tx, ctx) => receivePurchaseOrder(tx, ctx, bigPo.id, { lines: [{ lineId: bl.get(i.cable3roll)!, qty: 100 }] }));
  const bigBill = await acc((tx, ctx) => createVendorBill(tx, ctx, bigPo.id, { supplierRef: "AMAL-BIG-1" }));
  const overdraw = await outcome(() => acc((tx, ctx) => paySupplier(tx, ctx, { billId: bigBill.id, amount: bigBill.total, method: "transfer" })));
  const bankAfter = (await balances())["1102"] ?? 0;
  const ownerOver = await outcome(() => owner((tx, ctx) => paySupplier(tx, ctx, { billId: bigBill.id, amount: bigBill.total, method: "transfer", overdrawReason: "تحويل من المالك الأسبوع ده" })));
  const exc = await acc((tx, ctx) => listBalanceExceptions(tx, ctx, { open: true }));
  const selfReview = await outcome(() => owner((tx, ctx) => reviewBalanceException(tx, ctx, exc[0]!.id, { decision: "accepted" })));
  await acc((tx, ctx) => reviewBalanceException(tx, ctx, exc[0]!.id, { decision: "accepted", note: "المالك حوّل" }));
  const bookBank = (await balances())["1102"] ?? 0;
  await acc((tx, ctx) => recordBankStatement(tx, ctx, { statementDate: today, balance: bookBank - EGP(75), note: "مصاريف بنك" }));
  const fo = await acc((tx, ctx) => fundsOverview(tx, ctx));
  record({
    id: "E-16", area: "Accounting", title: "Paying a supplier more than the bank (or drawer) holds",
    expected: "A normal employee cannot pay beyond the book balance; beyond it needs payment.overdraw and goes to review by someone else; the real bank balance is kept apart from the book balance",
    actual: `Bank before ${pounds(bankNow)}; accountant pays ${pounds(bigBill.total)} → ${overdraw}, bank after ${pounds(bankAfter)}; owner with a reason → ${ownerOver}, exception ${exc[0]?.status} (${pounds(exc[0]?.amount ?? 0)}); owner reviews own → ${selfReview}; accountant accepted it. Statement ${pounds(fo.statement?.balance ?? 0)} vs book ${pounds(fo.statement?.bookOnDate ?? 0)}: difference ${pounds(fo.statement?.difference ?? 0)}.`,
    status: overdraw === "409 insufficient_funds" && bankAfter === bankNow && ownerOver === "ok" && exc.length === 1 && selfReview === "409 review_same_person" && fo.statement?.difference === -EGP(75) && fo.openExceptions === 0 ? "PASS" : "FAIL",
    kind: "decision",
    decision: "Whether an overdraft is ever acceptable (and up to what amount), per company or per drawer, and on the book or the real bank balance, is for the accountant. Today: refused without payment.overdraw (owner only); the company can switch it off for everyone.",
    tables: ["supplier_payments", "balance_exceptions", "bank_statement_balances", "funds_settings"], files: ["src/modules/treasury/service.ts", "src/modules/purchasing/service.ts"],
    evidence: { overdraw, ownerOver, exceptions: exc, overview: fo },
  });

  // A closed period (last: it blocks further postings this month).
  await acc((tx, ctx) => closePeriod(tx, ctx, monthStart, today));
  const closed = {
    "cashier sale in the closed month": await outcome(() => cashier((tx, ctx) => sell(tx, ctx, { sessionId: s1, method: "cash", lines: [{ itemId: i.led9, qty: 1 }] }))),
    "approve a manual entry dated in it (draft allowed, posting must fail)": await outcome(async () => {
      const draft = await acc((tx, ctx) => createManualEntry(tx, ctx, { date: today, memo: "test", lines: [{ accountCode: "5101", debit: 100 }, { accountCode: "1101", credit: 100 }] }));
      return owner((tx, ctx) => approveManualEntry(tx, ctx, draft));
    }),
    "edit a posted entry": await outcome(() => owner(async (tx) => tx.query("UPDATE journal_lines SET debit = debit + 1 WHERE entry_id = (SELECT journal_entry_id FROM pos_sales WHERE id = $1) AND debit > 0", [pos.cashSale.id]))),
  };
  const integ3 = await integrity("after closing the period");
  record({
    id: "E-13", area: "Accounting", title: "A closed accounting period (acceptance AT-10)",
    expected: "Postings dated in the closed period are refused and nothing changes; posted entries cannot be edited",
    actual: Object.entries(closed).map(([k, v]) => `${k} → ${v}`).join("; "),
    status: Object.values(closed).every((v) => v !== "ok") && integ3.ok ? "PASS" : "FAIL",
    decision: "A mistake found after closing is fixed in an open period: a return with its credit note, or a manual entry. Posted entries are never edited.",
    tables: ["accounting_periods", "journal_entries"], files: ["db/migrations/0002_booking_billing_ledger.sql"], evidence: closed,
  });
  await cashier((tx, ctx) => closeSession(tx, ctx, s1, 0)).catch(() => {});

  // ---------------------------------------------------------------- output --
  await mkdir(outDir, { recursive: true });
  const summary = results.reduce<Record<string, number>>((s, r) => ({ ...s, [r.status]: (s[r.status] ?? 0) + 1 }), {});
  await writeFile(path.join(outDir, "flow-check-results.json"), JSON.stringify({ commit, database: DB, startedAt, finishedAt: new Date().toISOString(), summary, results }, null, 2));
  const md = [
    `# Electrical shop flow check`, ``, `Commit ${commit} · database ${DB} (throwaway) · ${startedAt}`, ``,
    `Summary: ${Object.entries(summary).map(([k, v]) => `${k} ${v}`).join(", ")}`, ``,
    `| ID | Area | Check | Status | Type | Expected | Actual |`, `|---|---|---|---|---|---|---|`,
    ...results.map((r) => `| ${r.id} | ${r.area} | ${r.title} | **${r.status}** | ${r.kind ?? ""} | ${r.expected.replace(/\|/g, "/")} | ${r.actual.replace(/\|/g, "/")} |`),
  ].join("\n");
  await writeFile(path.join(outDir, "flow-check-results.md"), md);
  console.log(`\n${Object.entries(summary).map(([k, v]) => `${k}: ${v}`).join(", ")}\nWritten to ${outDir}`);
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
