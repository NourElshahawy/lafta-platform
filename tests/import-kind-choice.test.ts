// Phase 3 wave 1, founder direction of 2026-11-17 (before owner acceptance):
//  - the kind (items, customers, suppliers) is SUGGESTED from the column names and confirmed by the person;
//  - a CSV whose encoding is not certain, or a workbook with several sheets holding data, waits for the
//    person's choice from each option's real first rows; values are never repaired.
import { describe, expect, it } from "vitest";
import type { User } from "@/modules/identity/service";
import { inspectCsv, inspectImportFile, inspectXlsx, readImportFile } from "@/modules/imports/files";
import { suggestKind } from "@/modules/imports/fields";
import { batchView, checkBatch, confirmFileChoice, createBatch, createPendingBatch, myBatches, pendingFile, setMapping } from "@/modules/imports/service";
import { withOrg } from "@/server/kernel/db";
import { addTeamMember, as, newOrg, type TestOrg } from "./helpers";
import { xlsx } from "./xlsx-fixture";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? "error");
const codeOf = (f: () => unknown) => { try { f(); return "ok"; } catch (e) { return (e as { code?: string }).code ?? "error"; } };
const q = <T extends Record<string, unknown>>(org: TestOrg, sql: string, params: unknown[] = []) => withOrg(org.owner.id, org.orgId, async (tx) => (await tx.query<T>(sql, params)).rows);
const upload = (org: TestOrg, u: User, text: string) =>
  as(u, org.orgId, (tx, ctx) => createBatch(tx, ctx, { fileName: "f.csv", content: Buffer.from(text, "utf8"), parsed: readImportFile(Buffer.from(text, "utf8")) }));
const cp1256 = (...parts: (number[] | string)[]) => Buffer.concat(parts.map((p) => (typeof p === "string" ? Buffer.from(p) : Buffer.from(p))));

