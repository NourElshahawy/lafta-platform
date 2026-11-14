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
import { addOpeningStock, createItem, listItems, setReorderLevel } from "@/modules/inventory/service";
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
