// Reading an uploaded import file (CSV or XLSX) into rows of cells. Pure: no database. No library
// (D-COST-001). Every limit below is a PROPOSED safe default (Q-P3-LIMITS-01), not a founder decision.
//
// A cell is [type, value]: "s" text, "n" a number as Excel stored it, "b" a boolean, "f" a formula
// (never evaluated; its cached result is NOT used), "e" an Excel error. A code column (SKU, barcode)
// accepts only text cells: a number cell may already have lost its leading zeros or digits.
import { AppError } from "@/server/kernel/errors";
import { ZipReader } from "./zip";
import { xmlEvents } from "./xml";

export const IMPORT_LIMITS = { fileBytes: 5 * 1024 * 1024, rows: 20_000, columns: 60, cellChars: 1_000, sharedStrings: 400_000 } as const;
export type CellType = "s" | "n" | "b" | "f" | "e";
export type Cell = [CellType, string] | null;

export interface ParsedFile {
  format: "csv" | "xlsx";
  /** XLSX: every sheet's name and the one read. CSV: the encoding and the delimiter used. */
  sheets: string[]; sheet: string | null; encoding: string | null; delimiter: string | null;
  header: string[];
  /** Data rows (blank rows dropped), each with its row number in the file (1 = first line). */
  rows: { rowNo: number; cells: Cell[] }[];
}

const tooBig = (what: string) => new AppError(400, "file_too_big", what);
const limitRows = () => tooBig(`الملف فيه أكتر من ${IMPORT_LIMITS.rows.toLocaleString("ar-EG")} سطر. قسّمه لأكتر من ملف.`);
const limitCols = () => tooBig(`الملف فيه أكتر من ${IMPORT_LIMITS.columns} عمود. احذف الأعمدة اللي مش محتاجها.`);
const limitCell = (rowNo: number) => tooBig(`في السطر ${rowNo} خانة أطول من ${IMPORT_LIMITS.cellChars} حرف.`);

const blank = (c: Cell) => c === null || c[1].trim() === "";

/** First non-blank row is the header; later blank rows are dropped. Enforces the limits. */
function shape(raw: { rowNo: number; cells: Cell[] }[], fieldsCount: boolean): { header: string[]; rows: ParsedFile["rows"] } {
  const nonBlank = raw.filter((r) => r.cells.some((c) => !blank(c)));
  if (nonBlank.length === 0) throw new AppError(400, "file_empty", "الملف فاضي: مفيش ولا سطر فيه بيانات.");
  const [head, ...rest] = nonBlank;
  if (rest.length > IMPORT_LIMITS.rows) throw limitRows();
  const header = head!.cells.map((c) => (c ? c[1].trim() : ""));
  // CSV: the header keeps every field it has, even unnamed ones at the end (some programs end each line
  // with a delimiter), so its width is the number of fields a row may have. XLSX has no delimiters.
  if (!fieldsCount) while (header.length && header[header.length - 1] === "") header.pop();
  if (!header.some((h) => h !== "")) throw new AppError(400, "file_no_header", "أول سطر في الملف لازم يكون أسماء الأعمدة.");
  if (header.length > IMPORT_LIMITS.columns) throw limitCols();
  for (const r of nonBlank) {
    if (r.cells.length > IMPORT_LIMITS.columns && r.cells.slice(IMPORT_LIMITS.columns).some((c) => !blank(c))) throw limitCols();
    for (const c of r.cells) if (c && c[1].length > IMPORT_LIMITS.cellChars) throw limitCell(r.rowNo);
  }
  // Cells beyond the header are KEPT, never cut: a CSV row with more fields than the header, or an XLSX
  // row with filled cells beyond it, was shifted (an unquoted comma in «1,250» moves every later value
  // one column right, even when the extra field is blank). It is refused when checked (readRow).
  const kept = (cells: Cell[]) => {
    const c = cells.slice(0, IMPORT_LIMITS.columns + 1);
    if (!fieldsCount) while (c.length > header.length && blank(c[c.length - 1]!)) c.pop();
    return c;
  };
  return { header, rows: rest.map((r) => ({ rowNo: r.rowNo, cells: kept(r.cells) })) };
}

// ---------------------------------------------------------------- CSV

