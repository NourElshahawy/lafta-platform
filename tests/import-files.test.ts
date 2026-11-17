// Phase 3 wave 1: reading an import file (A01, A02, A15, A16, A18). Pure: no database.
import { describe, expect, it } from "vitest";
import { IMPORT_LIMITS, readImportFile, readCsv, readXlsx } from "@/modules/imports/files";
import { checkMapping, nameKey, phoneKey, readRow, suggestMapping, type ItemData } from "@/modules/imports/fields";
import { csvCell } from "@/modules/imports/service";
import { xlsx, zip } from "./xlsx-fixture";

const codeOf = (f: () => unknown) => { try { f(); return "ok"; } catch (e) { return (e as { code?: string }).code ?? "error"; } };

describe("CSV", () => {
  it("A01: UTF-8 with a BOM, Arabic and English, quoted commas, quotes and line breaks, CRLF; blank lines dropped; row numbers are the file's lines", () => {
    const text = "﻿الاسم,الكود,السعر\r\n\"زيت عافية، 1 لتر\",\"0012\",\"55.50\"\r\n\r\n\"He said \"\"hi\"\"\",A-1,10\r\n\"سطرين\nفي خانة\",B,0\r\n";
    const p = readCsv(Buffer.from(text, "utf8"));
    expect(p.encoding).toBe("utf-8");
    expect(p.header).toEqual(["الاسم", "الكود", "السعر"]);
    expect(p.rows.map((r) => r.rowNo)).toEqual([2, 4, 5]);
    expect(p.rows[0]!.cells).toEqual([["s", "زيت عافية، 1 لتر"], ["s", "0012"], ["s", "55.50"]]);
    expect(p.rows[1]!.cells[0]).toEqual(["s", "He said \"hi\""]);
    expect(p.rows[2]!.cells[0]).toEqual(["s", "سطرين\nفي خانة"]);
  });

  it("a shifted row is kept whole, so it can be refused: an extra CSV field (even blank), an XLSX cell beyond the header; a line that ends with a delimiter like its header is not shifted", () => {
    const m = suggestMapping("items", ["الاسم", "الكود", "السعر"]);
    const csv = readCsv(Buffer.from("الاسم,الكود,السعر\nسكر,S1,1,250\nملح,S2,1,\nشاي,S3,5\n"));
    expect(csv.rows.map((r) => readRow("items", r.cells, m, csv.header.length).issues.map((i) => i.code))).toEqual([["extra_cells"], ["extra_cells"], []]);
    const trailing = readCsv(Buffer.from("الاسم,الكود,السعر,\nشاي,S3,5,\n"));
    expect(readRow("items", trailing.rows[0]!.cells, m, trailing.header.length).issues).toEqual([]);
    const x = readXlsx(xlsx([{ name: "s", rows: [["الاسم", "الكود", "السعر"], ["شاي", "S3", 5, null, "زيادة"], ["بن", "S4", 7, null, null]] }]));
    expect(x.rows.map((r) => readRow("items", r.cells, m, x.header.length).issues.map((i) => i.code))).toEqual([["extra_cells"], []]);
  });

  it("semicolon and tab files are read with their own delimiter", () => {
    expect(readCsv(Buffer.from("a;b\n1;2\n")).rows[0]!.cells).toEqual([["s", "1"], ["s", "2"]]);
    expect(readCsv(Buffer.from("a\tb\n1\t2\n")).delimiter).toBe("tab");
  });

  it("Windows Arabic (1256) is refused unless chosen, then read exactly; UTF-16 with a BOM is read", () => {
    const cp1256 = Buffer.from([0xc7, 0xe1, 0xc7, 0xd3, 0xe3, 0x0a, 0xe3, 0xcd, 0xe3, 0xcf, 0x0a]); // «الاسم\nمحمد\n»
    expect(codeOf(() => readCsv(cp1256))).toBe("file_encoding");
    const p = readCsv(cp1256, "windows-1256");
    expect(p.header).toEqual(["الاسم"]);
    expect(p.rows[0]!.cells[0]).toEqual(["s", "محمد"]);
    const u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("name\nأحمد\n", "utf16le")]);
    expect(readCsv(u16).rows[0]!.cells[0]).toEqual(["s", "أحمد"]);
  });

  it("A02/A15: an open quote, a binary file, an old .xls are refused with a message; a formula is only text", () => {
    expect(codeOf(() => readCsv(Buffer.from("a,b\n\"open,1\n")))).toBe("file_unreadable");
    expect(codeOf(() => readCsv(Buffer.from([0x61, 0x00, 0x62, 0x0a])))).toBe("file_unreadable");
    expect(codeOf(() => readImportFile(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])))).toBe("file_format");
    // As Excel writes it: the field is quoted because it holds a comma, inner quotes doubled.
    const p = readCsv(Buffer.from("name\n\"=HYPERLINK(\"\"http://x\"\",\"\"y\"\")\"\n"));
    expect(p.rows[0]!.cells[0]).toEqual(["s", "=HYPERLINK(\"http://x\",\"y\")"]);
  });

  it("A16: limits: rows, columns, cell length, file size", () => {
    const many = "n\n" + "x\n".repeat(IMPORT_LIMITS.rows + 1);
    expect(codeOf(() => readCsv(Buffer.from(many)))).toBe("file_too_big");
    expect(readCsv(Buffer.from("n\n" + "x\n".repeat(IMPORT_LIMITS.rows))).rows.length).toBe(IMPORT_LIMITS.rows);
    expect(codeOf(() => readCsv(Buffer.from(Array.from({ length: IMPORT_LIMITS.columns + 1 }, (_, i) => `c${i}`).join(",") + "\n1\n")))).toBe("file_too_big");
    expect(codeOf(() => readCsv(Buffer.from("n\n" + "y".repeat(IMPORT_LIMITS.cellChars + 1) + "\n")))).toBe("file_too_big");
    expect(codeOf(() => readCsv(Buffer.alloc(IMPORT_LIMITS.fileBytes + 1, 0x61)))).toBe("file_too_big");
  });

  it("20,000 rows are read in a bounded time", () => {
    const body = "name,sku,price\n" + Array.from({ length: 20_000 }, (_, i) => `صنف ${i},S${i},${i}.5`).join("\n");
    const t0 = Date.now();
    expect(readCsv(Buffer.from(body)).rows.length).toBe(20_000);
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe("XLSX", () => {
  it("A01: shared and inline strings, numbers, booleans; a formula is marked and its cached value never used; sheets by name", () => {
    const f = xlsx([
      { name: "أصناف", rows: [["الاسم", "الكود", "السعر", "حساب"], ["شاي", "0012", 15.5, { f: "1+1", v: "2" }], [{ inline: "قهوة" }, "A1", 0, true]] },
      { name: "عملاء", rows: [["الاسم"], ["أحمد"]] },
    ]);
    const p = readXlsx(f);
    expect(p.sheets).toEqual(["أصناف", "عملاء"]);
    expect(p.rows[0]!.cells).toEqual([["s", "شاي"], ["s", "0012"], ["n", "15.5"], ["f", ""]]);
    expect(p.rows[1]!.cells).toEqual([["s", "قهوة"], ["s", "A1"], ["n", "0"], ["b", "TRUE"]]);
    expect(readXlsx(f, "عملاء").rows[0]!.cells[0]).toEqual(["s", "أحمد"]);
    expect(codeOf(() => readXlsx(f, "مش موجود"))).toBe("file_sheet");
    expect(readImportFile(f).format).toBe("xlsx");
  });

  it("A15: DOCTYPE/entities, a zip bomb, a lying size, encryption, paths outside the file and garbage are refused", () => {
    const doctype = xlsx([{ name: "s", rows: [["a"]] }]);
    const evil = zip([
      { name: "xl/workbook.xml", data: `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><workbook><sheets><sheet name="s" r:id="rId1"/></sheets></workbook>` },
      { name: "xl/_rels/workbook.xml.rels", data: `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>` },
      { name: "xl/worksheets/sheet1.xml", data: "<worksheet/>" },
    ]);
    expect(codeOf(() => readXlsx(doctype))).toBe("ok");
    expect(codeOf(() => readXlsx(evil))).toBe("file_unreadable");
    const bomb = zip([{ name: "xl/workbook.xml", data: Buffer.alloc(60 * 1024 * 1024, 0x20), declaredSize: 100 }]);
    expect(bomb.length).toBeLessThan(200_000);
    expect(codeOf(() => readXlsx(bomb))).toBe("file_unreadable");
    const big = zip([{ name: "xl/workbook.xml", data: Buffer.alloc(41 * 1024 * 1024, 0x20) }]);
    expect(codeOf(() => readXlsx(big))).toBe("file_unreadable");
    const enc = zip([{ name: "xl/workbook.xml", data: "<x/>", flags: 1 }]);
    expect(codeOf(() => readXlsx(enc))).toBe("file_unreadable");
    const outside = zip([{ name: "../evil.xml", data: "<x/>" }]);
    expect(codeOf(() => readXlsx(outside))).toBe("file_unreadable");
    expect(codeOf(() => readXlsx(Buffer.from("PK\u0003\u0004 not really a zip")))).toBe("file_unreadable");
  });

  it("A15: a hyperlink or an external target in the workbook is never followed", () => {
    const f = xlsx([{ name: "s", rows: [["name"], ["x"]] }]);
    const withExternal = zip([
      { name: "xl/workbook.xml", data: `<workbook><sheets><sheet name="s" r:id="rId1"/><sheet name="ext" r:id="rId2"/></sheets></workbook>` },
      { name: "xl/_rels/workbook.xml.rels", data: `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="http://attacker.example/x.xml" TargetMode="External"/></Relationships>` },
      { name: "xl/worksheets/sheet1.xml", data: `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>name</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>x</t></is></c></row></sheetData></worksheet>` },
    ]);
    expect(readXlsx(f).rows.length).toBe(1);
    expect(readXlsx(withExternal).sheets).toEqual(["s"]);
  });
});

describe("values (A18)", () => {
  const items = (cells: (string | null)[], types?: ("s" | "n" | "f")[]) =>
    readRow("items", cells.map((v, i) => (v === null ? null : [types?.[i] ?? "s", v] as ["s" | "n" | "f", string])), suggestMapping("items", ["الاسم", "الكود", "السعر", "باركود", "وحدة الباركود", "باركود 2", "وحدة الباركود 2", "الضريبة"]));

  it("a price of 0 is 0; an empty price is «not given»; two decimals at most; no thousands separators or currency", () => {
    expect((items(["شاي", null, "0"]).data as ItemData).salePrice).toBe(0);
    expect((items(["شاي", null, null]).data as ItemData).salePrice).toBeNull();
    expect((items(["شاي", null, "١٥٠٫٥"]).data as ItemData).salePrice).toBe(15050);
    for (const bad of ["1,250", "15.555", "15 ج", "-3", "1e3"]) expect(items(["شاي", null, bad]).issues.map((i) => i.code)).toEqual(["money"]);
  });

  it("codes keep their leading zeros and exact case; a number cell, scientific notation, Arabic digits, spaces are refused, never «fixed»", () => {
    expect((items(["شاي", "0012", null, "00622"]).data as ItemData)).toMatchObject({ sku: "0012", barcodes: [{ code: "00622", unit: null }] });
    expect(items(["شاي", "622", null], ["s", "n"]).issues[0]!.code).toBe("code_as_number");
    expect(items(["شاي", null, null, "6.22E+12"]).issues[0]!.code).toBe("code_scientific");
    expect(items(["شاي", "١٢٣"]).issues[0]!.code).toBe("code_arabic_digits");
    expect(items(["شاي", "A 1"]).issues[0]!.code).toBe("code_chars");
    expect(items(["شاي", "A​1"]).issues[0]!.code).toBe("code_chars");
  });

  it("A05: an item with a piece barcode and a carton barcode keeps both, each with its own unit, and no conversion", () => {
    const d = items(["شاي", "T1", "10", "6221", "قطعة", "6222", "كرتونة"]).data as ItemData;
    expect(d.barcodes).toEqual([{ code: "6221", unit: "قطعة" }, { code: "6222", unit: "كرتونة" }]);
    expect(items(["شاي", "T1", "10", "6221", "قطعة", "6221", "كرتونة"]).issues[0]!.code).toBe("barcode_repeated_in_row");
    expect(items(["شاي", "T1", "10", null, "قطعة"]).issues[0]!.code).toBe("unit_without_barcode");
  });

  it("a formula cell is refused as a value; Excel's 0.14 for 14% is refused as ambiguous; 14 and 14% are 1400 bp", () => {
    expect(items(["شاي", null, "x"], ["s", "s", "f"]).issues[0]!.code).toBe("formula");
    expect(items(["شاي", null, null, null, null, null, null, "0.14"], ["s", "s", "s", "s", "s", "s", "s", "n"]).issues[0]!.code).toBe("percent_fraction");
    expect((items(["شاي", null, null, null, null, null, null, "14%"]).data as ItemData).taxBp).toBe(1400);
  });

  it("name keys ignore Arabic letter forms, diacritics, hidden marks and word order; phones compare by digits", () => {
    expect(nameKey("أحمد  مُحَمَّد")).toBe(nameKey("محمد احمد"));
    expect(nameKey("مكتبة النور")).toBe(nameKey("مكتبه النور‏"));
    expect(nameKey("Tea Box")).toBe(nameKey("box TEA"));
    expect(nameKey("شاي")).not.toBe(nameKey("شاى أخضر"));
    expect(phoneKey("+20 101 234 5678")).toBe(phoneKey("01012345678"));
    expect(phoneKey("٠١٠١٢٣٤٥٦٧٨")).toBe("01012345678");
  });

  it("a phone stored as a number is refused (its leading 0 may be gone); a contact name is required", () => {
    const m = suggestMapping("customers", ["الاسم", "الموبايل"]);
    expect(readRow("customers", [["s", "منى"], ["n", "1012345678"]], m).issues[0]!.code).toBe("phone_as_number");
    expect(readRow("customers", [null, ["s", "01012345678"]], m).issues[0]!.code).toBe("required");
  });

  it("mapping: a required column, a column used twice and an unknown field are named", () => {
    expect(checkMapping("items", ["a", "b"], {}).map((i) => i.code)).toEqual(["required_column"]);
    expect(checkMapping("items", ["a", "b"], { name: 0, sku: 0 }).map((i) => i.code)).toEqual(["column_twice"]);
    expect(checkMapping("items", ["a"], { name: 0, stockQty: 0 }).map((i) => i.code)).toContain("unknown_field");
  });

  it("A15: the report never hands Excel a formula", () => {
    expect(csvCell("=1+1")).toBe("\"'=1+1\"");
    expect(csvCell("+20100")).toBe("\"'+20100\"");
    expect(csvCell("@SUM(A1)")).toBe("\"'@SUM(A1)\"");
    expect(csvCell("-2")).toBe("\"'-2\"");
    expect(csvCell("\tx")).toBe("\"'\tx\"");
    expect(csvCell("عادي \"x\"")).toBe("\"عادي \"\"x\"\"\"");
  });
});
