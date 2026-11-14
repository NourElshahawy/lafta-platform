// The simple shop, phase 1 (founder direction of 2026-11-14, checkpoint V5):
// - the owner chooses their systems on the sign-up form; the choice is saved once, in the same
//   transaction as the company, and an ERP company can sell without a setup screen;
// - a company's VAT status decides the tax of its sale documents: unknown refuses, not registered
//   carries none, registered carries the item's own rate; old documents never change;
// - an item can carry a reference purchase price and the stock the shop already has, recorded as
//   opening stock with its journal entry and nothing else (no purchase, payable or cash).
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { withOrg } from "@/server/kernel/db";
import type { User } from "@/modules/identity/service";
import * as signupRoute from "@/app/api/auth/signup/route";
import { addOpeningStock, countStock, createItem, listItems, listWarehouses, setReorderLevel } from "@/modules/inventory/service";
import { trialBalance } from "@/modules/ledger/service";
import { balanceSheet, incomeStatement } from "@/modules/reports/service";
import { formNumber, formQty, latinNumber, poundsToPiasters } from "@/app/app/lib";
import { finishNumberText, numberProblem, pastedNumber, showNumberText } from "@/app/app/shell/digits";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { listRegisters, openSession, sell } from "@/modules/pos/service";
import { createBooking } from "@/modules/booking/service";
import { createCustomer } from "@/modules/catalog/service";
import { setVatStatus, vatStatus } from "@/modules/tax/status";
import { planOnboarding } from "@/modules/dashboard/onboarding";
import { addTeamMember, as, newOrg, ownerPool, seedCatalog, uniqueEmail } from "./helpers";

/** One query as a member of the company (the tables are under FORCE row-level security for every role). */
const q = <T extends Record<string, unknown>>(user: User, orgId: string, sql: string, params: unknown[] = []) => withOrg(user.id, orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? "error");
afterEach(() => { process.env.LAFTA_ACTIVE_PRODUCTS = "all"; });