/** utf-8 (with or without a BOM) is read strictly; Windows Arabic (cp1256) only when chosen. */
export type CsvEncoding = "auto" | "utf-8" | "windows-1256";

function decode(buf: Buffer, enc: CsvEncoding): { text: string; encoding: string } {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return { text: new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(3)), encoding: "utf-8" };
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return { text: new TextDecoder("utf-16le", { fatal: true }).decode(buf.subarray(2)), encoding: "utf-16le" };
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return { text: new TextDecoder("utf-16be", { fatal: true }).decode(buf.subarray(2)), encoding: "utf-16be" };
  if (enc === "windows-1256") return { text: new TextDecoder("windows-1256").decode(buf), encoding: "windows-1256" };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(buf), encoding: "utf-8" };
  } catch {
    throw new AppError(400, "file_encoding", "الملف مش محفوظ بترميز UTF-8. لو اتعمل من Excel على ويندوز عربي، اختار «ويندوز عربي (1256)» في نوع الترميز وارفعه تاني، أو احفظه من Excel كـ«CSV UTF-8».");
  }
}

function detectDelimiter(text: string): string {
  const firstLine = text.slice(0, text.search(/\r|\n|$/));
  let best = ",", bestN = -1;
  for (const d of [",", ";", "\t"]) {
    let n = 0, q = false;
    for (const ch of firstLine) { if (ch === "\"") q = !q; else if (!q && ch === d) n++; }
    if (n > bestN) { best = d; bestN = n; }
  }
  return best;
}

export function readCsv(buf: Buffer, enc: CsvEncoding = "auto"): ParsedFile {
  if (buf.length > IMPORT_LIMITS.fileBytes) throw tooBig("الملف أكبر من 5 ميجا. قسّمه لأكتر من ملف.");
  const { text, encoding } = decode(buf, enc);
  return parseCsvText(text, encoding);
}

function parseCsvText(text: string, encoding: string): ParsedFile {
  if (text.includes("\u0000")) throw new AppError(400, "file_unreadable", "ده مش ملف نصي (CSV). ارفع ملف CSV أو Excel (.xlsx).");
  const delimiter = detectDelimiter(text);
  const raw: { rowNo: number; cells: Cell[] }[] = [];
  let row: Cell[] = [], field = "", quoted = false, inQuotes = false, line = 1, rowStart = 1, i = 0, filled = 0;
  const pushField = () => { row.push(["s", field]); field = ""; quoted = false; };
  const pushRow = () => {
    pushField();
    raw.push({ rowNo: rowStart, cells: row });
    if (row.some((c) => !blank(c)) && ++filled > IMPORT_LIMITS.rows + 1) throw limitRows();
    if (row.length > IMPORT_LIMITS.columns * 4) throw limitCols();
    row = [];
  };
  while (i < text.length) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === "\"") {
        if (text[i + 1] === "\"") { field += "\""; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      if (ch === "\n") line++;
      field += ch; i++;
      if (field.length > IMPORT_LIMITS.cellChars) throw limitCell(rowStart);
      continue;
    }
    if (ch === "\"" && field === "" && !quoted) { inQuotes = true; quoted = true; i++; continue; }
    if (ch === delimiter) { pushField(); i++; continue; }
    if (ch === "\r" || ch === "\n") {
      pushRow();
      i += ch === "\r" && text[i + 1] === "\n" ? 2 : 1;
      line++; rowStart = line;
      continue;
    }
    field += ch; i++;
    if (field.length > IMPORT_LIMITS.cellChars) throw limitCell(rowStart);
  }
  if (inQuotes) throw new AppError(400, "file_unreadable", `في علامة تنصيص (") مفتوحة ومش مقفولة من السطر ${rowStart}. صلّحها في الملف وارفعه تاني.`);
  if (field !== "" || row.length > 0) pushRow();
  const { header, rows } = shape(raw, true);
  return { format: "csv", sheets: [], sheet: null, encoding, delimiter: delimiter === "\t" ? "tab" : delimiter, header, rows };
}

// ---------------------------------------------------------------- XLSX

const colIndex = (ref: string) => {
  const m = /^([A-Z]{1,3})[0-9]+$/.exec(ref);
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]!) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

