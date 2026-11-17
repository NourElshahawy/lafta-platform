// Phase 3 wave 1: the import service against a real database (acceptance matrix A01-A25,
// docs/architecture/LAFTA_ARCHITECTURE_IMPORT_WAVE1.md). Every scenario checks that stock, the
// ledger and other companies are untouched.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { readImportFile } from "@/modules/imports/files";
import { batchReportCsv, batchView, checkBatch, createBatch, importChunk, myBatches, reviewRows, setMapping, type ReviewAction } from "@/modules/imports/service";
import type { ImportKind, Mapping } from "@/modules/imports/fields";
import { addOpeningStock, changeItemPrice, createItem } from "@/modules/inventory/service";
import { createCustomer } from "@/modules/catalog/service";
import { createSupplier } from "@/modules/purchasing/service";
import { addException } from "@/modules/orgs/exceptions";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg, type TestOrg } from "./helpers";
import { xlsx } from "./xlsx-fixture";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? "error");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const q = <T extends Record<string, unknown>>(org: TestOrg, sql: string, params: unknown[] = []) => withOrg(org.owner.id, org.orgId, async (tx) => (await tx.query<T>(sql, params)).rows);

async function upload(org: TestOrg, user: User, kind: ImportKind, content: string | Buffer, mapping?: Mapping, fileName = "file.csv") {
  const buf = typeof content === "string" ? Buffer.from(content, "utf8") : content;
  const parsed = readImportFile(buf);
  const { id, sameFileAs } = await as(user, org.orgId, (tx, ctx) => createBatch(tx, ctx, { kind, fileName, content: buf, parsed }));
  if (mapping) await as(user, org.orgId, (tx, ctx) => setMapping(tx, ctx, id, mapping));
  return { id, sameFileAs };
}
const check = (org: TestOrg, user: User, id: string) => as(user, org.orgId, (tx, ctx) => checkBatch(tx, ctx, id));
const review = (org: TestOrg, user: User, id: string, a: ReviewAction) => as(user, org.orgId, (tx, ctx) => reviewRows(tx, ctx, id, a));
async function importAll(org: TestOrg, user: User, id: string) {
  let total = { done: 0, refused: 0 }, guard = 0;
  for (;;) {
    const r = await as(user, org.orgId, (tx, ctx) => importChunk(tx, ctx, id));
    total = { done: total.done + r.done, refused: total.refused + r.refused };
    if (r.remaining === 0 || r.done + r.refused === 0 || ++guard > 500) return total;
  }
}
const view = (org: TestOrg, user: User, id: string, show: Parameters<typeof batchView>[3] = null) => as(user, org.orgId, (tx, ctx) => batchView(tx, ctx, id, show));
const rowsOf = (org: TestOrg, id: string) => q<{ row_no: number; state: string; decision: string | null; result_id: string | null; issues: { code: string }[] }>(org, "SELECT row_no, state, decision, result_id, issues FROM import_rows WHERE batch_id = $1 ORDER BY row_no", [id]);
/** What must never move in wave 1: stock, the ledger, debts. */
const untouchable = (org: TestOrg) => q<{ moves: number; levels: string; entries: number; lines: number; invoices: number; payments: number; credit: number }>(org,
  `SELECT (SELECT count(*)::int FROM stock_moves) AS moves, (SELECT coalesce(string_agg(item_id || ':' || qty, ',' ORDER BY item_id, warehouse_id), '') FROM stock_levels) AS levels,
          (SELECT count(*)::int FROM journal_entries) AS entries, (SELECT count(*)::int FROM journal_lines) AS lines,
          (SELECT count(*)::int FROM invoices) AS invoices, (SELECT count(*)::int FROM payments) AS payments, (SELECT count(*)::int FROM customer_credit_moves) AS credit`).then((r) => r[0]!);
const ITEM_MAP = { name: 0, sku: 1, salePrice: 2, barcode1: 3, barcodeUnit1: 4, barcode2: 5, barcodeUnit2: 6 };
const ITEM_HEAD = "الاسم,الكود,السعر,باركود,وحدة الباركود,باركود 2,وحدة الباركود 2\n";

