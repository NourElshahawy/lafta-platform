// The cashier keeps what the seller chose (Phase 4, 2026-11-13). Before, a failed sale and «ضيفه
// واختاره» both went back to an empty sale form: the items, quantities and payment method were lost.
// Now the sale form's own fields go back in the address and the page fills them in again.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { basketFrom, basketQuery, BASKET_ROWS } from "@/app/app/erp/pos/basket";
import PosPage from "@/app/app/erp/pos/page";
import { posCustomerAction, sellAction } from "@/app/app/erp/advanced-actions";
import { countStock, createItem, listWarehouses } from "@/modules/inventory/service";
import { openSession, setupPointOfSale } from "@/modules/pos/service";
import { as, newOrg, type TestOrg } from "./helpers";

const session = vi.hoisted(() => ({ current: null as null | { user: unknown; org: unknown; orgs: unknown[] } }));
vi.mock("@/app/app/lib", async (original) => ({
  ...(await original<typeof import("@/app/app/lib")>()),
  requireSession: async () => session.current,
}));

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
/** Runs a form action and returns the address it sends the browser to. */
async function target(action: (f: FormData) => Promise<unknown>, f: FormData): Promise<URL> {
  try {
    await action(f);
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? "");
    if (digest.startsWith("NEXT_REDIRECT")) return new URL(digest.split(";")[2]!, "http://localhost");
    throw e;
  }
  throw new Error("the action did not redirect");
}

async function shop(): Promise<{ org: TestOrg; sessionId: string; lamp: string; cable: string }> {
  const org = await newOrg("محل السلة");
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const { registerId } = await setupPointOfSale(tx, ctx, { registerName: "نقطة البيع 1" });
    const wh = (await listWarehouses(tx, ctx))[0]!.id;
    const lamp = await createItem(tx, ctx, { name: "لمبة", salePrice: 5000 });
    const cable = await createItem(tx, ctx, { name: "سلك", salePrice: 2000 });
    await countStock(tx, ctx, { warehouseId: wh, reason: "رصيد أول المدة", lines: [{ itemId: lamp, counted: 2, unitCost: 3000 }, { itemId: cable, counted: 10, unitCost: 1000 }] });
    return { org, lamp, cable, sessionId: await openSession(tx, ctx, registerId, 0) };
  });
}

describe("the basket travels in the address", () => {
  it("keeps the sale form's own fields only, cut short, and reads them back", () => {
    const q = basketQuery(form({ sessionId: "s1", item_0: "a", qty_0: "3", disc_0: "5", item_2: "c", qty_2: "1.5", customerId: "k", method: "card", formKey: "secret", other: "x" }), { error: "رسالة" });
    const back = basketFrom(Object.fromEntries(new URLSearchParams(q)));
    expect(back).toEqual({
      session: "s1",
      lines: [{ item: "a", qty: "3", disc: "5" }, { item: "", qty: "", disc: "" }, { item: "c", qty: "1.5", disc: "" }, ...Array.from({ length: BASKET_ROWS - 3 }, () => ({ item: "", qty: "", disc: "" }))],
      customer: "k",
      method: "card",
      paidNow: "", paidMethod: "cash", dueDate: "", useCredit: "", draft: "", rev: "",
    });
    // The part of the customer's purchase credit asked for comes back as typed too (phase 2, slice C).
    expect(basketFrom(Object.fromEntries(new URLSearchParams(basketQuery(form({ sessionId: "s1", item_0: "a", customerId: "k", method: "cash", useCredit: "40" }))))).useCredit).toBe("40");
    // The saved draft the form is continuing travels with it, so a refused sale does not lose which draft it was.
    expect(basketFrom(Object.fromEntries(new URLSearchParams(basketQuery(form({ sessionId: "s1", item_0: "a", method: "cash", draftId: "d1", draftRevision: "3" })))))).toMatchObject({ draft: "d1", rev: "3" });
    // A sale on credit that failed comes back with its terms as typed (phase 2); a cash sale carries none.
    const credit = basketFrom(Object.fromEntries(new URLSearchParams(basketQuery(form({ sessionId: "s1", item_0: "a", qty_0: "1", customerId: "k", method: "credit", paidNow: "300", paidMethod: "card", dueDate: "2099-01-31" })))));
    expect(credit).toMatchObject({ method: "credit", paidNow: "300", paidMethod: "card", dueDate: "2099-01-31", customer: "k" });
    expect(basketQuery(form({ sessionId: "s1", item_0: "a", method: "cash", paidNow: "300", dueDate: "2099-01-31" }))).not.toMatch(/paid|due/);
    expect(q).not.toContain("formKey");
    expect(q).not.toContain("other");
    expect(new URLSearchParams(q).get("error")).toBe("رسالة");
    const cut = basketFrom({ item_0: "x".repeat(500), method: "bitcoin" });
    expect(cut.method).toBe("cash");
    expect(cut.lines).toHaveLength(BASKET_ROWS);
    expect(cut.lines[0]!.item).toBe("x".repeat(64));
  });
});