function sharedStrings(zip: ZipReader): string[] {
  const buf = zip.read("xl/sharedStrings.xml");
  if (!buf) return [];
  const out: string[] = [];
  let cur: string | null = null, inT = false, depthR = 0;
  for (const ev of xmlEvents(buf.toString("utf8"))) {
    if (ev.kind === "open") {
      if (ev.name === "si") { cur = ""; if (ev.selfClosing) { out.push(""); cur = null; } }
      else if (ev.name === "rPh") depthR++; // phonetic runs are not part of the text
      else if (ev.name === "t" && !ev.selfClosing) inT = true;
    } else if (ev.kind === "close") {
      if (ev.name === "si" && cur !== null) { out.push(cur); cur = null; if (out.length > IMPORT_LIMITS.sharedStrings) throw tooBig("الملف فيه نصوص كتير جدًا."); }
      else if (ev.name === "rPh") depthR--;
      else if (ev.name === "t") inT = false;
    } else if (inT && cur !== null && depthR === 0) {
      cur += ev.text;
    }
  }
  return out;
}

function sheetPaths(zip: ZipReader): { name: string; path: string }[] {
  const wb = zip.read("xl/workbook.xml");
  const rels = zip.read("xl/_rels/workbook.xml.rels");
  if (!wb || !rels) throw new AppError(400, "file_unreadable", "ده مش ملف Excel (.xlsx) سليم. احفظه تاني من Excel أو ارفعه كـCSV.");
  const target = new Map<string, string>();
  for (const ev of xmlEvents(rels.toString("utf8"))) {
    if (ev.kind === "open" && ev.name === "Relationship" && ev.attrs.Id && ev.attrs.Target) target.set(ev.attrs.Id, ev.attrs.Target);
  }
  const out: { name: string; path: string }[] = [];
  for (const ev of xmlEvents(wb.toString("utf8"))) {
    if (ev.kind === "open" && ev.name === "sheet") {
      const t = target.get(ev.attrs["r:id"] ?? "");
      if (!t || t.includes("..") || /^[a-z]+:/i.test(t)) continue; // only parts inside the file
      out.push({ name: ev.attrs.name ?? "", path: t.startsWith("/") ? t.slice(1) : `xl/${t}` });
    }
  }
  if (!out.length) throw new AppError(400, "file_empty", "ملف Excel ده مافيهوش أي شيت.");
  return out;
}

