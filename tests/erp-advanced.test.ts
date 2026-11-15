import { describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg, openingBalance, type TestOrg } from "./helpers";
import { createItem, listWarehouses, stockLevels } from "@/modules/inventory/service";
import { approvePurchaseOrder, createPurchaseOrder, createSupplier, receivePurchaseOrder } from "@/modules/purchasing/service";
import { closeSession, createRegister, openSession, sell } from "@/modules/pos/service";
import { approvePayrollRun, createEmployee, createPayrollRun, getPayrollRun, payPayrollRun, updatePayrollLine } from "@/modules/payroll/service";
import {
  completeManufacturingOrder, createBom, createManufacturingOrder, listManufacturingOrders, startManufacturingOrder,
} from "@/modules/manufacturing/service";
import { createAsset, disposeAsset, listAssets, runDepreciation } from "@/modules/assets/service";
import { closePeriod, trialBalance } from "@/modules/ledger/service";
import { setupTransaction } from "@/server/kernel/lock-order";

async function warehouse(org: TestOrg) {
  return (await as(org.owner, org.orgId, (tx, ctx) => listWarehouses(tx, ctx)))[0]!.id;
}

async function stockUp(org: TestOrg, wh: string, name: string, qty: number, unitCost: number, salePrice = 0) {
  return as(org.owner, org.orgId, async (tx, ctx) => {
    setupTransaction(tx); // a fixture: item, order, approve and receive at once
    const itemId = await createItem(tx, ctx, { name, salePrice });
    const supplierId = await createSupplier(tx, ctx, { name: `مورد ${name}` });
    const po = await createPurchaseOrder(tx, ctx, { supplierId, warehouseId: wh, lines: [{ itemId, qty, unitCost }] });
    await approvePurchaseOrder(tx, ctx, po.id);
    const line = await tx.query<{ id: string }>("SELECT id FROM purchase_order_lines WHERE po_id = $1", [po.id]);
    await receivePurchaseOrder(tx, ctx, po.id, { lines: [{ lineId: line.rows[0]!.id, qty }] });
    return itemId;
  });
}

const bal = (tb: { code: string; debit: number; credit: number }[], code: string) => {
  const r = tb.find((x) => x.code === code);
  return r ? r.debit - r.credit : 0;
};

describe("cashier (POS)", () => {
  it("sells with a discount, takes stock out, and a short drawer posts the difference", async () => {
    const org = await newOrg("محل أدوات");
    const wh = await warehouse(org);
    const itemId = await stockUp(org, wh, "فيشة", 10, 2000, 5000); // cost 20, price 50
    const reg = await as(org.owner, org.orgId, (tx, ctx) => createRegister(tx, ctx, { name: "كاشير 1", warehouseId: wh }));
    const session = await as(org.owner, org.orgId, (tx, ctx) => openSession(tx, ctx, reg, 50000));
    await expect(as(org.owner, org.orgId, (tx, ctx) => openSession(tx, ctx, reg, 0))).rejects.toMatchObject({ code: "session_open" });

    const key = "pos-sale-key-01";
    const sale = await as(org.owner, org.orgId, (tx, ctx) =>
      sell(tx, ctx, { sessionId: session, method: "cash", lines: [{ itemId, qty: 2, discount: 1000 }], idempotencyKey: key }));
    // 2 × 50 = 100, minus 10 discount = 90, + 14% = 102.60
    expect(sale).toMatchObject({ subtotal: 10000, discount: 1000, tax: 1260, total: 10260, cost: 4000 });
    const again = await as(org.owner, org.orgId, (tx, ctx) =>
      sell(tx, ctx, { sessionId: session, method: "cash", lines: [{ itemId, qty: 2, discount: 1000 }], idempotencyKey: key }));
    expect(again.id).toBe(sale.id);
    await as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: session, method: "card", lines: [{ itemId, qty: 1 }] }));
    expect((await as(org.owner, org.orgId, (tx, ctx) => stockLevels(tx, ctx)))[0]!.qty).toBe(7);

    await expect(as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: session, method: "cash", lines: [{ itemId, qty: 8 }] })))
      .rejects.toMatchObject({ code: "insufficient_stock" });

    const close = await as(org.owner, org.orgId, (tx, ctx) => closeSession(tx, ctx, session, 50000 + 10000));
    expect(close).toEqual({ expected: 60260, counted: 60000, difference: -260 });
    await expect(as(org.owner, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId: session, method: "cash", lines: [{ itemId, qty: 1 }] })))
      .rejects.toMatchObject({ code: "session_closed" });

    const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(bal(tb, "4102")).toBe(-(9000 + 5000));
    expect(bal(tb, "5102")).toBe(6000);
    expect(bal(tb, "5104")).toBe(260);
    expect(bal(tb, "1101")).toBe(10260 - 260);
    expect(bal(tb, "1102")).toBe(5700);
  });

  it("a receptionist in one branch can sell there, but cannot add a register", async () => {
    const org = await newOrg();
    const wh = await warehouse(org);
    const reg = await as(org.owner, org.orgId, (tx, ctx) => createRegister(tx, ctx, { name: "الاستقبال", warehouseId: wh }));
    const receptionist = await addTeamMember(org, "receptionist", org.branchId);
    await as(receptionist, org.orgId, (tx, ctx) => openSession(tx, ctx, reg, 0));
    await expect(as(receptionist, org.orgId, (tx, ctx) => createRegister(tx, ctx, { name: "تاني", warehouseId: wh }))).rejects.toMatchObject({ status: 403 });
  });
});