describe("the cashier keeps what the seller chose", () => {
  it("a failed sale goes back with its items, quantities, customer and method, and the page fills them in", async () => {
    const s = await shop();
    session.current = { user: s.org.owner, org: { id: s.org.orgId, name: "محل السلة" }, orgs: [] };
    // 3 lamps, only 2 in stock: refused, nothing recorded.
    const url = await target(sellAction, form({ sessionId: s.sessionId, formKey: crypto.randomUUID(), item_0: s.lamp, qty_0: "3", item_1: s.cable, qty_1: "4", method: "card" }));
    expect(url.pathname).toBe("/app/erp/pos");
    expect(url.searchParams.get("error")).toBeTruthy();
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ session: s.sessionId, item_0: s.lamp, qty_0: "3", item_1: s.cable, qty_1: "4", method: "card" });
    const sales = await as(s.org.owner, s.org.orgId, (tx) => tx.query("SELECT 1 FROM pos_sales"));
    expect(sales.rowCount).toBe(0);

    const html = renderToStaticMarkup(await PosPage({ searchParams: Promise.resolve(Object.fromEntries(url.searchParams)) }));
    expect(html).toContain(`<option value="${s.lamp}" selected="">`);
    expect(html).toContain(`<option value="${s.cable}" selected="">`);
    expect(html).toMatch(/name="qty_0"[^>]*value="3"/);
    expect(html).toMatch(/name="qty_1"[^>]*value="4"/);
    expect(html).toContain('<option value="card" selected="">');
  });

  it("adding a customer on the way keeps the basket and chooses the new customer", async () => {
    const s = await shop();
    session.current = { user: s.org.owner, org: { id: s.org.orgId, name: "محل السلة" }, orgs: [] };
    const url = await target(posCustomerAction, form({ sessionId: s.sessionId, item_0: s.cable, qty_0: "2", newCustomerName: "عم سيد", newCustomerPhone: "01001234567" }));
    expect(url.searchParams.get("ok")).toBeTruthy();
    expect(url.searchParams.get("item_0")).toBe(s.cable);
    expect(url.searchParams.get("qty_0")).toBe("2");
    const id = url.searchParams.get("customer")!;
    const named = await as(s.org.owner, s.org.orgId, (tx) => tx.query<{ name: string }>("SELECT name FROM customers WHERE id = $1", [id]));
    expect(named.rows[0]!.name).toBe("عم سيد");
    const html = renderToStaticMarkup(await PosPage({ searchParams: Promise.resolve(Object.fromEntries(url.searchParams)) }));
    expect(html).toContain(`<option value="${id}" selected="">`);
    expect(html).toContain(`<option value="${s.cable}" selected="">`);

    // No name: refused, and the basket still comes back.
    const bad = await target(posCustomerAction, form({ sessionId: s.sessionId, item_0: s.cable, qty_0: "2", newCustomerName: "" }));
    expect(bad.searchParams.get("error")).toBeTruthy();
    expect(bad.searchParams.get("item_0")).toBe(s.cable);
  });

  it("a basket in the address of another register's form is not applied to this one", async () => {
    const s = await shop();
    session.current = { user: s.org.owner, org: { id: s.org.orgId, name: "محل السلة" }, orgs: [] };
    const html = renderToStaticMarkup(await PosPage({ searchParams: Promise.resolve({ session: crypto.randomUUID(), item_0: s.lamp, qty_0: "7" }) }));
    expect(html).not.toContain(`<option value="${s.lamp}" selected="">`);
    expect(html).not.toMatch(/name="qty_0"[^>]*value="7"/);
  });
});