describe("A01/A02/A05/A17/A19: a file of items, its errors, its barcodes, and nothing else moves", () => {
  it("valid rows are imported only after an explicit approval; invalid rows are reported by line; stock and ledger untouched", async () => {
    const org = await newOrg("استيراد أصناف");
    const before = await untouchable(org);
    const file = ITEM_HEAD +
      "شاي العروسة,T-001,25.50,0622100,قطعة,0622199,كرتونة\n" + // 2: two barcodes, two units
      ",X-2,10,,,,\n" +                                          // 3: no name
      "سكر,S-3,1,250,,,,\n" +                                    // 4: an unquoted «1,250» shifts the columns: refused, never «price 1, barcode 250»
      "أرز,R-4,12.345,,,,\n" +                                   // 5: three decimals
      "مكرونة,M-5,0,,,,\n";                                      // 6: price 0 is a price
    const { id } = await upload(org, org.owner, "items", file, ITEM_MAP);
    const counts = await check(org, org.owner, id);
    expect(counts).toMatchObject({ new: 2, invalid: 3 });
    // Nothing is created until approved.
    expect(await importAll(org, org.owner, id)).toEqual({ done: 0, refused: 0 });
    expect(await q(org, "SELECT count(*)::int AS n FROM items WHERE sku IN ('T-001','S-3','M-5')")).toEqual([{ n: 0 }]);
    expect(await review(org, org.owner, id, { action: "createAllNew" })).toBe(2);
    expect(await importAll(org, org.owner, id)).toEqual({ done: 2, refused: 0 });
    const items = await q<{ sku: string; name: string; sale_price: string; unit: string }>(org, "SELECT sku, name, sale_price, unit FROM items WHERE sku IN ('T-001','S-3','M-5') ORDER BY sku");
    expect(items.map((i) => [i.sku, i.name, Number(i.sale_price), i.unit])).toEqual([["M-5", "مكرونة", 0, "قطعة"], ["T-001", "شاي العروسة", 2550, "قطعة"]]);
    expect(await q(org, "SELECT barcode, unit FROM item_barcodes ORDER BY barcode")).toEqual([{ barcode: "0622100", unit: "قطعة" }, { barcode: "0622199", unit: "كرتونة" }]);
    const rows = await rowsOf(org, id);
    expect(rows.map((r) => [r.row_no, r.state])).toEqual([[2, "imported"], [3, "invalid"], [4, "invalid"], [5, "invalid"], [6, "imported"]]);
    expect(rows[1]!.issues.map((i) => i.code)).toEqual(["required"]);
    expect(rows[2]!.issues.map((i) => i.code)).toContain("extra_cells");
    expect(rows[3]!.issues.map((i) => i.code)).toEqual(["money"]);
    expect(await untouchable(org)).toEqual(before);
    const report = await as(org.owner, org.orgId, (tx, ctx) => batchReportCsv(tx, ctx, id));
    expect(report.csv.startsWith("﻿")).toBe(true);
    expect(report.csv.split("\r\n").length).toBe(7);
    expect(report.csv).toContain("\"3\",\"مرفوض: بيانات مش صحيحة\"");
  });

  it("A17: columns of quantities, balances or debts are listed as not imported; an XLSX with formulas imports values only", async () => {
    const org = await newOrg("استيراد بأرصدة");
    const before = await untouchable(org);
    const f = xlsx([{ name: "أصناف", rows: [["الاسم", "الكود", "السعر", "الكمية", "الرصيد الافتتاحي"], ["فول", "F1", 12, 50, 600], ["عدس", "A1", { f: "B2*2" }, 10, 100]] }]);
    const { id } = await upload(org, org.owner, "items", f, { name: 0, sku: 1, salePrice: 2 }, "items.xlsx");
    await check(org, org.owner, id);
    const v = await view(org, org.owner, id, "invalid");
    expect(v.ignoredColumns).toEqual(["الكمية", "الرصيد الافتتاحي"]);
    expect(v.rows.map((r) => [r.rowNo, r.issues[0]!.code])).toEqual([[3, "formula"]]);
    await review(org, org.owner, id, { action: "createAllNew" });
    await importAll(org, org.owner, id);
    expect(await q(org, "SELECT sku, sale_price::int AS p FROM items WHERE sku = 'F1'")).toEqual([{ sku: "F1", p: 1200 }]);
    expect(await untouchable(org)).toEqual(before);
  });
});

