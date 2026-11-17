// What each kind of import reads, how a cell becomes a value, and the keys used to find possible
// matches. Pure. A value is never changed to fit: what cannot be read exactly is refused with a
// message naming the column, so nothing is mutated by accident (P3 A18).
import type { Cell } from "./files";

export type ImportKind = "items" | "customers" | "suppliers";
export const IMPORT_KINDS: readonly ImportKind[] = ["items", "customers", "suppliers"];
export const KIND_AR: Record<ImportKind, string> = { items: "الأصناف", customers: "العملاء", suppliers: "الموردين" };

export interface Issue { field: string | null; code: string; ar: string }
export interface FieldDef { key: string; ar: string; required?: boolean; synonyms: string[] }

const BARCODE_SLOTS = [1, 2, 3] as const;

export const FIELDS: Record<ImportKind, FieldDef[]> = {
  items: [
    { key: "name", ar: "اسم الصنف", required: true, synonyms: ["الاسم", "اسم الصنف", "الصنف", "اسم", "البيان", "name", "item", "item name", "product", "product name", "description"] },
    { key: "sku", ar: "كود الصنف", synonyms: ["كود", "الكود", "كود الصنف", "رقم الصنف", "sku", "code", "item code", "product code"] },
    { key: "unit", ar: "وحدة الصنف", synonyms: ["الوحدة", "وحدة", "وحدة الصنف", "unit", "uom"] },
    { key: "kind", ar: "النوع (مخزون أو خدمة)", synonyms: ["النوع", "نوع الصنف", "type", "kind"] },
    { key: "salePrice", ar: "سعر البيع (جنيه)", synonyms: ["سعر البيع", "السعر", "سعر", "price", "sale price", "selling price", "unit price"] },
    { key: "taxPercent", ar: "نسبة الضريبة %", synonyms: ["الضريبة", "نسبة الضريبة", "ضريبة", "tax", "vat", "tax %", "vat %", "tax rate"] },
    { key: "refCost", ar: "سعر الشراء المرجعي (جنيه)", synonyms: ["سعر الشراء", "التكلفة", "تكلفة", "cost", "purchase price", "cost price"] },
    ...BARCODE_SLOTS.flatMap((n) => [
      { key: `barcode${n}`, ar: `باركود ${n}`, synonyms: n === 1 ? ["باركود", "الباركود", "barcode", "ean", "upc", "barcode 1", "باركود 1"] : [`باركود ${n}`, `barcode ${n}`] },
      { key: `barcodeUnit${n}`, ar: `وحدة باركود ${n}`, synonyms: n === 1 ? ["وحدة الباركود", "وحدة الباركود 1", "barcode unit", "barcode unit 1"] : [`وحدة الباركود ${n}`, `barcode unit ${n}`] },
    ]),
  ],
  customers: [
    { key: "name", ar: "اسم العميل", required: true, synonyms: ["الاسم", "اسم العميل", "العميل", "اسم", "name", "customer", "customer name", "client"] },
    { key: "phone", ar: "التليفون", synonyms: ["التليفون", "تليفون", "الموبايل", "موبايل", "رقم الموبايل", "رقم التليفون", "هاتف", "phone", "mobile", "tel", "telephone"] },
    { key: "email", ar: "الإيميل", synonyms: ["الإيميل", "الايميل", "ايميل", "إيميل", "البريد", "البريد الإلكتروني", "email", "e-mail", "mail"] },
  ],
  suppliers: [
    { key: "name", ar: "اسم المورد", required: true, synonyms: ["الاسم", "اسم المورد", "المورد", "اسم", "name", "supplier", "supplier name", "vendor"] },
    { key: "phone", ar: "التليفون", synonyms: ["التليفون", "تليفون", "الموبايل", "موبايل", "هاتف", "phone", "mobile", "tel"] },
    { key: "taxId", ar: "الرقم الضريبي", synonyms: ["الرقم الضريبي", "رقم ضريبي", "رقم التسجيل الضريبي", "tax id", "tax number", "vat number", "tin"] },
  ],
};