async function signUp(body: Record<string, unknown>) {
  const email = uniqueEmail("shop");
  const res = await signupRoute.POST(new NextRequest("http://app.lafta.test/api/auth/signup", {
    method: "POST", headers: { host: "app.lafta.test", "content-type": "application/json", "x-forwarded-for": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
    body: JSON.stringify({ name: "صاحب المحل", email, password: "correct-horse-9", ...body }),
  }));
  const json = res.status < 300 ? await res.json() : null;
  return { res, email, user: json?.user as User | undefined, orgId: json?.organization?.orgId as string | undefined };
}

describe("choosing systems on the sign-up form", () => {
  it("an ERP-only shop: Booking is off on the server, a first branch, stock place and till exist, and nothing else was created", async () => {
    delete process.env.LAFTA_ACTIVE_PRODUCTS; // the platform's default: Booking and the ERP
    const s = await signUp({ products: ["erp"], organization: { name: "نوفلوكس", businessType: "retail" } });
    expect(s.res.status).toBe(201);
    const rows = await q<{ product: string; enabled: boolean }>(s.user!, s.orgId!, "SELECT product, enabled FROM product_directory WHERE org_id = app_current_org() ORDER BY product");
    expect(rows).toEqual([{ product: "booking", enabled: false }, { product: "erp", enabled: true }]);

    const d = await withOrg(s.user!.id, s.orgId!, async (tx, ctx) => ({
      grants: [...ctx.access.grants.keys()],
      registers: await listRegisters(tx, ctx),
      vat: await vatStatus(tx),
      booking: await code(createBooking(tx, ctx, { branchId: crypto.randomUUID(), customerId: crypto.randomUUID(), serviceId: crypto.randomUUID(), providerId: crypto.randomUUID(), startsAt: new Date().toISOString() })),
    }));
    expect(d.grants).toContain("pos.sell");
    expect(d.grants).not.toContain("booking.view");
    expect(d.grants).not.toContain("booking.manage");
    expect(d.booking).toBe("forbidden"); // refused by the server, not only hidden
    expect(d.registers.map((r) => r.name)).toEqual(["الكاشير"]);
    expect(d.vat).toBe("unknown");
    const made = await q(s.user!, s.orgId!,
      `SELECT (SELECT count(*)::int FROM branches) AS branches, (SELECT count(*)::int FROM warehouses) AS warehouses,
              (SELECT count(*)::int FROM items) AS items, (SELECT count(*)::int FROM pos_sessions) AS sessions,
              (SELECT count(*)::int FROM journal_entries) AS entries`);
    expect(made[0]).toEqual({ branches: 1, warehouses: 1, items: 0, sessions: 0, entries: 0 });
    // The choice is on record: the guide has no "choose your systems" step for this company.
    const guide = planOnboarding({
      activities: { primary: "retail", secondary: [] }, systems: [{ key: "erp", state: "open" }] as never, grants: { has: () => true }, owner: true, dismissed: false,
      facts: { hasItems: false, members: 1, branches: 1, systemsChosen: true },
    });
    expect(guide!.steps.map((x) => x.key)).toEqual(["first_record", "team"]);
  });

  it("a Booking-only company gets no till; a deferred or empty choice is refused; no choice at all keeps the old behaviour", async () => {
    delete process.env.LAFTA_ACTIVE_PRODUCTS;
    const salon = await signUp({ products: ["booking"], organization: { name: "صالون", businessType: "salon" } });
    expect(salon.res.status).toBe(201);
    expect(await q(salon.user!, salon.orgId!, "SELECT 1 FROM pos_registers")).toEqual([]);
    expect(await q(salon.user!, salon.orgId!, "SELECT 1 FROM branches")).toEqual([]);
    expect(await q(salon.user!, salon.orgId!, "SELECT enabled FROM product_directory WHERE org_id = app_current_org() AND product = 'erp'")).toEqual([{ enabled: false }]);

    for (const products of [["crm"], [], ["erp", "store"], ["nonsense"]]) {
      const bad = await signUp({ products, organization: { name: "شركة", businessType: "retail" } });
      expect(bad.res.status, JSON.stringify(products)).toBe(400);
      expect((await ownerPool.query("SELECT 1 FROM users WHERE email = $1", [bad.email])).rowCount).toBe(0); // no half-made account
    }
    const old = await signUp({ organization: { name: "شركة من غير اختيار", businessType: "retail" } });
    expect(old.res.status).toBe(201);
    expect(await q(old.user!, old.orgId!, "SELECT 1 FROM product_directory WHERE org_id = app_current_org()")).toEqual([]);
  });
});

describe("VAT status of a company", () => {
  it("unknown refuses a sale; not registered sells with no tax; registered uses the item's rate; old sales keep theirs; only the owner answers", async () => {
    const org = await newOrg("محل الضريبة");
    await q(org.owner, org.orgId, "UPDATE organizations SET vat_status = 'unknown' WHERE id = app_current_org()"); // as a new company starts
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    const { itemId, sessionId } = await as(org.owner, org.orgId, async (tx, ctx) => {
      const itemId = await createItem(tx, ctx, { name: "لمبة", salePrice: 10000, taxBp: 1400, refCost: 6000 });
      await addOpeningStock(tx, ctx, { itemId, qty: 10, unitCost: 6000 });
      const reg = (await listRegisters(tx, ctx))[0] ?? null;
      const registerId = reg?.id ?? (await (await import("@/modules/pos/service")).setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
      return { itemId, sessionId: await openSession(tx, ctx, registerId, 0) };
    });
    const sale = (u: User) => as(u, org.orgId, (tx, ctx) => sell(tx, ctx, { sessionId, method: "cash", lines: [{ itemId, qty: 1 }] }));

    expect(await code(sale(org.owner))).toBe("vat_status_needed");
    expect(await q(org.owner, org.orgId, "SELECT 1 FROM pos_sales")).toEqual([]);
    expect(await code(as(cashier, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered")))).toBe("forbidden");
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "exempt")))).toBe("invalid");

    await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
    const plain = await sale(cashier);
    expect(plain).toMatchObject({ subtotal: 10000, tax: 0, total: 10000 });

    await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "registered"));
    const taxed = await sale(cashier);
    expect(taxed).toMatchObject({ subtotal: 10000, tax: 1400, total: 11400 });
    // The earlier sale keeps what it was issued with.
    expect(await q(org.owner, org.orgId, "SELECT l.tax::text, l.tax_bp FROM pos_sale_lines l WHERE l.sale_id = $1", [plain.id])).toEqual([{ tax: "0", tax_bp: 0 }]);
    expect(await q(org.owner, org.orgId, "SELECT count(*)::int AS n FROM audit_log WHERE action = 'org.vat_status'")).toEqual([{ n: 3 }]); // the helper's, then these two
  });

  it("a booking of a company that is not registered carries no tax", async () => {
    const org = await newOrg("صالون مش مسجّل", "salon");
    const cat = await seedCatalog(org);
    await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
    const customerId = await as(org.owner, org.orgId, (tx, ctx) => createCustomer(tx, ctx, { name: "عميلة", phone: null }));
    const id = await as(org.owner, org.orgId, (tx, ctx) => createBooking(tx, ctx, { branchId: org.branchId, customerId, serviceId: cat.serviceId, providerId: cat.providerId, startsAt: new Date(Date.now() + 86_400_000 * 30).toISOString() }));
    expect(await q(org.owner, org.orgId, "SELECT tax_bp FROM bookings WHERE id = $1", [id])).toEqual([{ tax_bp: 0 }]);
  });
});