describe("A03/A04/A06: a barcode is one item's within a company, and only within it", () => {
  it("a row whose barcode belongs to an item IS that item (review the differences), never a second item; codes split between items are refused; repeats in the file are refused", async () => {
    const org = await newOrg("باركود واحد");
    const a = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "شاي", sku: "TEA", salePrice: 1000 }));
    const b = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "بن", sku: "COF", salePrice: 2000 }));
    const seed = await upload(org, org.owner, "items", ITEM_HEAD + "شاي,TEA,10,111,قطعة,,\n", ITEM_MAP);
    await check(org, org.owner, seed.id); await review(org, org.owner, seed.id, { action: "skipAllExisting" });
    await q(org, "INSERT INTO item_barcodes (org_id, item_id, barcode, unit, created_by) VALUES ($1, $2, '111', 'قطعة', $3), ($1, $2, '112', 'كرتونة', $3)", [org.orgId, a, org.owner.id]);
    const file = ITEM_HEAD +
      "شاي أخضر,,10,111,قطعة,,\n" +   // 2: barcode of TEA -> TEA, name differs -> existing
      "خليط,COF,10,112,كرتونة,,\n" +  // 3: SKU of COF and a barcode of TEA -> conflict
      "جديد 1,N1,5,999,قطعة,,\n" +    // 4: 999 repeated in the file -> conflict
      "جديد 2,N2,5,999,قطعة,,\n" +    // 5
      "جديد 3,N1,5,,,,\n";            // 6: N1 repeated -> conflict
    const { id } = await upload(org, org.owner, "items", file, ITEM_MAP);
    await check(org, org.owner, id);
    const rows = await rowsOf(org, id);
    expect(rows.map((r) => [r.row_no, r.state])).toEqual([[2, "existing"], [3, "conflict"], [4, "conflict"], [5, "conflict"], [6, "conflict"]]);
    expect(rows[1]!.issues[0]!.code).toBe("codes_split");
    expect(rows[2]!.issues[0]!.code).toBe("repeated_in_file");
    // A conflict can only be skipped.
    const r3 = (await q<{ id: string }>(org, "SELECT id FROM import_rows WHERE batch_id = $1 AND row_no = 3", [id]))[0]!.id;
    expect(await code(review(org, org.owner, id, { action: "create", rowIds: [r3] }))).toBe("import_decision");
    // The database itself refuses a barcode on a second item, whoever writes (the app role here).
    expect(await code(q(org, "INSERT INTO item_barcodes (org_id, item_id, barcode, unit, created_by) VALUES ($1, $2, '111', 'قطعة', $3)", [org.orgId, b, org.owner.id]))).toBe("duplicate"); // 23505
    expect(await code(q(org, "INSERT INTO item_barcodes (org_id, item_id, barcode, unit, created_by) VALUES ($1, $2, '12 3', 'قطعة', $3)", [org.orgId, b, org.owner.id]))).toBe("rejected"); // 23514
    expect(await code(q(org, "UPDATE item_barcodes SET item_id = $1", [b]))).toBe("42501");
    expect(await code(q(org, "DELETE FROM item_barcodes"))).toBe("42501");
  });

  it("a SKU and a barcode are one code space: a file barcode that is an item's SKU IS that item; a new barcode equal to another item's SKU is never given to a second item", async () => {
    const org = await newOrg("كود واحد للصنف");
    const typed = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "مكواة", sku: "6221234567890", salePrice: 50000 }));
    const { id } = await upload(org, org.owner, "items", ITEM_HEAD + "مكواة بخار,,500,6221234567890,قطعة,,\nحاجة تانية,NEW1,9,,,6221234567890,كرتونة\n", ITEM_MAP);
    await check(org, org.owner, id);
    const rows = await rowsOf(org, id);
    expect(rows.map((r) => r.state)).toEqual(["conflict", "conflict"]); // the same code twice in the file
    const one = await upload(org, org.owner, "items", ITEM_HEAD + "مكواة بخار,,500,6221234567890,قطعة,,\n", ITEM_MAP);
    await check(org, org.owner, one.id);
    const v = await view(org, org.owner, one.id, "existing");
    expect(v.rows[0]!.matchName).toContain("مكواة");
    expect(v.rows[0]!.changes.map((c) => c.field)).toEqual(["name"]); // the code is already the item's: no «new barcode»
    const other = await upload(org, org.owner, "items", ITEM_HEAD + "منتج تاني,X9,9,6221234567890,قطعة,,\n", ITEM_MAP);
    await check(org, org.owner, other.id);
    expect((await rowsOf(org, other.id))[0]!.state).toBe("existing"); // it points at the iron, never a second item
    expect(await q(org, "SELECT count(*)::int AS n FROM items WHERE id <> $1", [typed])).toEqual([{ n: 0 }]);
  });

  it("A04: the same barcode in another company is allowed and never seen", async () => {
    const one = await newOrg("شركة أ");
    const two = await newOrg("شركة ب");
    for (const org of [one, two]) {
      const { id } = await upload(org, org.owner, "items", ITEM_HEAD + "شاي,TEA,10,555,قطعة,,\n", ITEM_MAP);
      expect(await check(org, org.owner, id)).toMatchObject({ new: 1 });
      await review(org, org.owner, id, { action: "createAllNew" });
      expect(await importAll(org, org.owner, id)).toEqual({ done: 1, refused: 0 });
    }
    expect(await q(one, "SELECT count(*)::int AS n FROM item_barcodes")).toEqual([{ n: 1 }]);
    expect(await q(two, "SELECT count(*)::int AS n FROM item_barcodes")).toEqual([{ n: 1 }]);
  });
});