describe("the kind a file holds", () => {
  it("is suggested only when one kind is clear; a name or a phone says nothing; two kinds is no suggestion", () => {
    expect(suggestKind(["اسم الصنف", "سعر البيع", "باركود"]).kind).toBe("items");
    expect(suggestKind(["الاسم", "الكود", "السعر"]).kind).toBe("items");
    expect(suggestKind(["اسم العميل", "الموبايل", "الإيميل"]).kind).toBe("customers");
    expect(suggestKind(["اسم المورد", "التليفون", "الرقم الضريبي"]).kind).toBe("suppliers");
    expect(suggestKind(["name", "email"]).kind).toBe("customers");
    expect(suggestKind(["الاسم", "التليفون"]).kind).toBeNull();
    expect(suggestKind(["اسم الصنف", "اسم العميل"]).kind).toBeNull();
  });

  it("is not confirmed by the suggestion: nothing is checked until the mapping step confirms it; an unclear file has no kind until chosen", async () => {
    const org = await newOrg("تأكيد النوع");
    const a = await upload(org, org.owner, "اسم الصنف,سعر البيع\nشاي,10\n");
    expect([a.kind, a.suggested]).toEqual(["items", "items"]);
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => checkBatch(tx, ctx, a.id)))).toBe("import_kind");
    expect(await as(org.owner, org.orgId, (tx, ctx) => setMapping(tx, ctx, a.id, { name: 0, salePrice: 1 }, "items"))).toEqual({ kindChanged: false });
    expect(await as(org.owner, org.orgId, (tx, ctx) => checkBatch(tx, ctx, a.id))).toMatchObject({ new: 1 });

    const b = await upload(org, org.owner, "الاسم,التليفون\nمنى,01011111111\n");
    expect(b.kind).toBeNull();
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => setMapping(tx, ctx, b.id, { name: 0 })))).toBe("import_kind");
    // Choosing a kind shows its own fields first: nothing is checked in that step.
    expect(await as(org.owner, org.orgId, (tx, ctx) => setMapping(tx, ctx, b.id, {}, "customers"))).toEqual({ kindChanged: true });
    expect((await as(org.owner, org.orgId, (tx, ctx) => batchView(tx, ctx, b.id, null))).mapping).toEqual({ name: 0, phone: 1 });
    expect(await as(org.owner, org.orgId, (tx, ctx) => setMapping(tx, ctx, b.id, { name: 0, phone: 1 }, "customers"))).toEqual({ kindChanged: false });
    expect(await as(org.owner, org.orgId, (tx, ctx) => checkBatch(tx, ctx, b.id))).toMatchObject({ new: 1 });
    // Another kind afterwards resets the rows and the mapping.
    expect(await as(org.owner, org.orgId, (tx, ctx) => setMapping(tx, ctx, b.id, {}, "suppliers"))).toEqual({ kindChanged: true });
    expect(await q(org, "SELECT state FROM import_rows WHERE batch_id = $1", [b.id])).toEqual([{ state: "pending" }]);
    // The database refuses a checked batch without a confirmed kind, whoever writes.
    await as(org.owner, org.orgId, (tx, ctx) => setMapping(tx, ctx, b.id, { name: 0, phone: 1 }, "suppliers"));
    await as(org.owner, org.orgId, (tx, ctx) => checkBatch(tx, ctx, b.id));
    expect(await code(q(org, "UPDATE import_batches SET kind_confirmed = false WHERE id = $1", [b.id]))).toBe("rejected");
    // The list of one's files says the same: the kind, what was suggested, and whether it is confirmed.
    const list = await as(org.owner, org.orgId, (tx, ctx) => myBatches(tx, ctx));
    expect(list.map((x) => [x.id, x.kind, x.suggestedKind, x.kindConfirmed])).toEqual([[b.id, "suppliers", null, true], [a.id, "items", "items", true]]);
  });

  it("a suggestion the person may not import is not given as the kind, and cannot be confirmed by them", async () => {
    const org = await newOrg("نوع مش من صلاحياتي");
    const accountant = await addTeamMember(org, "accountant"); // purchase.manage only
    const r = await upload(org, accountant, "اسم الصنف,سعر البيع\nشاي,10\n");
    expect([r.kind, r.suggested]).toEqual([null, "items"]);
    expect(await code(as(accountant, org.orgId, (tx, ctx) => setMapping(tx, ctx, r.id, {}, "items")))).toBe("forbidden");
    expect(await as(accountant, org.orgId, (tx, ctx) => setMapping(tx, ctx, r.id, {}, "suppliers"))).toEqual({ kindChanged: true });
  });
});