/** Columns that carry stock, balances or debts: wave 1 never reads them (P3-DATA-IMPORT-002). */
const WAVE2_HEADER = /(كمي|رصيد|مخزون|الموجود|مديوني|دين|ديون|افتتاح|مستحق|qty|quantity|stock|on ?hand|balance|debt|opening|owed|due)/i;
export const wave2Columns = (header: string[]) => header.filter((h) => WAVE2_HEADER.test(h));

// ---------------------------------------------------------------- normalisation (matching only)

const HIDDEN = /[­؜​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
const HAS_HIDDEN = /[­؜​-‏‪-‮⁠-⁤⁦-⁩﻿]/;

/** Arabic/Persian digits to Latin; nothing else changes. */
export const latinDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/**
 * The key two names are compared by, for SUGGESTING a possible match only (never an identity):
 * case, Arabic letter forms (أ إ آ ٱ ا / ى ي / ة ه / ؤ و / ئ ي), diacritics, tatweel, hidden marks,
 * digit scripts and punctuation are ignored; the words are sorted.
 */
export function nameKey(s: string): string {
  const t = latinDigits(s.normalize("NFKC")).replace(HIDDEN, "").toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return t.split(" ").filter(Boolean).sort().join(" ");
}

/** A phone's digits for comparison: Egyptian +20 / 0020 written as the local 0 form. */
export function phoneKey(s: string): string {
  let d = latinDigits(s).replace(/\D/g, "");
  if (d.startsWith("0020")) d = "0" + d.slice(4);
  else if (d.startsWith("20") && d.length === 12) d = "0" + d.slice(2);
  return d;
}

// ---------------------------------------------------------------- reading cells

export interface Read<T> { value: T | null; issue?: Issue }
const issue = (field: string, code: string, ar: string): Issue => ({ field, code, ar });

function textOf(c: Cell, field: string, label: string): Read<string> {
  if (!c) return { value: null };
  if (c[0] === "f") return { value: null, issue: issue(field, "formula", `«${label}» فيها معادلة. انسخ القيم واعمل «لصق قيم فقط» (Paste Values) قبل الرفع.`) };
  if (c[0] === "e") return { value: null, issue: issue(field, "excel_error", `«${label}» فيها خطأ من Excel (${c[1]}).`) };
  const v = c[1].trim();
  return { value: v === "" ? null : v };
}

const CONTROL = /[\u0000-\u001f\u007f]/;

function plainText(c: Cell, field: string, label: string, max: number): Read<string> {
  const r = textOf(c, field, label);
  if (r.issue || r.value === null) return r;
  if (CONTROL.test(r.value)) return { value: null, issue: issue(field, "control_char", `«${label}» فيها سطر جديد أو رمز تحكم. خليها في سطر واحد.`) };
  if (r.value.length > max) return { value: null, issue: issue(field, "too_long", `«${label}» أطول من ${max} حرف.`) };
  return { value: r.value.normalize("NFC") };
}

const CODE_CHARS = /^[0-9A-Za-z][0-9A-Za-z._\-]*$/;

/** A SKU or a barcode: exactly as written, from a text cell, Latin letters and digits only. */
function code(c: Cell, field: string, label: string, max: number): Read<string> {
  const r = textOf(c, field, label);
  if (r.issue || r.value === null) return r;
  if (c![0] === "n" || c![0] === "b") {
    return { value: null, issue: issue(field, "code_as_number", `«${label}» متسجّلة في Excel كرقم، فممكن تكون الأصفار اللي على الشمال اتشالت. خلّي العمود «نص» (Text) واكتب الكود تاني، أو ارفع الملف كـCSV.`) };
  }
  const v = r.value;
  if (/^\d+(\.\d+)?e[+-]?\d+$/i.test(v)) return { value: null, issue: issue(field, "code_scientific", `«${label}» مكتوبة بالصيغة العلمية (${v}) يعني Excel غيّرها. خلّي العمود «نص» واكتب الكود كامل.`) };
  if (/[٠-٩۰-۹]/.test(v)) return { value: null, issue: issue(field, "code_arabic_digits", `«${label}» فيها أرقام عربية. اكتب الكود بالأرقام اللاتينية (0-9) زي ما هو على المنتج.`) };
  if (v.length > max) return { value: null, issue: issue(field, "code_too_long", `«${label}» أطول من ${max} حرف.`) };
  if (!CODE_CHARS.test(v)) return { value: null, issue: issue(field, "code_chars", `«${label}» فيها مسافة أو رمز مش مسموح. المسموح: حروف لاتينية وأرقام و - _ .`) };
  return { value: v };
}

/** Pounds to piasters, at most two decimals; an empty cell is "not given", never 0. */
function money(c: Cell, field: string, label: string): Read<number> {
  const r = textOf(c, field, label);
  if (r.issue || r.value === null) return { value: null, issue: r.issue };
  if (c![0] === "b") return { value: null, issue: issue(field, "money", `«${label}» لازم تكون مبلغ.`) };
  const raw = latinDigits(r.value).replace(/٫/g, ".");
  if (c![0] === "n") {
    const n = Number(raw);
    const p = Math.round(n * 100);
    if (!Number.isFinite(n) || n < 0 || Math.abs(n * 100 - p) > 1e-6 || p > 100_000_000_000) return { value: null, issue: issue(field, "money", `«${label}» لازم تكون مبلغ موجب بقرشين بالكتير (مثال 150.25).`) };
    return { value: p };
  }
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(raw);
  if (!m) return { value: null, issue: issue(field, "money", `«${label}» لازم تكون مبلغ بالأرقام من غير فواصل ولا عملة، وبقرشين بالكتير (مثال 1250 أو 150.25).`) };
  return { value: Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) };
}