describe("A07/A08/A09: similar is not the same; an existing record changes only on approval", () => {
  it("A07: a similar item name asks same / different / later; same shows the differences; different creates; later stays", async () => {
    const org = await newOrg("أسماء متشابهة");
    const tea = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "زيت عافية", salePrice: 5000 }));
    const { id } = await upload(org, org.owner, "items", ITEM_HEAD + "زيت عافيه,,55,,,,\nعافية زيت,,50,,,,\nزيت  عافيّة,,50,,,,\n", ITEM_MAP);
    await check(org, org.owner, id);
    const v = await view(org, org.owner, id, "possible");
    expect(v.rows.map((r) => r.candidates.map((c) => c.key))).toEqual([[tea], [tea], [tea]]);
    const [r1, r2, r3] = v.rows;
    await review(org, org.owner, id, { action: "same", rowId: r1!.id, candidate: { id: tea } });
    await review(org, org.owner, id, { action: "different", rowId: r2!.id });
    await review(org, org.owner, id, { action: "later", rowIds: [r3!.id] });
    const after = await rowsOf(org, id);
    expect(after.map((r) => [r.state, r.decision])).toEqual([["existing", null], ["new", null], ["possible", "later"]]);
    const ex = await view(org, org.owner, id, "existing");
    expect(ex.rows[0]!.changes.map((c) => [c.field, c.from, c.to])).toEqual([["name", "زيت عافية", "زيت عافيه"], ["salePrice", 5000, 5500]]);
    await review(org, org.owner, id, { action: "create", rowIds: [r2!.id] });
    expect(await importAll(org, org.owner, id)).toEqual({ done: 1, refused: 0 });
    expect(await q(org, "SELECT count(*)::int AS n FROM items")).toEqual([{ n: 2 }]);
    expect(await q(org, "SELECT name, sale_price::int AS p FROM items WHERE id = $1", [tea])).toEqual([{ name: "زيت عافية", p: 5000 }]);
  });

  it("A08: an update needs the decision, changes the price through the price rules (with the file named), and someone without price.manage cannot", async () => {
    const org = await newOrg("تحديث أسعار");
    const item = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "عصير", sku: "J1", salePrice: 1000 }));
    const manager = await addTeamMember(org, "branch_manager", org.branchId); // inventory.manage, not price.manage
    const file = ITEM_HEAD + "عصير برتقال,J1,12.50,,,,\n";
    for (const who of [manager, org.owner]) {
      const { id } = await upload(org, who, "items", file, ITEM_MAP);
      await check(org, who, id);
      const v = await view(org, who, id, "existing");
      expect(v.rows[0]!.changes.map((c) => c.field)).toEqual(["name", "salePrice"]);
      await review(org, who, id, { action: "update", rowIds: [v.rows[0]!.id] });
      const r = await importAll(org, who, id);
      if (who === manager) {
        expect(r).toEqual({ done: 0, refused: 1 });
        const back = await rowsOf(org, id);
        expect([back[0]!.state, back[0]!.decision, back[0]!.issues.at(-1)!.code]).toEqual(["existing", null, "forbidden"]);
        expect(await q(org, "SELECT name, sale_price::int AS p FROM items WHERE id = $1", [item])).toEqual([{ name: "عصير", p: 1000 }]); // nothing half-done
      } else {
        expect(r).toEqual({ done: 1, refused: 0 });
      }
    }
    expect(await q(org, "SELECT name, sale_price::int AS p FROM items WHERE id = $1", [item])).toEqual([{ name: "عصير برتقال", p: 1250 }]);
    const h = await q<{ old_price: string; new_price: string; reason: string }>(org, "SELECT old_price, new_price, reason FROM item_price_changes WHERE item_id = $1 ORDER BY changed_at DESC LIMIT 1", [item]);
    expect([Number(h[0]!.old_price), Number(h[0]!.new_price), h[0]!.reason]).toEqual([1000, 1250, "استيراد من ملف «file.csv» سطر 2"]);
  });

  it("A09: customers and suppliers sharing a phone, a name or a tax id are possible matches, never merged by themselves", async () => {
    const org = await newOrg("عملاء وموردين");
    const c1 = await as(org.owner, org.orgId, (tx, ctx) => createCustomer(tx, ctx, { name: "محمد علي", phone: "01012345678" }));
    const s1 = await as(org.owner, org.orgId, (tx, ctx) => createSupplier(tx, ctx, { name: "شركة النور", taxId: "123456789" }));
    const cust = await upload(org, org.owner, "customers", "الاسم,الموبايل\nأحمد سيد,+20 101 234 5678\nمحمد  على,\nمنى,01099999999\n", { name: 0, phone: 1 });
    await check(org, org.owner, cust.id);
    expect((await rowsOf(org, cust.id)).map((r) => r.state)).toEqual(["possible", "possible", "new"]);
    const v = await view(org, org.owner, cust.id, "possible");
    expect(v.rows.map((r) => r.candidates.map((c) => c.key))).toEqual([[c1], [c1]]);
    const sup = await upload(org, org.owner, "suppliers", "اسم المورد,الرقم الضريبي\nالنور للتجارة,123456789\n", { name: 0, taxId: 1 });
    await check(org, org.owner, sup.id);
    const sv = await view(org, org.owner, sup.id, "possible");
    expect(sv.rows[0]!.candidates.map((c) => c.key)).toEqual([s1]);
    // Approving every NEW row creates only Mona; the possible ones wait.
    await review(org, org.owner, cust.id, { action: "createAllNew" });
    expect(await importAll(org, org.owner, cust.id)).toEqual({ done: 1, refused: 0 });
    expect(await q(org, "SELECT count(*)::int AS n FROM customers")).toEqual([{ n: 2 }]);
  });
});