describe("an item with a reference purchase price and the stock the shop already has", () => {
  it("records opening stock at the given price with one balanced entry, and no purchase, bill or cash; another company sees none of it", async () => {
    const org = await newOrg("محل الأصناف");
    const other = await newOrg("محل تاني");
    const itemId = await as(org.owner, org.orgId, async (tx, ctx) => {
      const id = await createItem(tx, ctx, { name: "كابل", unit: "متر", salePrice: 2500, refCost: 1800, qtyDecimals: 1 });
      await addOpeningStock(tx, ctx, { itemId: id, qty: 100.5, unitCost: 1800 });
      return id;
    });
    const mine = (await as(org.owner, org.orgId, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === itemId)!;
    expect(mine).toMatchObject({ refCost: 1800, salePrice: 2500, onHand: 100.5, value: 180900 });
    expect((await as(other.owner, other.orgId, (tx, ctx) => listItems(tx, ctx))).some((i) => i.id === itemId)).toBe(false);

    const books = await q(org.owner, org.orgId,
      `SELECT (SELECT count(*)::int FROM journal_entries) AS entries,
              (SELECT coalesce(sum(debit), 0)::text FROM journal_lines) AS debit, (SELECT coalesce(sum(credit), 0)::text FROM journal_lines) AS credit,
              (SELECT count(*)::int FROM purchase_orders) AS pos, (SELECT count(*)::int FROM vendor_bills) AS bills,
              (SELECT count(*)::int FROM payments) AS payments`);
    expect(books[0]).toEqual({ entries: 1, debit: "180900", credit: "180900", pos: 0, bills: 0, payments: 0 });

    // A quantity with no price is refused (the cost is never invented), and nothing is left behind.
    expect(await code(as(org.owner, org.orgId, async (tx, ctx) => {
      const id = await createItem(tx, ctx, { name: "صنف من غير سعر شراء", salePrice: 500 });
      await addOpeningStock(tx, ctx, { itemId: id, qty: 3, unitCost: null });
    }))).toBe("invalid");
    expect((await as(org.owner, org.orgId, (tx, ctx) => listItems(tx, ctx))).some((i) => i.name === "صنف من غير سعر شراء")).toBe(false);
    // A cashier may not add opening stock.
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    expect(await code(as(cashier, org.orgId, (tx, ctx) => addOpeningStock(tx, ctx, { itemId, qty: 5, unitCost: 1800 })))).toBe("forbidden");
  });
});

describe("the low-stock alert level of an item", () => {
  it("is set by whoever manages the stock, never by a cashier or another company, and moves no stock or money", async () => {
    const org = await newOrg("محل التنبيه");
    const other = await newOrg("محل غريب");
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    const itemId = await as(org.owner, org.orgId, async (tx, ctx) => {
      const id = await createItem(tx, ctx, { name: "مفتاح", salePrice: 2000, refCost: 1200 });
      await addOpeningStock(tx, ctx, { itemId: id, qty: 4, unitCost: 1200 });
      return id;
    });
    const level = async () => (await as(org.owner, org.orgId, (tx, ctx) => listItems(tx, ctx))).find((i) => i.id === itemId)!;
    expect((await level()).reorderLevel).toBe(0); // no level, no warning: nothing is assumed
    expect(await code(as(cashier, org.orgId, (tx, ctx) => setReorderLevel(tx, ctx, itemId, 5)))).toBe("forbidden");
    expect(await code(as(other.owner, other.orgId, (tx, ctx) => setReorderLevel(tx, ctx, itemId, 5)))).toBe("not_found");
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => setReorderLevel(tx, ctx, itemId, 2.5)))).toBe("bad_quantity"); // a whole-unit item
    await as(org.owner, org.orgId, (tx, ctx) => setReorderLevel(tx, ctx, itemId, 5));
    const after = await level();
    expect(after).toMatchObject({ reorderLevel: 5, onHand: 4, value: 4800 });
    expect(await q(org.owner, org.orgId, "SELECT count(*)::int AS n FROM journal_entries")).toEqual([{ n: 1 }]); // the opening stock's only
  });
});