/** A percentage written as a percentage (14 or 14%); Excel's 0.14 is refused as ambiguous. */
function percent(c: Cell, field: string, label: string): Read<number> {
  const r = textOf(c, field, label);
  if (r.issue || r.value === null) return { value: null, issue: r.issue };
  const raw = latinDigits(r.value).replace(/٫/g, ".").replace(/\s*[%٪]$/, "");
  const n = c![0] === "n" ? Number(raw) : (/^\d{1,3}(\.\d{1,2})?$/.test(raw) ? Number(raw) : NaN);
  if (c![0] === "n" && n > 0 && n < 1) return { value: null, issue: issue(field, "percent_fraction", `«${label}» مكتوبة ككسر (${r.value}). اكتب النسبة رقم: 14 يعني 14٪.`) };
  if (!Number.isFinite(n) || n < 0 || n > 100 || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return { value: null, issue: issue(field, "percent", `«${label}» لازم تكون نسبة من 0 لـ100 (مثال 14).`) };
  return { value: Math.round(n * 100) };
}

function kindOf(c: Cell, field: string, label: string): Read<"stock" | "service"> {
  const r = plainText(c, field, label, 30);
  if (r.issue || r.value === null) return { value: null, issue: r.issue };
  const k = nameKey(r.value);
  if (["مخزون", "صنف", "منتج", "بضاعه", "stock", "product", "goods", "item"].includes(k)) return { value: "stock" };
  if (["خدمه", "service"].includes(k)) return { value: "service" };
  return { value: null, issue: issue(field, "kind", `«${label}» لازم تكون «مخزون» أو «خدمة».`) };
}

function phone(c: Cell, field: string, label: string): Read<string> {
  const r = textOf(c, field, label);
  if (r.issue || r.value === null) return r;
  if (c![0] !== "s") return { value: null, issue: issue(field, "phone_as_number", `«${label}» متسجّل في Excel كرقم، فالصفر اللي على الشمال ممكن يكون اتشال. خلّي العمود «نص» واكتب الرقم تاني.`) };
  const v = r.value;
  if (v.length > 30 || !/^[+]?[0-9٠-٩۰-۹ ()\-]+$/.test(v) || phoneKey(v).length < 6) return { value: null, issue: issue(field, "phone", `«${label}» مش رقم تليفون مفهوم (المسموح أرقام ومسافات و + - ( )).`) };
  return { value: v };
}

function email(c: Cell, field: string, label: string): Read<string> {
  const r = plainText(c, field, label, 254);
  if (r.issue || r.value === null) return r;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.value) || HAS_HIDDEN.test(r.value)) return { value: null, issue: issue(field, "email", `«${label}» مش إيميل صحيح.`) };
  return { value: r.value };
}