export function readXlsx(buf: Buffer, sheetName?: string | null): ParsedFile {
  if (buf.length > IMPORT_LIMITS.fileBytes) throw tooBig("الملف أكبر من 5 ميجا. قسّمه لأكتر من ملف.");
  const zip = new ZipReader(buf);
  const sheets = sheetPaths(zip);
  const chosen = sheetName ? sheets.find((s) => s.name === sheetName) : sheets[0];
  if (!chosen) throw new AppError(400, "file_sheet", `مفيش شيت اسمه «${sheetName}» في الملف. الشيتات: ${sheets.map((s) => s.name).join("، ")}.`);
  const shared = sharedStrings(zip);
  const xml = zip.read(chosen.path);
  if (!xml) throw new AppError(400, "file_unreadable", "الشيت المطلوب مش موجود جوه الملف.");
  const raw: { rowNo: number; cells: Cell[] }[] = [];
  let row: { rowNo: number; cells: Cell[] } | null = null;
  let cell: { col: number; t: string; v: string | null; formula: boolean; inline: string | null } | null = null;
  let inV = false, inIsT = false, nextRow = 1, filled = 0;
  const closeRow = (r: { rowNo: number; cells: Cell[] }) => {
    if (r.cells.some((c) => !blank(c))) { raw.push(r); if (++filled > IMPORT_LIMITS.rows + 1) throw limitRows(); }
  };
  for (const ev of xmlEvents(xml.toString("utf8"))) {
    if (ev.kind === "open") {
      if (ev.name === "row") {
        const r = Number(ev.attrs.r ?? nextRow);
        if (!Number.isInteger(r) || r < 1 || r > 1_048_576) throw new AppError(400, "file_unreadable", "رقم سطر غلط جوه ملف Excel.");
        row = { rowNo: r, cells: [] }; nextRow = r + 1;
        if (ev.selfClosing) { closeRow(row); row = null; }
      } else if (ev.name === "c" && row) {
        const col = ev.attrs.r ? colIndex(ev.attrs.r) : row.cells.length;
        if (col < 0) throw new AppError(400, "file_unreadable", "عنوان خانة غلط جوه ملف Excel.");
        if (col >= IMPORT_LIMITS.columns * 4) throw limitCols();
        cell = { col, t: ev.attrs.t ?? "n", v: null, formula: false, inline: null };
        if (ev.selfClosing) { cell = null; }
      } else if (ev.name === "f" && cell) { cell.formula = true; }
      else if (ev.name === "v" && cell && !ev.selfClosing) { inV = true; cell.v = ""; }
      else if (ev.name === "t" && cell && cell.t === "inlineStr" && !ev.selfClosing) { inIsT = true; cell.inline = cell.inline ?? ""; }
    } else if (ev.kind === "close") {
      if (ev.name === "v") inV = false;
      else if (ev.name === "t") inIsT = false;
      else if (ev.name === "c" && cell && row) {
        let value: Cell = null;
        if (cell.formula) value = ["f", ""];
        else if (cell.t === "s") {
          const idx = Number(cell.v);
          if (!Number.isInteger(idx) || idx < 0 || idx >= shared.length) throw new AppError(400, "file_unreadable", "نص مفقود جوه ملف Excel.");
          value = ["s", shared[idx]!];
        } else if (cell.t === "inlineStr") value = ["s", cell.inline ?? ""];
        else if (cell.t === "str") value = ["s", cell.v ?? ""];
        else if (cell.t === "b") value = ["b", cell.v === "1" ? "TRUE" : "FALSE"];
        else if (cell.t === "e") value = ["e", cell.v ?? ""];
        else if (cell.v !== null && cell.v !== "") value = ["n", cell.v];
        while (row.cells.length < cell.col) row.cells.push(null);
        row.cells[cell.col] = value;
        cell = null;
      } else if (ev.name === "row" && row) { closeRow(row); row = null; }
    } else if (cell) {
      if (inV) cell.v += ev.text;
      else if (inIsT) cell.inline += ev.text;
    }
  }
  const { header, rows } = shape(raw, false);
  return { format: "xlsx", sheets: sheets.map((s) => s.name), sheet: chosen.name, encoding: null, delimiter: null, header, rows };
}

/** Picks the reader by the file's own bytes (a ZIP is XLSX), never by its name alone. */
export function readImportFile(buf: Buffer, opts: { encoding?: CsvEncoding; sheet?: string | null } = {}): ParsedFile {
  if (buf.length === 0) throw new AppError(400, "file_empty", "الملف فاضي.");
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) return readXlsx(buf, opts.sheet);
  if (buf.length >= 8 && buf.readUInt32LE(0) === 0xe011cfd0) {
    throw new AppError(400, "file_format", "ده ملف Excel قديم (.xls). افتحه في Excel واحفظه كـ«Excel Workbook (.xlsx)» أو كـCSV.");
  }
  return readCsv(buf, opts.encoding ?? "auto");
}

// ---------------------------------------------------------------- inspection before reading (encoding, sheet)

/** First rows of an option, as text, for the person to see before choosing (header + 4 rows, short cells). */
export type Preview = string[][];
export interface EncodingOption { encoding: "utf-8" | "windows-1256"; preview: Preview; broken: boolean; error: string | null }
export interface SheetOption { name: string; rows: number; preview: Preview; error: string | null }
export interface Inspection {
  format: "csv" | "xlsx";
  /** CSV: certain when the file says so (a BOM), the person chose, or it reads cleanly as UTF-8; otherwise the person chooses. */
  encoding: { certain: boolean; chosen: string | null; options: EncodingOption[] } | null;
  /** XLSX: every sheet; chosen only when exactly ONE has data (never «the first one» among several). */
  sheets: { chosen: string | null; options: SheetOption[] } | null;
  needsChoice: boolean;
}

const previewOf = (p: ParsedFile): Preview =>
  [p.header, ...p.rows.slice(0, 4).map((r) => r.cells.map((c) => (c ? (c[0] === "f" ? "(معادلة)" : c[1]) : "")))].map((r) => r.slice(0, 12).map((v) => v.slice(0, 60)));