// The scenario of the independent test of phase 1 (2026-11-14): a shop that is not VAT-registered
// has 5 units bought at 12.50 (62.50 of opening stock) and sells one for 23 in cash. The profit of
// that sale is 23 − 12.50 = 10.50. The opening stock used to credit «فروقات الجرد» (an expense
// account), which showed 73. It is equity now: nothing of it reaches the income statement.
describe("opening stock is equity, never profit", () => {
  it("receipt and cash 23, stock left 50, profit 10.50; the books balance; a real count still goes to count differences", async () => {
    const org = await newOrg("محل الرصيد الافتتاحي");
    await as(org.owner, org.orgId, (tx, ctx) => setVatStatus(tx, ctx, "not_registered"));
    const { itemId, sale } = await as(org.owner, org.orgId, async (tx, ctx) => {
      const itemId = await createItem(tx, ctx, { name: "صنف الاختبار", salePrice: 2300, refCost: 1250 });
      await addOpeningStock(tx, ctx, { itemId, qty: 5, unitCost: 1250 });
      const reg = (await listRegisters(tx, ctx))[0] ?? null;
      const registerId = reg?.id ?? (await (await import("@/modules/pos/service")).setupPointOfSale(tx, ctx, { registerName: "الكاشير" })).registerId;
      const sessionId = await openSession(tx, ctx, registerId, 0);
      return { itemId, sale: await sell(tx, ctx, { sessionId, method: "cash", lines: [{ itemId, qty: 1 }] }) };
    });
    expect(sale).toMatchObject({ subtotal: 2300, tax: 0, total: 2300, cost: 1250 });

    const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    const net = (c: string) => { const r = tb.find((x) => x.code === c)!; return r.debit - r.credit; };
    expect(net("1101")).toBe(2300);   // the till: 23
    expect(net("1301")).toBe(5000);   // stock left: 4 × 12.50 = 50
    expect(net("3102")).toBe(-6250);  // opening balances (equity): 62.50
    expect(net("5103")).toBe(0);      // count differences: untouched
    expect(net("5102")).toBe(1250);   // cost of the unit sold
    expect(net("4102")).toBe(-2300);  // revenue
    expect(tb.reduce((a, r) => a + r.debit, 0)).toBe(tb.reduce((a, r) => a + r.credit, 0));

    const is = await as(org.owner, org.orgId, (tx, ctx) => incomeStatement(tx, ctx, "2000-01-01", "2100-01-01"));
    expect(is).toMatchObject({ totalRevenue: 2300, totalExpenses: 1250, netIncome: 1050 });
    expect(is.expenses.map((e) => e.code)).toEqual(["5102"]);
    const bs = await as(org.owner, org.orgId, (tx, ctx) => balanceSheet(tx, ctx, "2100-01-01"));
    expect(bs.totalAssets).toBe(7300); // 23 cash + 50 stock
    expect(bs.equity).toEqual([{ code: "3102", nameAr: "أرصدة افتتاحية", amount: 6250 }]);
    expect(bs.currentEarnings).toBe(1050);
    expect(bs.totalLiabilitiesAndEquity).toBe(7300);

    // The opening entry is its own kind of movement, recorded once per item and stock place.
    expect(await q(org.owner, org.orgId, "SELECT ref_type, qty::float8 AS qty, value::text FROM stock_moves WHERE kind = 'adjustment'")).toEqual([{ ref_type: "opening_stock", qty: 5, value: "6250" }]);
    expect(await q(org.owner, org.orgId, "SELECT count(*)::int AS n FROM audit_log WHERE action = 'stock.opening'")).toEqual([{ n: 1 }]);
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => addOpeningStock(tx, ctx, { itemId, qty: 2, unitCost: 1250 })))).toBe("opening_exists");
    expect(net("1301")).toBe(5000);

    // A real count that finds one unit more is a count difference, as before (that one does touch profit).
    await as(org.owner, org.orgId, async (tx, ctx) => {
      const wh = (await listWarehouses(tx, ctx))[0]!.id;
      await countStock(tx, ctx, { warehouseId: wh, reason: "جرد", lines: [{ itemId, counted: 5 }] });
    });
    const tb2 = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    const r5103 = tb2.find((x) => x.code === "5103")!;
    expect(r5103.credit - r5103.debit).toBe(1250);
    const r3102 = tb2.find((x) => x.code === "3102")!;
    expect(r3102.credit - r3102.debit).toBe(6250);
  });

  it("every company has the opening-balances account as equity, and one company's opening stock leaves another's books untouched", async () => {
    const org = await newOrg("محل قديم");
    const other = await newOrg("محل جنبه");
    expect(await q(org.owner, org.orgId, "SELECT name_ar, type FROM accounts WHERE code = '3102'")).toEqual([{ name_ar: "أرصدة افتتاحية", type: "equity" }]);
    await as(org.owner, org.orgId, async (tx, ctx) => {
      const id = await createItem(tx, ctx, { name: "صنف", salePrice: 1000, refCost: 400 });
      await addOpeningStock(tx, ctx, { itemId: id, qty: 3, unitCost: 400 });
    });
    expect(await q(other.owner, other.orgId, "SELECT count(*)::int AS n FROM journal_entries")).toEqual([{ n: 0 }]);
  });
});