// ---------------------------------------------------------------- one row

export interface ItemData { name: string; sku: string | null; unit: string | null; kind: "stock" | "service" | null; salePrice: number | null; taxBp: number | null; refCost: number | null; barcodes: { code: string; unit: string | null }[] }
export interface CustomerData { name: string; phone: string | null; email: string | null }
export interface SupplierData { name: string; phone: string | null; taxId: string | null }
export type RowData = ItemData | CustomerData | SupplierData;

export type Mapping = Record<string, number>; // field key -> column index

export function readRow(kind: ImportKind, cells: Cell[], mapping: Mapping, columns = Infinity): { data: RowData | null; issues: Issue[] } {
  const issues: Issue[] = [];
  const extra = Math.max(0, cells.length - columns); // CSV: any field beyond the header; XLSX: trailing blanks were dropped
  if (extra) issues.push({ field: null, code: "extra_cells", ar: `السطر فيه ${extra} خانة زيادة عن أسماء الأعمدة، يعني الأعمدة اتزحزحت. غالبًا فيه فاصلة (,) جوه رقم أو نص من غير علامات تنصيص، زي 1,250. صلّحها في الملف.` });
  const at = (k: string): Cell => (mapping[k] === undefined ? null : cells[mapping[k]!] ?? null);
  const label = (k: string) => FIELDS[kind].find((f) => f.key === k)!.ar;
  const take = <T,>(r: Read<T>): T | null => { if (r.issue) issues.push(r.issue); return r.value; };
  const nameMax = kind === "customers" ? 120 : 200;
  const name = take(plainText(at("name"), "name", label("name"), nameMax));
  if (name === null && !issues.some((i) => i.field === "name")) issues.push(issue("name", "required", `«${label("name")}» فاضية، وهي مطلوبة.`));
  let data: RowData | null = null;
  if (kind === "items") {
    const barcodes: ItemData["barcodes"] = [];
    for (const n of BARCODE_SLOTS) {
      const b = take(code(at(`barcode${n}`), `barcode${n}`, label(`barcode${n}`), 64));
      const u = take(plainText(at(`barcodeUnit${n}`), `barcodeUnit${n}`, label(`barcodeUnit${n}`), 30));
      if (b) barcodes.push({ code: b, unit: u });
      else if (u && !issues.some((i) => i.field === `barcode${n}`)) issues.push(issue(`barcodeUnit${n}`, "unit_without_barcode", `«${label(`barcodeUnit${n}`)}» مكتوبة من غير باركود.`));
    }
    const seen = new Set<string>();
    for (const b of barcodes) {
      if (seen.has(b.code)) issues.push(issue("barcode1", "barcode_repeated_in_row", `الباركود ${b.code} مكرر في نفس السطر.`));
      seen.add(b.code);
    }
    data = {
      name: name ?? "", sku: take(code(at("sku"), "sku", label("sku"), 60)), unit: take(plainText(at("unit"), "unit", label("unit"), 30)),
      kind: take(kindOf(at("kind"), "kind", label("kind"))), salePrice: take(money(at("salePrice"), "salePrice", label("salePrice"))),
      taxBp: take(percent(at("taxPercent"), "taxPercent", label("taxPercent"))), refCost: take(money(at("refCost"), "refCost", label("refCost"))), barcodes,
    };
  } else if (kind === "customers") {
    data = { name: name ?? "", phone: take(phone(at("phone"), "phone", label("phone"))), email: take(email(at("email"), "email", label("email"))) };
  } else {
    data = { name: name ?? "", phone: take(phone(at("phone"), "phone", label("phone"))), taxId: take(code(at("taxId"), "taxId", label("taxId"), 30)) };
  }
  return { data: issues.length ? null : data, issues };
}