describe("A10/A11/A20: again, twice, at once, and after corrections: never twice", () => {
  it("A10/A20: the same file again shows the same file and finds every row already there; corrected rows import alone", async () => {
    const org = await newOrg("رفع تاني");
    const first = ITEM_HEAD + "بسكويت,B1,5,,,,\nشيبسي,C1,abc,,,,\n";
    const a = await upload(org, org.owner, "items", first, ITEM_MAP);
    await check(org, org.owner, a.id); await review(org, org.owner, a.id, { action: "createAllNew" }); await importAll(org, org.owner, a.id);
    const again = await upload(org, org.owner, "items", first, ITEM_MAP);
    expect(again.sameFileAs).toBe(a.id);
    expect(await check(org, org.owner, again.id)).toMatchObject({ unchanged: 1, invalid: 1 });
    const fixed = await upload(org, org.owner, "items", ITEM_HEAD + "بسكويت,B1,5,,,,\nشيبسي,C1,7,,,,\n", ITEM_MAP);
    expect(await check(org, org.owner, fixed.id)).toMatchObject({ unchanged: 1, new: 1 });
    await review(org, org.owner, fixed.id, { action: "createAllNew" });
    expect(await importAll(org, org.owner, fixed.id)).toEqual({ done: 1, refused: 0 });
    expect(await q(org, "SELECT sku FROM items ORDER BY sku")).toEqual([{ sku: "B1" }, { sku: "C1" }]);
  });

  it("A10: two imports of the same batch at once, and a retry after a lost answer: each row once", async () => {
    const org = await newOrg("ضغطتين");
    const lines = Array.from({ length: 150 }, (_, i) => `صنف ${i},K${i},${i},,,,`).join("\n");
    const { id } = await upload(org, org.owner, "items", ITEM_HEAD + lines + "\n", ITEM_MAP);
    await check(org, org.owner, id); await review(org, org.owner, id, { action: "createAllNew" });
    const [x, y] = await Promise.all([as(org.owner, org.orgId, (tx, ctx) => importChunk(tx, ctx, id)), as(org.owner, org.orgId, (tx, ctx) => importChunk(tx, ctx, id))]);
    expect(x.done + y.done).toBe(150);
    expect(await importAll(org, org.owner, id)).toEqual({ done: 0, refused: 0 }); // the retry finds nothing left
    expect(await q(org, "SELECT count(*)::int AS n FROM items")).toEqual([{ n: 150 }]);
    // A final row is final in the database too, whoever writes.
    expect(await code(q(org, "UPDATE import_rows SET state = 'new', done_at = NULL, result_id = NULL WHERE batch_id = $1 AND row_no = 2", [id]))).toBe("rejected"); // 23514 from the trigger
  });

  it("A11: two people importing the same new barcode, and the same new customer, at the same moment: one record, the other row back to review", async () => {
    const org = await newOrg("استيراد متزامن");
    const second = await addTeamMember(org, "admin");
    const items = await Promise.all([org.owner, second].map(async (u) => {
      const b = await upload(org, u, "items", ITEM_HEAD + `منتج ${u.id.slice(0, 4)},,9,777,قطعة,,\n`, ITEM_MAP);
      await check(org, u, b.id); await review(org, u, b.id, { action: "createAllNew" });
      return { u, id: b.id };
    }));
    const r = await Promise.all(items.map((b) => importAll(org, b.u, b.id)));
    expect(r.map((x) => x.done).sort()).toEqual([0, 1]);
    expect(await q(org, "SELECT count(*)::int AS n FROM item_barcodes WHERE barcode = '777'")).toEqual([{ n: 1 }]);
    const losing = items[r.findIndex((x) => x.done === 0)]!;
    expect((await rowsOf(org, losing.id))[0]!.state).toBe("existing"); // it now IS that item: review again
    const custs = await Promise.all([org.owner, second].map(async (u) => {
      const b = await upload(org, u, "customers", "الاسم,الموبايل\nسارة حسن,01155555555\n", { name: 0, phone: 1 });
      await check(org, u, b.id); await review(org, u, b.id, { action: "createAllNew" });
      return { u, id: b.id };
    }));
    const rc = await Promise.all(custs.map((b) => importAll(org, b.u, b.id)));
    expect(rc.map((x) => x.done).sort()).toEqual([0, 1]);
    expect(await q(org, "SELECT count(*)::int AS n FROM customers WHERE name = 'سارة حسن'")).toEqual([{ n: 1 }]);
  });
});