describe("numbers typed with Arabic digits", () => {
  it("are read as the same number, and an empty or meaningless amount is refused instead of becoming zero", () => {
    expect(latinNumber("٢٣")).toBe("23");
    expect(latinNumber(" ١٢٫٥٠ ")).toBe("12.50");
    expect(latinNumber("۱۲۳")).toBe("123");
    expect(latinNumber("١٬٢٥٠")).toBe("1250");
    expect(poundsToPiasters("٢٣")).toBe(2300);
    expect(poundsToPiasters("١٢٫٥٠")).toBe(1250);
    expect(() => poundsToPiasters("12,5")).toThrow();   // a comma is not read as a decimal mark
    expect(() => poundsToPiasters("1,250")).toThrow();  // …so 1,250 is never 1.25
    expect(() => poundsToPiasters("-2")).toThrow();
    expect(() => poundsToPiasters("12.3.4")).toThrow();
    expect(() => poundsToPiasters("12abc")).toThrow();
    expect(poundsToPiasters("0")).toBe(0);
    expect(() => poundsToPiasters("")).toThrow();
    expect(() => poundsToPiasters(null)).toThrow();
    expect(() => poundsToPiasters("عشرة")).toThrow();
    const f = new FormData(); f.set("qty", "٥"); f.set("half", "٢٫٥"); f.set("bad", "خمسة");
    expect(formQty(f, "qty")).toBe(5);
    expect(formQty(f, "half")).toBe(2.5);
    expect(() => formQty(f, "bad")).toThrow();
    expect(formNumber("١٤")).toBe(14);
    expect(formNumber("", 14)).toBe(14);
    expect(Number.isNaN(formNumber("x"))).toBe(true);
  });
});

