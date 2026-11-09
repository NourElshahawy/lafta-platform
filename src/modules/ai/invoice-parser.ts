// Turns the plain text of an invoice or receipt into fields for a person to
// check. No model and no network: fixed rules that look for the usual Arabic
// and English labels on Egyptian invoices. When a rule is not sure, the field
// stays empty and a warning tells the person what to check.
import type { DocumentReading, ExpenseKind } from "./claude";

export const PARSER_VERSION = "parser-v1";

const DIGITS: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
};

/** Western digits, Arabic separators turned into plain ones, and no invisible direction marks. */
export function normalizeText(s: string): string {
  return s
    .replace(/[٠-٩۰-۹]/g, (d) => DIGITS[d]!)
    .replace(/٫/g, ".")
    // OCR reads the Arabic decimal mark as "ر", and photos add stray dots or colons around numbers.
    .replace(/(\d)ر(\d)/g, "$1.$2")
    .replace(/(^|[\s:])[.:]+(?=\d)/gm, "$1")
    .replace(/(\d)[:,](\d{2})(?!\d)/g, "$1.$2")
    .replace(/(\d)\.{2,}(?=\s|$)/gm, "$1")
    .replace(/[٬،](?=\d{3}\b)/g, ",")
    .replace(/[‎‏‪-‮⁦-⁩]/g, "")
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ");
}

// A money amount: 1,250.50 or 1250.5 or 1250
const AMOUNT = /(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?![\d,]|\.\d)/g;

function amounts(line: string): number[] {
  // A percentage such as "14%" or "% 14" is a rate, not an amount.
  const clean = line.replace(/\d+(?:\.\d+)?\s*%|%\s*\d+(?:\.\d+)?/g, " ");
  const out: number[] = [];
  for (const m of clean.matchAll(AMOUNT)) {
    const v = Number(m[1]!.replace(/,/g, "") + (m[2] ? `.${m[2]}` : ""));
    if (Number.isFinite(v)) out.push(v);
  }
  return out;
}

const toPiasters = (v: number) => Math.round(v * 100);

const TOTAL = /(الإجمالي|الاجمالي|اجمالي|إجمالي|الصافي|صافي|المطلوب|المستحق|الإجمالى|الاجمالى|grand\s*total|total\s*due|amount\s*due|net\s*total|\btotal\b)/i;
const BEFORE_TAX = /(قبل\s*الضريبة|قبل\s*الضريبه|المجموع\s*الفرعي|sub\s*-?\s*total|before\s*(vat|tax))/i;
const VAT = /(ضريبة\s*القيمة\s*المضافة|ضريبه\s*القيمه\s*المضافه|القيمة\s*المضافة|ضريبة|ضريبه|\bvat\b|\btax\b)/i;
const NOT_AN_AMOUNT = /(رقم|تسجيل|بطاقة|tax\s*id|registration|reg\.?\s*no|\btrn\b|tel|phone|تليفون|موبايل|هاتف)/i;

const DATE_ISO = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/;
const DATE_DMY = /\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/;

function parseDate(text: string): string | null {
  const ok = (y: number, m: number, d: number) => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const t = new Date(`${iso}T00:00:00Z`);
    return t.getUTCMonth() + 1 === m && t.getUTCDate() === d ? iso : null;
  };
  const a = DATE_ISO.exec(text);
  if (a) return ok(Number(a[1]), Number(a[2]), Number(a[3]));
  const b = DATE_DMY.exec(text);
  // Egyptian invoices write day first.
  if (b) return ok(Number(b[3]), Number(b[2]), Number(b[1]));
  return null;
}