describe("A11/A25: two imports updating the same records in opposite orders", () => {
  it("no deadlock: one waits for the other, both finish, each change applied once, in both orders", async () => {
    const org = await newOrg("تحديث متعاكس");
    const second = await addTeamMember(org, "admin");
    // 20 items, each with two codes: a SKU (S<i>) and a barcode (B<i>). Batch A reaches them through the SKUs
    // in ascending order, batch B through the barcodes in DESCENDING order, with names that share no key:
    // their code and name keys are disjoint, and only the record itself is common to both.
    const N = 20;
    for (let i = 0; i < N; i++) {
      const id = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: `صنف رقم ${i}`, sku: `S${i}`, salePrice: 100 }));
      await q(org, "INSERT INTO item_barcodes (org_id, item_id, barcode, unit, created_by) VALUES ($1, $2, $3, 'قطعة', $4)", [org.orgId, id, `B${i}`, org.owner.id]);
    }
    const prep = async (u: User, lines: string) => {
      const b = await upload(org, u, "items", "الاسم,الكود,السعر\n" + lines, { name: 0, sku: 1, salePrice: 2 });
      await check(org, u, b.id);
      await review(org, u, b.id, { action: "update", rowIds: (await view(org, u, b.id, "existing")).rows.map((r) => r.id) });
      return b.id;
    };
    const idx = Array.from({ length: N }, (_, i) => i);
    const a = await prep(org.owner, idx.map((i) => `أ${i},S${i},2`).join("\n") + "\n");
    const b = await prep(second, [...idx].reverse().map((i) => `ب${i},B${i},3`).join("\n") + "\n");
    const [ra, rb] = await Promise.all([importAll(org, org.owner, a), importAll(org, second, b)]);
    // One applies all 20; the other finds every record changed since its review: back to review, no overwrite.
    expect([ra, rb].sort((m, n) => n.done - m.done)).toEqual([{ done: N, refused: 0 }, { done: 0, refused: N }]);
    const price = ra.done === N ? 200 : 300;
    expect(await q(org, "SELECT DISTINCT sale_price::int AS p FROM items")).toEqual([{ p: price }]);
    const loser = ra.done === N ? b : a;
    expect(new Set((await rowsOf(org, loser)).map((r) => `${r.state}:${r.issues.at(-1)!.code}`))).toEqual(new Set(["existing:changed_since_review"]));
  });
});