// Regressions from the independent tests of 2026-11-14.
//   1. «١٢٫٥٠» typed key by key gave 50: a browser number field reads an unfinished «12.» as empty.
//   2. The first cure dropped what it did not like: «-2» became a discount of 2, «12.3.4» became
//      12.34 and «12abc» became 12, with no word said.
// Amounts and quantities are text fields marked data-number. Their text is never cut down:
// it is shown as typed (Arabic digits in Latin) and judged. These are the rules.
describe("typing a number key by key", () => {
  const money = { min: "0", step: "0.01" };
  /** Types the characters one at a time, as a keyboard does: what the field shows, and what it says, after each key. */
  const type = (keys: string, rule: { min?: string; max?: string; step?: string } = money) => {
    let v = "";
    return [...keys].map((k) => { v = showNumberText(v + k); return `${v}${numberProblem(v, rule, false) ? " ✗" + numberProblem(v, rule, false) : ""}`; });
  };

  it("keeps every unfinished state without a complaint: ١٢٫٥٠ is 1, 12, 12., 12.5, 12.50 and never 50", () => {
    expect(type("١٢٫٥٠")).toEqual(["1", "12", "12.", "12.5", "12.50"]);
    expect(type("12.50")).toEqual(["1", "12", "12.", "12.5", "12.50"]);
    expect(type("۱۲٫۵")).toEqual(["1", "12", "12.", "12.5"]);
    expect(type("٫٥")).toEqual([".", ".5"]);
    // «12.» then 5: no error on the way, 12.5 at the end.
    expect(numberProblem("12.", money, false)).toBeNull();
    expect(numberProblem("12.5", money, true)).toBeNull();
    expect(numberProblem("١٢٫٥٠", money, true)).toBeNull();
  });

  it("never drops a character to make a number: a minus, a letter, a second decimal mark and a comma stay and are named", () => {
    // «-2» in a discount (min 0): shown as typed, refused as a minus. Never 2.
    expect(type("-2")).toEqual(["- ✗minus", "-2 ✗minus"]);
    expect(type("-٥")).toEqual(["- ✗minus", "-5 ✗minus"]);
    expect(type("12.3.4")).toEqual(["1", "12", "12.", "12.3", "12.3. ✗bad", "12.3.4 ✗bad"]);   // never 12.34
    expect(type("12abc")).toEqual(["1", "12", "12a ✗bad", "12ab ✗bad", "12abc ✗bad"]);        // never 12
    expect(type("١٢٫٫٥")).toEqual(["1", "12", "12.", "12.. ✗bad", "12..5 ✗bad"]);
    expect(type("1,250")).toEqual(["1", "1, ✗bad", "1,2 ✗bad", "1,25 ✗bad", "1,250 ✗bad"]);    // never 1.25
    expect(type("2-")).toEqual(["2", "2- ✗bad"]);
    expect(type("+5")).toEqual(["+ ✗bad", "+5 ✗bad"]);
    // The text is the same length as what was typed, always (the cursor never jumps, nothing vanishes).
    for (const t of ["١٢٫٥٠", "-2", "12abc", "12.3.4", "١٬٢٥٠", " 5 "]) expect(showNumberText(t)).toHaveLength(t.length);
    // A field that may go below zero takes the minus.
    expect(type("-5", { step: "0.01" })).toEqual(["-", "-5"]);
    expect(type("-5", { min: "-10", step: "1" })).toEqual(["-", "-5"]);
  });

  it("when typing ends, an unfinished number is the number typed so far, and a text that is not a number stays wrong", () => {
    expect(finishNumberText("12.")).toBe("12");
    expect(finishNumberText("12.50")).toBe("12.50");
    expect(finishNumberText(".5")).toBe("0.5");
    expect(finishNumberText("")).toBe("");
    // Not numbers: returned as typed, and judged wrong. Never emptied, never repaired.
    for (const t of [".", "-", "-2x", "12abc", "12.3.4", "1,250"]) expect(finishNumberText(t)).toBe(t);
    expect(numberProblem(".", money, false)).toBeNull();     // still typing
    expect(numberProblem(".", money, true)).toBe("bad");     // left like that
    expect(numberProblem("-", { step: "any" }, true)).toBe("bad");
    expect(numberProblem("-2", money, true)).toBe("minus");
    expect(numberProblem("12abc", money, true)).toBe("bad");
    expect(numberProblem("12.3.4", money, true)).toBe("bad");
    // What the server then reads is the same amount.
    expect(poundsToPiasters(finishNumberText(showNumberText("١٢٫٥٠")))).toBe(1250);
  });

  it("a paste follows the same rules: a whole number (grouping marks allowed) is written plainly, anything else is judged as typed text", () => {
    expect(pastedNumber("١٢٫٥٠")).toBe("12.50");
    expect(pastedNumber(" 12.50 ")).toBe("12.50");
    expect(pastedNumber("١٬٢٥٠٫٥")).toBe("1250.5");
    expect(pastedNumber("1,250.50")).toBe("1250.50");
    expect(pastedNumber("1,250,000")).toBe("1250000");
    for (const t of ["45abc", "12,5", "1,25", "1.2.3", "جنيه", ""]) expect(pastedNumber(t)).toBeNull();
    // Not a whole number: it goes into the field as it is and gets the same verdict as typing it.
    expect(numberProblem(showNumberText("45abc"), money)).toBe("bad");
    expect(numberProblem(showNumberText("12,5"), money)).toBe("bad");
    // A pasted negative is a number; whether the field takes it is the field's rule, as for typing.
    expect(pastedNumber("-5")).toBe("-5");
    expect(numberProblem("-5", money)).toBe("minus");
  });

  it("the field's own min, max and step still decide, exactly as a number field's do", () => {
    expect(numberProblem("12.50", money)).toBeNull();
    expect(numberProblem("12.", money)).toBeNull();          // unfinished, still 12
    expect(numberProblem("0", money)).toBeNull();
    expect(numberProblem("", money)).toBeNull();             // empty is for `required` to judge
    expect(numberProblem("1.234", money)).toBe("step");      // no third decimal in an amount
    expect(numberProblem("0.1", money)).toBeNull();
    expect(numberProblem("0.07", money)).toBeNull();         // decimal arithmetic does not misjudge
    // A whole-number field (no step given): no fractions get in. Fields with decimals take them.
    expect(numberProblem("3", { min: "1" })).toBeNull();
    expect(numberProblem("2.5", { min: "1" })).toBe("step");
    expect(numberProblem("2.", { min: "1" }, false)).toBeNull();
    expect(numberProblem("0", { min: "1" })).toBe("under");
    expect(numberProblem("101", { min: "0", max: "100", step: "0.01" })).toBe("over");
    // A quantity whose decimals the item decides on the server: any decimals here, but not below its least.
    expect(numberProblem("2.5", { min: "0.001", step: "any" })).toBeNull();
    expect(numberProblem("0", { min: "0.001", step: "any" })).toBe("under");
    expect(numberProblem("-1", { min: "0.001", step: "any" })).toBe("minus");
  });

  it("no page uses a browser number field any more, and every number field keeps a numeric keypad", () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = path.join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".tsx")) files.push(p); } };
    walk(path.join(__dirname, "..", "src"));
    const bad: string[] = [];
    let fields = 0;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      if (/type="number"/.test(src)) bad.push(`${f}: type="number"`);
      for (const tag of src.match(/<input\b[^<]*?data-number[^<]*?\/>/gs) ?? []) { fields++; if (!/type="text"/.test(tag) || !/inputMode="(decimal|numeric)"/.test(tag)) bad.push(`${f}: ${tag.slice(0, 80)}`); }
    }
    expect(bad).toEqual([]);
    expect(fields).toBeGreaterThan(50);
  });
});