describe("payroll", () => {
  it("one payroll per month; approval checks the lines and posts; paying clears what is owed", async () => {
    const org = await newOrg();
    await as(org.owner, org.orgId, async (tx, ctx) => {
      await createEmployee(tx, ctx, { name: "سارة", branchId: org.branchId, baseSalary: 600000 });
      await createEmployee(tx, ctx, { name: "محمود", branchId: org.branchId, baseSalary: 450000 });
    });
    const runId = await as(org.owner, org.orgId, (tx, ctx) => createPayrollRun(tx, ctx, "2026-10"));
    await expect(as(org.owner, org.orgId, (tx, ctx) => createPayrollRun(tx, ctx, "2026-10"))).rejects.toMatchObject({ code: "payroll_exists" });

    const run = await as(org.owner, org.orgId, (tx, ctx) => getPayrollRun(tx, ctx, runId));
    const mahmoud = run.lines.find((l) => l.employeeName === "محمود")!;
    // 15 days worked, 200 allowance, 50 deduction → 2,250 + 200 − 50
    await as(org.owner, org.orgId, (tx, ctx) => updatePayrollLine(tx, ctx, mahmoud.id, { daysWorked: 15, allowances: 20000, deductions: 5000 }));
    const sara = run.lines.find((l) => l.employeeName === "سارة")!;
    await as(org.owner, org.orgId, (tx, ctx) => updatePayrollLine(tx, ctx, sara.id, { daysWorked: 30, allowances: 0, deductions: 700000 }));
    await expect(as(org.owner, org.orgId, (tx, ctx) => approvePayrollRun(tx, ctx, runId))).rejects.toMatchObject({ status: 400 });
    await as(org.owner, org.orgId, (tx, ctx) => updatePayrollLine(tx, ctx, sara.id, { daysWorked: 30, allowances: 0, deductions: 0 }));

    const accountant = await addTeamMember(org, "accountant");
    await expect(as(accountant, org.orgId, (tx, ctx) => approvePayrollRun(tx, ctx, runId))).rejects.toMatchObject({ status: 403 });
    await as(org.owner, org.orgId, (tx, ctx) => approvePayrollRun(tx, ctx, runId));
    await expect(as(org.owner, org.orgId, (tx, ctx) => updatePayrollLine(tx, ctx, sara.id, { daysWorked: 1, allowances: 0, deductions: 0 })))
      .rejects.toMatchObject({ code: "closed" });

    let tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(bal(tb, "5201")).toBe(600000 + 225000 + 20000);
    expect(bal(tb, "2301")).toBe(-(600000 + 240000));
    expect(bal(tb, "2302")).toBe(-5000);

    // The bank holds less than the net pay: an accountant cannot pay it.
    await openingBalance(org, { bank: 800000 });
    await expect(as(accountant, org.orgId, (tx, ctx) => payPayrollRun(tx, ctx, runId, "transfer"))).rejects.toMatchObject({ code: "insufficient_funds" });
    await openingBalance(org, { bank: 200000 });
    await as(accountant, org.orgId, (tx, ctx) => payPayrollRun(tx, ctx, runId, "transfer"));
    tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(bal(tb, "2301")).toBe(0);
    expect(bal(tb, "1102")).toBe(1000000 - 840000);
  });
});