describe("A12/A13/A14/A21/A22: who may do it, whose batch it is, and what changed meanwhile", () => {
  it("A12: another member's batch is not found; without the right nothing starts; a cashier imports nothing; a branch manager may import customers", async () => {
    const org = await newOrg("صلاحيات الاستيراد");
    const admin = await addTeamMember(org, "admin");
    const cashier = await addTeamMember(org, "receptionist", org.branchId);
    const accountant = await addTeamMember(org, "accountant"); // purchase.manage only
    const provider = await addTeamMember(org, "provider", org.branchId); // no import right at all
    const { id } = await upload(org, org.owner, "items", ITEM_HEAD + "قلم,P1,3,,,,\n", ITEM_MAP);
    await check(org, org.owner, id);
    for (const op of [
      () => view(org, admin, id), () => review(org, admin, id, { action: "createAllNew" }), () => as(admin, org.orgId, (tx, ctx) => importChunk(tx, ctx, id)),
      () => as(admin, org.orgId, (tx, ctx) => batchReportCsv(tx, ctx, id)), () => as(admin, org.orgId, (tx, ctx) => setMapping(tx, ctx, id, ITEM_MAP)),
    ]) expect(await code(op())).toBe("not_found");
    expect(await code(upload(org, cashier, "items", ITEM_HEAD + "x,,1,,,,\n"))).toBe("forbidden");
    expect(await code(upload(org, cashier, "customers", "الاسم\nعميل\n"))).toBe("forbidden"); // one customer at the counter, never a file (Q-P3-PERM-01)
    const manager = await addTeamMember(org, "branch_manager", org.branchId); // sales.manage
    expect(await code(upload(org, manager, "customers", "الاسم\nعميل\n"))).toBe("ok");
    expect(await code(upload(org, accountant, "customers", "الاسم\nعميل\n"))).toBe("forbidden");
    expect(await code(as(provider, org.orgId, (tx, ctx) => myBatches(tx, ctx)))).toBe("forbidden");
    expect(await code(upload(org, provider, "suppliers", "الاسم\nمورد\n"))).toBe("forbidden");
    expect(await code(upload(org, accountant, "suppliers", "الاسم\nمورد\n"))).toBe("ok"); // purchase.manage
  });

  it("A13: the right taken away after review: the import is refused at its decision point, nothing written", async () => {
    const org = await newOrg("سحب صلاحية قبل الاستيراد");
    const admin = await addTeamMember(org, "admin");
    const m = (await q<{ id: string }>(org, "SELECT id FROM memberships WHERE user_id = $1", [admin.id]))[0]!.id;
    const { id } = await upload(org, admin, "items", ITEM_HEAD + "ورق,W1,2,,,,\n", ITEM_MAP);
    await check(org, admin, id); await review(org, admin, id, { action: "createAllNew" });
    await as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "inventory.manage", effect: "deny" }));
    expect(await code(as(admin, org.orgId, (tx, ctx) => importChunk(tx, ctx, id)))).toBe("forbidden");
    expect(await q(org, "SELECT count(*)::int AS n FROM items")).toEqual([{ n: 0 }]);
  });

  it("A13/A25: a change of access while a chunk is being imported waits for it (no deadlock), and the next chunk is refused", async () => {
    const org = await newOrg("تغيير صلاحيات وقت الاستيراد");
    const admin = await addTeamMember(org, "admin");
    const m = (await q<{ id: string }>(org, "SELECT id FROM memberships WHERE user_id = $1", [admin.id]))[0]!.id;
    const lines = Array.from({ length: 250 }, (_, i) => `ص ${i},Z${i},1,,,,`).join("\n");
    const { id } = await upload(org, admin, "items", ITEM_HEAD + lines + "\n", ITEM_MAP);
    await check(org, admin, id); await review(org, admin, id, { action: "createAllNew" });
    const order: string[] = [];
    const chunk = as(admin, org.orgId, (tx, ctx) => importChunk(tx, ctx, id)).then((r) => { order.push("chunk"); return r; });
    await sleep(30);
    const change = as(org.owner, org.orgId, (tx, ctx) => addException(tx, ctx, { membershipId: m, permission: "inventory.manage", effect: "deny" })).then(() => order.push("change"));
    const [r] = await Promise.all([chunk, change]);
    expect(order[0]).toBe("chunk");
    expect(r.done).toBe(100);
    expect(await code(as(admin, org.orgId, (tx, ctx) => importChunk(tx, ctx, id)))).toBe("forbidden");
    expect(await q(org, "SELECT count(*)::int AS n FROM items")).toEqual([{ n: 100 }]);
  });

  it("A14/A21: another company cannot see or touch a batch by its id, at the service or in the database; crafted row ids do nothing", async () => {
    const a = await newOrg("الشركة أ");
    const b = await newOrg("الشركة ب");
    const one = await upload(a, a.owner, "customers", "الاسم\nعميل أ\n", { name: 0 });
    await check(a, a.owner, one.id);
    const two = await upload(b, b.owner, "customers", "الاسم\nعميل ب\n", { name: 0 });
    await check(b, b.owner, two.id);
    expect(await code(view(b, b.owner, one.id))).toBe("not_found");
    expect(await code(as(b.owner, b.orgId, (tx, ctx) => batchReportCsv(tx, ctx, one.id)))).toBe("not_found");
    expect(await q(b, "SELECT count(*)::int AS n FROM import_rows WHERE batch_id = $1", [one.id])).toEqual([{ n: 0 }]);
    expect(await q(b, "SELECT count(*)::int AS n FROM import_batches WHERE id = $1", [one.id])).toEqual([{ n: 0 }]);
    const rowA = (await q<{ id: string }>(a, "SELECT id FROM import_rows WHERE batch_id = $1", [one.id]))[0]!.id;
    expect(await code(review(b, b.owner, two.id, { action: "create", rowIds: [rowA] }))).toBe("import_decision");
    expect(await code(q(b, "UPDATE import_rows SET decision = 'create', decided_by = $2, decided_at = now() WHERE id = $1", [rowA, b.owner.id]).then((r) => (r as unknown[]).length))).toBe("ok");
    expect((await rowsOf(a, one.id))[0]!.decision).toBeNull();
    // Crafted: a candidate that was not offered, a row of another batch.
    const c = await as(a.owner, a.orgId, (tx, ctx) => createCustomer(tx, ctx, { name: "عميل أ" }));
    const mine = await upload(a, a.owner, "customers", "الاسم\nعميل أ\n", { name: 0 });
    await check(a, a.owner, mine.id);
    const row = (await rowsOf(a, mine.id))[0]!;
    const rid = (await q<{ id: string }>(a, "SELECT id FROM import_rows WHERE batch_id = $1", [mine.id]))[0]!.id;
    expect(row.state).toBe("possible");
    const other = await as(a.owner, a.orgId, (tx, ctx) => createCustomer(tx, ctx, { name: "غريب" }));
    expect(await code(review(a, a.owner, mine.id, { action: "same", rowId: rid, candidate: { id: other } }))).toBe("import_decision");
    expect(await code(review(a, a.owner, one.id, { action: "same", rowId: rid, candidate: { id: c } }))).toBe("import_decision");
  });

  it("A22: an item stopped, or changed by someone else, between review and import: refused and back to review, nothing applied", async () => {
    const org = await newOrg("تغيير بين المراجعة والحفظ");
    const i1 = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "مياه", sku: "W1", salePrice: 500 }));
    const i2 = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "صابون", sku: "S1", salePrice: 900 }));
    const { id } = await upload(org, org.owner, "items", ITEM_HEAD + "مياه,W1,6,,,,\nصابون,S1,10,,,,\n", ITEM_MAP);
    await check(org, org.owner, id);
    const ex = await view(org, org.owner, id, "existing");
    await review(org, org.owner, id, { action: "update", rowIds: ex.rows.map((r) => r.id) });
    await q(org, "UPDATE items SET is_active = false WHERE id = $1", [i1]);
    await as(org.owner, org.orgId, (tx, ctx) => changeItemPrice(tx, ctx, { itemId: i2, newPrice: 950, reason: "زيادة المورد" }));
    expect(await importAll(org, org.owner, id)).toEqual({ done: 0, refused: 2 });
    const rows = await rowsOf(org, id);
    expect(rows.map((r) => [r.state, r.decision, r.issues.at(-1)!.code])).toEqual([["conflict", null, "changed_since_review"], ["existing", null, "changed_since_review"]]);
    expect(await q(org, "SELECT sku, sale_price::int AS p FROM items ORDER BY sku")).toEqual([{ sku: "S1", p: 950 }, { sku: "W1", p: 500 }]);
    // Reviewed again (the new differences), then it applies.
    const again = await view(org, org.owner, id, "existing");
    expect(again.rows[0]!.changes.map((c) => [c.field, c.from, c.to])).toEqual([["salePrice", 950, 1000]]);
    await review(org, org.owner, id, { action: "update", rowIds: [again.rows[0]!.id] });
    expect(await importAll(org, org.owner, id)).toEqual({ done: 1, refused: 0 });
  });
});