const INVOICE_NO = /(?:رقم\s*الفاتورة|رقم\s*الفاتوره|فاتورة\s*رقم|فاتوره\s*رقم|رقم\s*الإيصال|رقم\s*الايصال|إيصال\s*رقم|ايصال\s*رقم|invoice\s*(?:no|number|#)|receipt\s*(?:no|number|#)|inv\s*#)[\s.:#\-]*([A-Za-z0-9][A-Za-z0-9\-/]{0,39})/i;
const TAX_ID = /(?:رقم\s*التسجيل\s*الضريبي|التسجيل\s*الضريبي|الرقم\s*الضريبي|رقم\s*ضريبي|ب\s*\.?\s*ض|tax\s*(?:id|reg(?:istration)?\s*(?:no|number)?)|\btrn\b)\s*[.:#\-]?\s*(\d[\d\- ]{7,18}\d)/i;
const INVOICE_WORDS = /(فاتورة|فاتوره|إيصال|ايصال|invoice|receipt|ضريبة|ضريبه|الإجمالي|الاجمالي|اجمالي|total)/i;

const KIND_WORDS: [ExpenseKind, RegExp][] = [
  ["rent", /(إيجار|ايجار|rent)/i],
  ["utilities", /(كهرباء|كهربا|مياه|مياة|غاز|انترنت|إنترنت|تليفون|اتصالات|فودافون|اورنج|أورنج|electricity|water|internet|telecom)/i],
  ["maintenance", /(صيانة|صيانه|تصليح|إصلاح|اصلاح|repair|maintenance)/i],
];

/** Item rows: a description followed by quantity, unit price and line total that multiply out. */
function itemLines(lines: string[]): DocumentReading["lines"] {
  const out: DocumentReading["lines"] = [];
  for (const line of lines) {
    if (TOTAL.test(line) || VAT.test(line) || BEFORE_TAX.test(line)) continue;
    const nums = amounts(line);
    if (nums.length < 3) continue;
    const [q, p, t] = nums.slice(-3) as [number, number, number];
    if (q <= 0 || q > 100000 || p <= 0 || Math.abs(q * p - t) > Math.max(0.05, t * 0.01)) continue;
    const description = line.replace(/[\d.,%]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
    out.push({ description: description || "بند", qty: q, unitPrice: toPiasters(p), total: toPiasters(t) });
    if (out.length >= 50) break;
  }
  return out;
}

/** The amount on the first line that matches, taking the last number on it (labels come first in both languages). */
function amountOn(lines: string[], want: RegExp, reject?: RegExp): number | null {
  for (const line of lines) {
    if (!want.test(line) || (reject && reject.test(line)) || NOT_AN_AMOUNT.test(line)) continue;
    const nums = amounts(line);
    if (nums.length) return nums[nums.length - 1]!;
  }
  return null;
}

export type ParseWarning = "no_total" | "no_date" | "totals_mismatch" | "little_text" | "lines_mismatch";

export interface ParsedText { reading: DocumentReading; warnings: ParseWarning[] }

export function parseInvoiceText(raw: string): ParsedText {
  const text = normalizeText(raw);
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const warnings: ParseWarning[] = [];
  if (text.replace(/\s/g, "").length < 20) warnings.push("little_text");

  // The last total-like line is usually the final amount; "before tax" lines are not the total.
  const totals = lines.filter((l) => TOTAL.test(l) && !BEFORE_TAX.test(l) && !VAT.test(l) && !NOT_AN_AMOUNT.test(l));
  const totalCandidates = totals.flatMap((l) => amounts(l).slice(-1));
  const total = totalCandidates.length ? Math.max(...totalCandidates) : null;
  const before = amountOn(lines, BEFORE_TAX);
  const vat = amountOn(lines, VAT, BEFORE_TAX);

  let subtotal = before ?? (total !== null && vat !== null && vat < total ? total - vat : total);
  let vatOut = vat ?? (total !== null && before !== null && total > before ? total - before : 0);
  if (total === null) warnings.push("no_total");
  if (total !== null && subtotal !== null && Math.abs(subtotal + vatOut - total) > 0.05) {
    warnings.push("totals_mismatch");
    // Keep what is printed; the person decides.
    if (before === null) { subtotal = total; vatOut = 0; }
  }
  const date = parseDate(text);
  if (!date) warnings.push("no_date");
  const items = itemLines(lines);
  if (items.length && subtotal !== null) {
    const sum = items.reduce((a, l) => a + l.total, 0) / 100;
    if (Math.abs(sum - subtotal) > Math.max(0.05, subtotal * 0.01)) warnings.push("lines_mismatch");
  }

  const supplier = (lines.find((l) => !/\d{3,}/.test(l) && !INVOICE_WORDS.test(l) && l.replace(/[^\p{L}]/gu, "").length >= 3) ?? "")
    .replace(/[|:;.،"'`~^_=<>{}[\]]+/g, " ").replace(/\s+/g, " ").trim();
  const kind = KIND_WORDS.find(([, re]) => re.test(text))?.[0] ?? (items.length ? "supplies" : "general");
  const currency = /(\$|usd|دولار)/i.test(text) && !/(جنيه|ج\.م|egp|le\b)/i.test(text) ? "USD" : "EGP";

  return {
    reading: {
      isInvoice: INVOICE_WORDS.test(text) || total !== null,
      supplierName: supplier.slice(0, 120),
      supplierTaxId: (TAX_ID.exec(text)?.[1] ?? "").replace(/\s/g, "").slice(0, 40),
      invoiceNumber: (INVOICE_NO.exec(text)?.[1] ?? "").slice(0, 60),
      date,
      currency,
      lines: items,
      subtotal: subtotal !== null && subtotal > 0 ? toPiasters(subtotal) : 0,
      vat: vatOut > 0 ? toPiasters(vatOut) : 0,
      total: total !== null && total > 0 ? toPiasters(total) : 0,
      kind,
      notes: "",
      warnings,
    },
    warnings,
  };
}