describe("manufacturing", () => {
  it("consumes components once, produces at material cost, scrap goes to its account, and a new recipe never changes an order", async () => {
    const org = await newOrg("مصنع صابون");
    const wh = await warehouse(org);
    const oil = await stockUp(org, wh, "زيت", 100, 1000);   // 10 / unit
    const soda = await stockUp(org, wh, "صودا", 50, 400);   // 4 / unit
    const soap = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "صابونة" }));

    const bom = await as(org.owner, org.orgId, (tx, ctx) =>
      createBom(tx, ctx, { itemId: soap, outputQty: 10, lines: [{ itemId: oil, qty: 5 }, { itemId: soda, qty: 2 }] }));
    expect(bom.version).toBe(1);
    await expect(as(org.owner, org.orgId, (tx, ctx) => createManufacturingOrder(tx, ctx, { bomId: bom.id, warehouseId: wh, qty: 15 })))
      .rejects.toMatchObject({ status: 400 });
    const mo = await as(org.owner, org.orgId, (tx, ctx) => createManufacturingOrder(tx, ctx, { bomId: bom.id, warehouseId: wh, qty: 20 }));

    // A new recipe version does not touch the order already planned.
    const v2 = await as(org.owner, org.orgId, (tx, ctx) => createBom(tx, ctx, { itemId: soap, outputQty: 10, lines: [{ itemId: oil, qty: 9 }] }));
    expect(v2.version).toBe(2);
    const listed = (await as(org.owner, org.orgId, (tx, ctx) => listManufacturingOrders(tx, ctx)))[0]!;
    expect(listed.components).toEqual([{ itemName: "زيت", qty: 10 }, { itemName: "صودا", qty: 4 }]);

    const start = await as(org.owner, org.orgId, (tx, ctx) => startManufacturingOrder(tx, ctx, mo.id));
    expect(start.materialCost).toBe(10 * 1000 + 4 * 400);
    await expect(as(org.owner, org.orgId, (tx, ctx) => startManufacturingOrder(tx, ctx, mo.id))).rejects.toMatchObject({ code: "bad_transition" });

    const done = await as(org.owner, org.orgId, (tx, ctx) => completeManufacturingOrder(tx, ctx, mo.id, { producedQty: 18, scrapQty: 2 }));
    expect(done).toEqual({ goodValue: 10440, scrapValue: 1160 });
    const soapLevel = (await as(org.owner, org.orgId, (tx, ctx) => stockLevels(tx, ctx))).find((l) => l.itemId === soap)!;
    expect(soapLevel).toMatchObject({ qty: 18, value: 10440 });
    const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(bal(tb, "1302")).toBe(0);
    expect(bal(tb, "5105")).toBe(1160);
  });
});

describe("fixed assets", () => {
  it("depreciates once per month, never into a closed period, and stops after disposal", async () => {
    const org = await newOrg();
    const id = await as(org.owner, org.orgId, (tx, ctx) =>
      createAsset(tx, ctx, { name: "كرسي أسنان", branchId: org.branchId, cost: 3600000, salvage: 0, lifeMonths: 36, startDate: "2026-01-01", paidFrom: "bank" }));

    const first = await as(org.owner, org.orgId, (tx, ctx) => runDepreciation(tx, ctx, "2026-02"));
    expect(first).toEqual({ assets: 1, total: 100000 });
    expect(await as(org.owner, org.orgId, (tx, ctx) => runDepreciation(tx, ctx, "2026-02"))).toEqual({ assets: 0, total: 0 });
    await expect(as(org.owner, org.orgId, (tx, ctx) => runDepreciation(tx, ctx, "2999-01"))).rejects.toMatchObject({ status: 400 });

    await as(org.owner, org.orgId, (tx, ctx) => closePeriod(tx, ctx, "2026-03-01", "2026-03-31"));
    await expect(as(org.owner, org.orgId, (tx, ctx) => runDepreciation(tx, ctx, "2026-03"))).rejects.toThrow(/closed/);

    await as(org.owner, org.orgId, (tx, ctx) => disposeAsset(tx, ctx, id));
    expect(await as(org.owner, org.orgId, (tx, ctx) => runDepreciation(tx, ctx, "2026-04"))).toEqual({ assets: 0, total: 0 });
    const [a] = await as(org.owner, org.orgId, (tx, ctx) => listAssets(tx, ctx));
    expect(a).toMatchObject({ status: "disposed", depreciated: 100000 });
    const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(bal(tb, "1501")).toBe(0);
    expect(bal(tb, "1502")).toBe(0);
    expect(bal(tb, "5106")).toBe(3600000);
  });
});

describe("cashier item list", () => {
  it("a receptionist sees items with prices to sell, but not stock values", async () => {
    const { sellableItems } = await import("@/modules/pos/service");
    const org = await newOrg();
    await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "مشط", salePrice: 2500 }));
    const receptionist = await addTeamMember(org, "receptionist", org.branchId);
    expect(await as(receptionist, org.orgId, (tx, ctx) => sellableItems(tx, ctx))).toMatchObject([{ name: "مشط", salePrice: 2500 }]);
    await expect(as(receptionist, org.orgId, (tx, ctx) => stockLevels(tx, ctx))).rejects.toMatchObject({ status: 403 });
  });
});