/** The suggested column for each field, from the header names; the person confirms or changes it. */
export function suggestMapping(kind: ImportKind, header: string[]): Mapping {
  const out: Mapping = {};
  const used = new Set<number>();
  const keys = header.map((h) => nameKey(h));
  for (const f of FIELDS[kind]) {
    const want = new Set(f.synonyms.map(nameKey));
    const idx = keys.findIndex((k, i) => !used.has(i) && want.has(k));
    if (idx !== -1) { out[f.key] = idx; used.add(idx); }
  }
  return out;
}

export function checkMapping(kind: ImportKind, header: string[], mapping: Mapping): Issue[] {
  const out: Issue[] = [];
  const cols = new Map<number, string>();
  for (const [k, v] of Object.entries(mapping)) {
    const f = FIELDS[kind].find((x) => x.key === k);
    if (!f) { out.push(issue(k, "unknown_field", `خانة مش معروفة: ${k}`)); continue; }
    if (!Number.isInteger(v) || v < 0 || v >= header.length) { out.push(issue(k, "bad_column", `العمود المختار لـ«${f.ar}» مش موجود في الملف.`)); continue; }
    if (cols.has(v)) out.push(issue(k, "column_twice", `العمود «${header[v]}» مختار لـ«${cols.get(v)}» و«${f.ar}» مع بعض.`));
    cols.set(v, f.ar);
  }
  for (const f of FIELDS[kind]) if (f.required && mapping[f.key] === undefined) out.push(issue(f.key, "required_column", `لازم تختار عمود «${f.ar}».`));
  return out;
}

// ---------------------------------------------------------------- which kind of records a file holds

const KIND_WORDS: Record<ImportKind, RegExp> = {
  items: /(صنف|اصناف|منتج|بضاعه|سلعه|item|product|sku|barcode|باركود)/i,
  customers: /(عميل|عملاء|زبون|زباين|customer|client)/i,
  suppliers: /(مورد|موردين|supplier|vendor)/i,
};
const GENERIC = new Set(["الاسم", "اسم", "name", "التليفون", "تليفون", "الموبايل", "موبايل", "هاتف", "phone", "mobile", "tel"].map(nameKey));

/**
 * A SUGGESTION of what the file holds, from its column names only (PROPOSED, Q-P3-KIND-01): the
 * person confirms it or picks another before anything is checked. A name or a phone column says
 * nothing (every kind has them); a kind's own fields (a price, a barcode, an e-mail, a tax id) and
 * words like «صنف», «عميل», «مورد» do. No signal, or signals of two kinds: no suggestion.
 */
export function suggestKind(header: string[]): { kind: ImportKind | null; signals: Record<ImportKind, string[]> } {
  const signals: Record<ImportKind, string[]> = { items: [], customers: [], suppliers: [] };
  for (const h of header) {
    const k = nameKey(h);
    if (!k || GENERIC.has(k)) continue;
    for (const kind of IMPORT_KINDS) {
      const own = FIELDS[kind].some((f) => f.key !== "name" && f.key !== "phone" && f.synonyms.some((s) => nameKey(s) === k));
      if (own || KIND_WORDS[kind].test(k)) signals[kind].push(h);
    }
  }
  const strong = IMPORT_KINDS.filter((k) => signals[k].length > 0);
  return { kind: strong.length === 1 ? strong[0]! : null, signals };
}