describe("A16: a large file, and an import interrupted half-way", () => {
  it("20,000 rows are uploaded and checked in bounded time; an import stopped after a chunk resumes where it stopped, never twice", async () => {
    const org = await newOrg("ملف كبير");
    const lines = Array.from({ length: 20_000 }, (_, i) => `عميل رقم ${i},010${String(i).padStart(8, "0")}`).join("\n");
    const t0 = Date.now();
    const { id } = await upload(org, org.owner, "customers", "الاسم,الموبايل\n" + lines + "\n", { name: 0, phone: 1 });
    const counts = await check(org, org.owner, id);
    expect(counts.new).toBe(20_000);
    expect(Date.now() - t0).toBeLessThan(60_000);
    // Approve only 250, run ONE chunk (as if the request stopped), then resume.
    const some = await q<{ id: string }>(org, "SELECT id FROM import_rows WHERE batch_id = $1 ORDER BY row_no LIMIT 250", [id]);
    await review(org, org.owner, id, { action: "create", rowIds: some.map((r) => r.id) });
    const first = await as(org.owner, org.orgId, (tx, ctx) => importChunk(tx, ctx, id));
    expect(first).toEqual({ done: 100, remaining: 150, refused: 0 });
    expect(await importAll(org, org.owner, id)).toEqual({ done: 150, refused: 0 });
    expect(await q(org, "SELECT count(*)::int AS n FROM customers")).toEqual([{ n: 250 }]);
    const v = await view(org, org.owner, id, "new");
    expect(v.total).toBe(19_750);
    expect(v.rows.length).toBe(200); // the page shows a bounded slice; bulk decisions cover all
  }, 120_000);
});

describe("stock that already exists is never touched by an import (wave 1)", () => {
  it("an item with stock updated from a file keeps its stock and its cost", async () => {
    const org = await newOrg("صنف بمخزون");
    const item = await as(org.owner, org.orgId, (tx, ctx) => createItem(tx, ctx, { name: "كرسي", sku: "CH", salePrice: 10000, refCost: 6000 }));
    await as(org.owner, org.orgId, (tx, ctx) => addOpeningStock(tx, ctx, { itemId: item, qty: 5, unitCost: 6000 }));
    const before = await untouchable(org);
    const { id } = await upload(org, org.owner, "items", "الاسم,الكود,السعر,الكمية\nكرسي,CH,120,999\n", { name: 0, sku: 1, salePrice: 2 });
    await check(org, org.owner, id);
    const v = await view(org, org.owner, id, "existing");
    await review(org, org.owner, id, { action: "update", rowIds: [v.rows[0]!.id] });
    expect(await importAll(org, org.owner, id)).toEqual({ done: 1, refused: 0 });
    expect(await untouchable(org)).toEqual(before);
  });
});