/**
 * Signs that a text was decoded with the wrong encoding: the replacement character, C1 control
 * characters, or Arabic UTF-8 read as Windows-1252/1256 («Ø§Ù„», «ط§ظ„»). Never repaired: shown.
 */
export function looksBroken(text: string): boolean {
  if (text.includes("�") || /[\u0080-\u009f]/.test(text)) return true;
  const latin = text.match(/[ØÙ][ -¿‘-„Œ-Ÿˆ˜†-‰€]/g)?.length ?? 0;
  const arabic = text.match(/[طظ][ -¿‘-„Œ-ƒˆ˜†-‰€پچژگکھ]/g)?.length ?? 0;
  return latin >= 2 || arabic >= 2;
}

export function inspectCsv(buf: Buffer, forced: CsvEncoding = "auto"): Inspection {
  if (buf.length > IMPORT_LIMITS.fileBytes) throw tooBig("الملف أكبر من 5 ميجا. قسّمه لأكتر من ملف.");
  const bom = (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) || (buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff);
  if (bom || forced !== "auto") {
    const p = readCsv(buf, forced); // the file's own mark, or the person's explicit choice
    return { format: "csv", encoding: { certain: true, chosen: p.encoding, options: [] }, sheets: null, needsChoice: false };
  }
  const option = (encoding: EncodingOption["encoding"]): EncodingOption => {
    const text = new TextDecoder(encoding, { fatal: false }).decode(buf);
    try {
      return { encoding, preview: previewOf(parseCsvText(text, encoding)), broken: looksBroken(text), error: null };
    } catch (e) {
      return { encoding, preview: [], broken: true, error: (e as Error).message };
    }
  };
  let utf8Valid = true;
  try { new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { utf8Valid = false; }
  const utf8 = option("utf-8");
  if (utf8Valid && utf8.error) throw new AppError(400, "file_unreadable", utf8.error);
  if (utf8Valid && !utf8.broken) return { format: "csv", encoding: { certain: true, chosen: "utf-8", options: [] }, sheets: null, needsChoice: false };
  return { format: "csv", encoding: { certain: false, chosen: null, options: [utf8, option("windows-1256")] }, sheets: null, needsChoice: true };
}

export function inspectXlsx(buf: Buffer): Inspection {
  if (buf.length > IMPORT_LIMITS.fileBytes) throw tooBig("الملف أكبر من 5 ميجا. قسّمه لأكتر من ملف.");
  const zip = new ZipReader(buf);
  const options: SheetOption[] = sheetPaths(zip).map(({ name }) => {
    try {
      const p = readXlsx(buf, name);
      return { name, rows: p.rows.length, preview: previewOf(p), error: null };
    } catch (e) {
      // An empty sheet is not an unreadable one: shown as «فاضي», closed all the same.
      if ((e as { code?: string }).code === "file_empty") return { name, rows: 0, preview: [], error: null };
      return { name, rows: 0, preview: [], error: (e as Error).message };
    }
  });
  const usable = options.filter((o) => !o.error && o.rows > 0);
  if (!usable.length) throw new AppError(400, "file_empty", options.find((o) => o.error)?.error ?? "مفيش ولا شيت في الملف فيه أسماء أعمدة وبيانات.");
  return { format: "xlsx", encoding: null, sheets: { chosen: usable.length === 1 ? usable[0]!.name : null, options }, needsChoice: usable.length > 1 };
}

/** What a file needs before it can be read: by its own bytes (a ZIP is XLSX), never by its name. */
export function inspectImportFile(buf: Buffer, forced: CsvEncoding = "auto"): Inspection {
  if (buf.length === 0) throw new AppError(400, "file_empty", "الملف فاضي.");
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) return inspectXlsx(buf);
  if (buf.length >= 8 && buf.readUInt32LE(0) === 0xe011cfd0) {
    throw new AppError(400, "file_format", "ده ملف Excel قديم (.xls). افتحه في Excel واحفظه كـ«Excel Workbook (.xlsx)» أو كـCSV.");
  }
  return inspectCsv(buf, forced);
}