describe("how a file is read", () => {
  it("CSV: UTF-8 and plain ASCII are certain; Windows Arabic is offered with real previews; a double-encoded file is flagged, never repaired", () => {
    expect(inspectCsv(Buffer.from("الاسم\nمحمد\n", "utf8"))).toMatchObject({ needsChoice: false, encoding: { certain: true, chosen: "utf-8" } });
    expect(inspectCsv(Buffer.from("name\nx\n"))).toMatchObject({ needsChoice: false });
    const arabic = cp1256([0xc7, 0xe1, 0xc7, 0xd3, 0xe3, 0x0a, 0xe3, 0xcd, 0xe3, 0xcf, 0x0a]); // «الاسم\nمحمد\n» in Windows-1256
    const i = inspectCsv(arabic);
    expect(i.needsChoice).toBe(true);
    const [u, w] = i.encoding!.options;
    expect([u!.encoding, u!.broken]).toEqual(["utf-8", true]);
    expect([w!.encoding, w!.broken, w!.preview]).toEqual(["windows-1256", false, [["الاسم"], ["محمد"]]]);
    expect(inspectCsv(arabic, "windows-1256")).toMatchObject({ needsChoice: false, encoding: { chosen: "windows-1256" } });
    // Arabic UTF-8 read as Latin-1 and saved again as UTF-8: valid UTF-8, but not Arabic.
    const mojibake = Buffer.from(Buffer.from("الاسم\nمحمد\n", "utf8").toString("latin1"), "utf8");
    const m = inspectCsv(mojibake);
    expect(m.needsChoice).toBe(true);
    expect(m.encoding!.options[0]!.broken).toBe(true);
  });

  it("XLSX: two sheets with data are listed by their real names and none is assumed; one sheet with data among empty ones is read", () => {
    const two = inspectXlsx(xlsx([{ name: "أصناف", rows: [["الاسم"], ["شاي"]] }, { name: "عملاء", rows: [["الاسم"], ["منى"], ["سارة"]] }]));
    expect([two.needsChoice, two.sheets!.chosen]).toEqual([true, null]);
    expect(two.sheets!.options.map((o) => [o.name, o.rows])).toEqual([["أصناف", 1], ["عملاء", 2]]);
    const one = inspectXlsx(xlsx([{ name: "ملاحظات", rows: [] }, { name: "الأصناف", rows: [["الاسم"], ["شاي"]] }]));
    expect([one.needsChoice, one.sheets!.chosen]).toEqual([false, "الأصناف"]);
    expect(one.sheets!.options[0]).toMatchObject({ name: "ملاحظات", rows: 0, error: null }); // empty, not «unreadable»
    expect(codeOf(() => inspectXlsx(xlsx([{ name: "فاضي", rows: [] }])))).toBe("file_empty");
  });

  it("a file that needs a choice is kept until the person chooses; then read with that choice and dropped", async () => {
    const org = await newOrg("اختيار الترميز والشيت");
    // «اسم العميل,phone\nمحمد,01011111111\n» in Windows-1256
    const file = cp1256([0xc7, 0xd3, 0xe3, 0x20, 0xc7, 0xe1, 0xda, 0xe3, 0xed, 0xe1, 0x2c], "phone\n", [0xe3, 0xcd, 0xe3, 0xcf, 0x2c], "01011111111\n");
    const ins = inspectImportFile(file);
    expect(ins.needsChoice).toBe(true);
    const { id } = await as(org.owner, org.orgId, (tx, ctx) => createPendingBatch(tx, ctx, { fileName: "عملاء.csv", content: file, inspection: ins }));
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => setMapping(tx, ctx, id, { name: 0 }, "customers")))).toBe("import_choosing");
    expect(await code(q(org, "UPDATE import_batches SET raw = NULL WHERE id = $1", [id]))).toBe("rejected"); // kept while choosing
    const kept = await as(org.owner, org.orgId, (tx, ctx) => pendingFile(tx, ctx, id));
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => confirmFileChoice(tx, ctx, id, { content: Buffer.from("another file"), parsed: readImportFile(file, { encoding: "windows-1256" }) })))).toBe("import_file_changed");
    const r = await as(org.owner, org.orgId, (tx, ctx) => confirmFileChoice(tx, ctx, id, { content: kept.content, parsed: readImportFile(kept.content, { encoding: "windows-1256" }) }));
    expect([r.kind, r.suggested]).toEqual(["customers", "customers"]);
    expect(await q(org, "SELECT status, raw IS NULL AS dropped, encoding, header FROM import_batches WHERE id = $1", [id])).toEqual([{ status: "uploaded", dropped: true, encoding: "windows-1256", header: ["اسم العميل", "phone"] }]);
    expect(await q(org, "SELECT cells FROM import_rows WHERE batch_id = $1", [id])).toEqual([{ cells: [["s", "محمد"], ["s", "01011111111"]] }]);
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => pendingFile(tx, ctx, id)))).toBe("import_chosen");

    const book = xlsx([{ name: "أصناف", rows: [["اسم الصنف", "السعر"], ["شاي", 10]] }, { name: "موردين", rows: [["اسم المورد"], ["النور"]] }, { name: "فاضي", rows: [] }]);
    const p = await as(org.owner, org.orgId, (tx, ctx) => createPendingBatch(tx, ctx, { fileName: "كتاب.xlsx", content: book, inspection: inspectImportFile(book) }));
    expect(await code(as(org.owner, org.orgId, (tx, ctx) => confirmFileChoice(tx, ctx, p.id, { content: book, parsed: readImportFile(book, { sheet: "فاضي" }) })))).not.toBe("ok");
    const s = await as(org.owner, org.orgId, (tx, ctx) => confirmFileChoice(tx, ctx, p.id, { content: book, parsed: readImportFile(book, { sheet: "موردين" }) }));
    expect(s.kind).toBe("suppliers");
  });
});
