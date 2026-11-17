// ERP phase 3, wave 1: importing items, customers and suppliers from a file (P3-DATA-IMPORT-001..007).
// docs/architecture/LAFTA_ARCHITECTURE_IMPORT_WAVE1.md describes the flow and every safe default.
//
//   upload  -> rows kept as read (createBatch)
//   map     -> which column is which field (setMapping)
//   check   -> every row gets a state against the company's records and the rest of the file (checkBatch)
//   review  -> the person decides per row: create, update, skip, later; possible matches: same or different
//   import  -> approved rows are applied in short transactions of at most CHUNK rows (importChunk), each row
//              checked AGAIN at that moment and applied whole or not at all (a savepoint per row)
//   report  -> every row with its outcome (batchReportCsv)
//
// Nothing here touches stock, balances, debts or the ledger: records are created through the same
// services the screens use (createItem, createCustomer, createSupplier), a price through changeItemPrice.
// Every step is decided at the transaction's decision point (authorize) and by the batch's owner only.
import { createHash } from "node:crypto";
import type { Ctx, Tx } from "@/server/kernel/db";
import { authorize } from "@/server/kernel/authorize";
import { requireAnyOf, requireInAnyBranch, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, notFound } from "@/server/kernel/errors";
import { lockKey, requestHash } from "@/server/kernel/idempotency";
import { lockOrder } from "@/server/kernel/lock-order";
import { createItem, changeItemPrice } from "@/modules/inventory/service";
import { createCustomer } from "@/modules/catalog/service";
import type { Permission } from "@/server/kernel/permissions";
import { createSupplier } from "@/modules/purchasing/service";
import { vatStatus } from "@/modules/tax/status";
import { IMPORT_LIMITS, type Cell, type Inspection, type ParsedFile } from "./files";
import {
  checkMapping, FIELDS, IMPORT_KINDS, nameKey, phoneKey, readRow, suggestKind, suggestMapping, wave2Columns,
  type CustomerData, type ImportKind, type Issue, type ItemData, type Mapping, type RowData, type SupplierData,
} from "./fields";

/** Rows applied per transaction: short transactions, a bounded lock time (PROPOSED, Q-P3-LIMITS-01). */
export const CHUNK = 100;

export type RowState = "pending" | "invalid" | "conflict" | "new" | "possible" | "existing" | "unchanged" | "imported" | "updated" | "skipped";
export type Decision = "create" | "update" | "skip" | "later";
export type Candidate = { id: string } | { row: number };

interface BatchRow {
  id: string; kind: ImportKind | null; suggested_kind: ImportKind | null; kind_confirmed: boolean; created_by: string; file_name: string; file_sha256: string; file_format: string;
  sheet: string | null; encoding: string | null; header: string[]; row_count: number; mapping: Mapping | null; status: "choosing" | "uploaded" | "checked";
  created_at: Date; checked_at: Date | null; started_at: Date | null; choices: Inspection | null;
}
const BATCH_COLUMNS = `id, kind, suggested_kind, kind_confirmed, created_by, file_name, file_sha256, file_format, sheet, encoding, header, row_count, mapping, status,
  created_at, checked_at, started_at, choices`;

const notYours = () => notFound("import");

/**
 * Who may import customers: whoever manages sales (sales.manage: the owner, an admin, a branch manager).
 * Adding ONE customer at the counter or the front desk is open to more people (CUSTOMER_WRITERS); bringing
 * a whole file of them is not, and a cashier's or a receptionist's menu stays as it was (PROPOSED, Q-P3-PERM-01).
 */
export const IMPORT_CUSTOMER_WRITERS: readonly Permission[] = ["sales.manage"];

/** The right to create (and update) this kind of record, as the screens require it. */
function requireWrite(ctx: Ctx, kind: ImportKind): void {
  if (kind === "items") requireInAnyBranch(ctx.access, "inventory.manage");
  else if (kind === "customers") requireAnyOf(ctx.access, IMPORT_CUSTOMER_WRITERS);
  else requireInAnyBranch(ctx.access, "purchase.manage");
}

/** Who may import anything at all (the page and the list). */
export function importableKinds(ctx: Ctx): ImportKind[] {
  return IMPORT_KINDS.filter((k) => { try { requireWrite(ctx, k); return true; } catch { return false; } });
}

/** A batch whose kind is chosen needs that kind's right; one not chosen yet, the right to import something. */
function requireBatchRight(ctx: Ctx, b: { kind: ImportKind | null }): void {
  if (b.kind) requireWrite(ctx, b.kind);
  else if (!importableKinds(ctx).length) requireWrite(ctx, "items");
}

type ReadyBatch = BatchRow & { kind: ImportKind };
/** A batch whose kind the person confirmed (the database refuses a checked batch without one). */
function ready(b: BatchRow): ReadyBatch {
  if (!b.kind || !b.kind_confirmed) throw new AppError(409, "import_kind", "اختار نوع البيانات وأكّد مطابقة الأعمدة الأول.");
  return b as ReadyBatch;
}

/** The batch, locked, if it is the caller's own. Another person's batch, or another company's, is not found. */
async function ownBatch(tx: Tx, ctx: Ctx, batchId: string, lock: boolean): Promise<BatchRow> {
  if (!/^[0-9a-f-]{36}$/i.test(batchId)) throw notYours();
  if (lock) lockOrder(tx, "document", `import:${batchId}`);
  const r = await tx.query<BatchRow>(`SELECT ${BATCH_COLUMNS} FROM import_batches WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`, [batchId]);
  const b = r.rows[0];
  if (!b || b.created_by !== ctx.userId) throw notYours();
  return b;
}

// ---------------------------------------------------------------- upload

/**
 * The kind a file is given at upload: the suggestion from its column names when it is one the person
 * may import, otherwise none. It is a SUGGESTION: nothing is checked until the person confirms it or
 * picks another in the mapping step (setMapping), so a guess alone never decides where data goes.
 */
function kindAtUpload(ctx: Ctx, header: string[], explicit: ImportKind | null): { kind: ImportKind | null; suggested: ImportKind | null } {
  const allowed = importableKinds(ctx);
  if (!allowed.length) requireWrite(ctx, "items");
  if (explicit) { requireWrite(ctx, explicit); return { kind: explicit, suggested: suggestKind(header).kind }; }
  const suggested = suggestKind(header).kind;
  return { kind: suggested && allowed.includes(suggested) ? suggested : null, suggested };
}

function checkParsed(content: Buffer, p: ParsedFile): void {
  // The parsed shape is checked again here: the service never trusts its caller for the limits.
  if (content.length === 0 || content.length > IMPORT_LIMITS.fileBytes) throw new AppError(400, "file_too_big", "الملف أكبر من 5 ميجا.");
  if (p.header.length === 0 || p.header.length > IMPORT_LIMITS.columns || p.rows.length > IMPORT_LIMITS.rows) throw new AppError(400, "file_too_big", "الملف أكبر من المسموح.");
  if (p.rows.length === 0) throw new AppError(400, "file_empty", "الملف فيه أسماء الأعمدة بس، من غير أي سطر بيانات.");
  for (const r of p.rows) for (const c of r.cells) if (c && c[1].length > IMPORT_LIMITS.cellChars) throw new AppError(400, "file_too_big", `خانة طويلة جدًا في السطر ${r.rowNo}.`);
}

async function insertRows(tx: Tx, ctx: Ctx, batchId: string, p: ParsedFile): Promise<void> {
  for (let i = 0; i < p.rows.length; i += 500) {
    const part = p.rows.slice(i, i + 500);
    await tx.query(
      `INSERT INTO import_rows (org_id, batch_id, row_no, cells)
       SELECT $1, $2, n, c FROM unnest($3::int[], $4::jsonb[]) AS t(n, c)`,
      [ctx.orgId, batchId, part.map((r) => r.rowNo), part.map((r) => JSON.stringify(r.cells))],
    );
  }
}

const cleanName = (n: string) => (n || "ملف").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200) || "ملف";
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

async function sameFile(tx: Tx, ctx: Ctx, sha: string): Promise<string | null> {
  const r = await tx.query<{ id: string }>("SELECT id FROM import_batches WHERE file_sha256 = $1 AND created_by = $2 ORDER BY created_at DESC LIMIT 1", [sha, ctx.userId]);
  return r.rows[0]?.id ?? null;
}

/** `kind` is for an explicit choice (tests, a future API); the screens upload without one and the kind is suggested. */
export interface NewBatch { kind?: ImportKind | null; fileName: string; content: Buffer; parsed: ParsedFile }

export async function createBatch(tx: Tx, ctx: Ctx, input: NewBatch): Promise<{ id: string; sameFileAs: string | null; kind: ImportKind | null; suggested: ImportKind | null }> {
  await authorize(tx, ctx);
  if (input.kind && !IMPORT_KINDS.includes(input.kind)) throw new AppError(400, "invalid", "نوع البيانات لازم يكون أصناف أو عملاء أو موردين.");
  const p = input.parsed;
  checkParsed(input.content, p);
  const { kind, suggested } = kindAtUpload(ctx, p.header, input.kind ?? null);
  const sha = sha256(input.content);
  const sameFileAs = await sameFile(tx, ctx, sha);
  const b = await tx.query<{ id: string }>(
    `INSERT INTO import_batches (org_id, kind, suggested_kind, created_by, file_name, file_sha256, file_bytes, file_format, sheet, encoding, header, row_count, mapping)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [ctx.orgId, kind, suggested, ctx.userId, cleanName(input.fileName), sha, input.content.length, p.format, p.sheet, p.encoding, JSON.stringify(p.header), p.rows.length,
      JSON.stringify(kind ? suggestMapping(kind, p.header) : {})],
  );
  const id = b.rows[0]!.id;
  await insertRows(tx, ctx, id, p);
  await audit(tx, ctx, "import.upload", "import_batch", id, { kind, suggested, rows: p.rows.length, format: p.format, sha256: sha });
  return { id, sameFileAs, kind, suggested };
}

/**
 * A file that needs a choice before it can be read (an uncertain CSV encoding, a workbook with more than
 * one sheet holding data): kept as uploaded, with each option's real first rows, until the person chooses.
 */
export async function createPendingBatch(tx: Tx, ctx: Ctx, input: { fileName: string; content: Buffer; inspection: Inspection }): Promise<{ id: string }> {
  await authorize(tx, ctx);
  if (!importableKinds(ctx).length) requireWrite(ctx, "items");
  if (input.content.length === 0 || input.content.length > IMPORT_LIMITS.fileBytes) throw new AppError(400, "file_too_big", "الملف أكبر من 5 ميجا.");
  if (!input.inspection.needsChoice) throw new AppError(400, "invalid", "الملف ده مش محتاج اختيار.");
  const sha = sha256(input.content);
  const b = await tx.query<{ id: string }>(
    `INSERT INTO import_batches (org_id, created_by, file_name, file_sha256, file_bytes, file_format, header, row_count, status, raw, choices)
     VALUES ($1, $2, $3, $4, $5, $6, '[]', 0, 'choosing', $7, $8) RETURNING id`,
    [ctx.orgId, ctx.userId, cleanName(input.fileName), sha, input.content.length, input.inspection.format, input.content, JSON.stringify(input.inspection)],
  );
  await audit(tx, ctx, "import.upload_pending", "import_batch", b.rows[0]!.id, { format: input.inspection.format, sha256: sha });
  return { id: b.rows[0]!.id };
}

/** The kept file of a batch waiting for a choice (read outside any lock by the caller, which parses it). */
export async function pendingFile(tx: Tx, ctx: Ctx, batchId: string): Promise<{ content: Buffer; fileName: string; choices: Inspection }> {
  const b = await ownBatch(tx, ctx, batchId, false);
  requireBatchRight(ctx, b);
  if (b.status !== "choosing") throw new AppError(409, "import_chosen", "الملف ده اتقرا خلاص.");
  const r = await tx.query<{ raw: Buffer }>("SELECT raw FROM import_batches WHERE id = $1", [b.id]);
  return { content: r.rows[0]!.raw, fileName: b.file_name, choices: b.choices! };
}

/** Reads the kept file with the person's choice (parsed by the caller), stores its rows and drops the file. */
export async function confirmFileChoice(tx: Tx, ctx: Ctx, batchId: string, input: { content: Buffer; parsed: ParsedFile }): Promise<{ kind: ImportKind | null; suggested: ImportKind | null }> {
  await authorize(tx, ctx);
  const b = await ownBatch(tx, ctx, batchId, true);
  requireBatchRight(ctx, b);
  if (b.status !== "choosing") throw new AppError(409, "import_chosen", "الملف ده اتقرا خلاص.");
  if (sha256(input.content) !== b.file_sha256) throw new AppError(409, "import_file_changed", "الملف اتغيّر. ارفعه تاني.");
  const p = input.parsed;
  checkParsed(input.content, p);
  const opts = b.choices;
  if (p.format === "xlsx" && !opts?.sheets?.options.some((o) => o.name === p.sheet && !o.error && o.rows > 0)) throw new AppError(400, "invalid", "اختار شيت من الشيتات اللي فيها بيانات.");
  if (p.format === "csv" && !["utf-8", "windows-1256", "utf-16le", "utf-16be"].includes(p.encoding ?? "")) throw new AppError(400, "invalid", "اختار ترميز.");
  const { kind, suggested } = kindAtUpload(ctx, p.header, null);
  await tx.query(
    `UPDATE import_batches SET kind = $2, suggested_kind = $3, header = $4, row_count = $5, sheet = $6, encoding = $7, mapping = $8,
            status = 'uploaded', raw = NULL, choices = NULL WHERE id = $1`,
    [b.id, kind, suggested, JSON.stringify(p.header), p.rows.length, p.sheet, p.encoding, JSON.stringify(kind ? suggestMapping(kind, p.header) : {})],
  );
  await insertRows(tx, ctx, b.id, p);
  await audit(tx, ctx, "import.file_choice", "import_batch", b.id, { sheet: p.sheet, encoding: p.encoding, rows: p.rows.length, kind, suggested });
  return { kind, suggested };
}

// ---------------------------------------------------------------- kind and mapping

/**
 * Confirms the kind and saves the mapping. A kind different from the batch's present one (or the first
 * one chosen) is set, the columns are suggested again for it and NOTHING is checked: the person sees
 * that kind's fields first (`kindChanged`). The same kind is confirmed with the mapping given.
 */
export async function setMapping(tx: Tx, ctx: Ctx, batchId: string, mapping: Mapping, kind?: ImportKind): Promise<{ kindChanged: boolean }> {
  await authorize(tx, ctx);
  const b = await ownBatch(tx, ctx, batchId, true);
  if (b.status === "choosing") throw new AppError(409, "import_choosing", "اختار الترميز أو الشيت الأول.");
  if (b.started_at) throw new AppError(409, "import_started", "الاستيراد بدأ من الملف ده، فمطابقة الأعمدة اتقفلت. لو محتاج تغيّرها ارفع الملف تاني.");
  if (kind !== undefined && !IMPORT_KINDS.includes(kind)) throw new AppError(400, "invalid", "اختار نوع البيانات: أصناف أو عملاء أو موردين.");
  const target = kind ?? b.kind;
  if (!target) throw new AppError(400, "import_kind", "اختار نوع البيانات اللي في الملف: أصناف أو عملاء أو موردين.");
  requireWrite(ctx, target);
  const resetRows = () => tx.query(
    `UPDATE import_rows SET data = NULL, state = 'pending', issues = '[]', match_id = NULL, candidates = '[]', snapshot = NULL,
            decision = NULL, decided_by = NULL, decided_at = NULL WHERE batch_id = $1`, [b.id]);
  if (target !== b.kind) {
    await tx.query("UPDATE import_batches SET kind = $2, kind_confirmed = true, mapping = $3, status = 'uploaded', checked_at = NULL WHERE id = $1",
      [b.id, target, JSON.stringify(suggestMapping(target, b.header))]);
    await resetRows();
    await audit(tx, ctx, "import.kind", "import_batch", b.id, { from: b.kind, to: target, suggested: b.suggested_kind });
    return { kindChanged: true };
  }
  const clean: Mapping = {};
  for (const [k, v] of Object.entries(mapping)) if (Number.isInteger(v) && v >= 0) clean[k] = v;
  const problems = checkMapping(target, b.header, clean);
  if (problems.length) throw new AppError(400, "import_mapping", problems.map((p) => p.ar).join(" "));
  await tx.query("UPDATE import_batches SET mapping = $2, kind_confirmed = true, status = 'uploaded', checked_at = NULL WHERE id = $1", [b.id, JSON.stringify(clean)]);
  await resetRows();
  await audit(tx, ctx, "import.mapping", "import_batch", b.id, { kind: target, mapping: clean });
  return { kindChanged: false };
}

// ---------------------------------------------------------------- what the company already has

interface ItemRec { id: string; sku: string | null; name: string; unit: string; kind: string; sale_price: string; tax_bp: number; ref_cost: string | null; is_active: boolean }
interface ContactRec { id: string; name: string; phone: string | null; email?: string | null; tax_id?: string | null; is_active?: boolean }

interface Index {
  kind: ImportKind;
  vatRegistered: boolean;
  items: Map<string, ItemRec>; bySku: Map<string, string>; byBarcode: Map<string, { itemId: string; unit: string }>; barcodesOf: Map<string, { code: string; unit: string }[]>;
  contacts: Map<string, ContactRec>;
  byName: Map<string, string[]>; byPhone: Map<string, string[]>; byEmail: Map<string, string[]>; byTax: Map<string, string[]>;
}

const push = (m: Map<string, string[]>, k: string | null | undefined, id: string) => { if (!k) return; const a = m.get(k); if (a) a.push(id); else m.set(k, [id]); };

/** Only the records that matter for the given keys (a fresh read at commit) or all of them (the check). */
async function loadIndex(tx: Tx, kind: ImportKind): Promise<Index> {
  const ix: Index = {
    kind, vatRegistered: (await vatStatus(tx)) === "registered",
    items: new Map(), bySku: new Map(), byBarcode: new Map(), barcodesOf: new Map(), contacts: new Map(),
    byName: new Map(), byPhone: new Map(), byEmail: new Map(), byTax: new Map(),
  };
  if (kind === "items") {
    const items = await tx.query<ItemRec>("SELECT id, sku, name, unit, kind, sale_price, tax_bp, ref_cost, is_active FROM items");
    for (const it of items.rows) {
      ix.items.set(it.id, it);
      if (it.sku) ix.bySku.set(it.sku, it.id);
      if (it.is_active) push(ix.byName, nameKey(it.name), it.id);
    }
    const bc = await tx.query<{ barcode: string; item_id: string; unit: string }>("SELECT barcode, item_id, unit FROM item_barcodes ORDER BY created_at, id");
    for (const b of bc.rows) {
      ix.byBarcode.set(b.barcode, { itemId: b.item_id, unit: b.unit });
      const l = ix.barcodesOf.get(b.item_id) ?? []; l.push({ code: b.barcode, unit: b.unit }); ix.barcodesOf.set(b.item_id, l);
    }
  } else if (kind === "customers") {
    const r = await tx.query<ContactRec>("SELECT id, name, phone, email FROM customers");
    for (const c of r.rows) {
      ix.contacts.set(c.id, c);
      push(ix.byName, nameKey(c.name), c.id); push(ix.byPhone, c.phone ? phoneKey(c.phone) : null, c.id); push(ix.byEmail, c.email?.toLowerCase(), c.id);
    }
  } else {
    const r = await tx.query<ContactRec>("SELECT id, name, phone, tax_id, is_active FROM suppliers");
    for (const c of r.rows) {
      ix.contacts.set(c.id, c);
      if (!c.is_active) continue;
      push(ix.byName, nameKey(c.name), c.id); push(ix.byPhone, c.phone ? phoneKey(c.phone) : null, c.id); push(ix.byTax, c.tax_id, c.id);
    }
  }
  return ix;
}

/**
 * The items a code points at. A SKU and a barcode are ONE code space within a company: the item form
 * calls the SKU «الكود أو الباركود», so a barcode may have been typed as a SKU (PROPOSED, Q-P3-CODES-01).
 */
function codeOwners(ix: Index, code: string): Set<string> {
  const out = new Set<string>();
  const s = ix.bySku.get(code); if (s) out.add(s);
  const b = ix.byBarcode.get(code); if (b) out.add(b.itemId);
  return out;
}
const codesOfRow = (d: ItemData) => [...(d.sku ? [d.sku] : []), ...d.barcodes.map((b) => b.code)];

/** Re-reads one record into the index (after the import created or changed it). */
async function refreshOne(tx: Tx, ix: Index, id: string): Promise<void> {
  const drop = (m: Map<string, string[]>) => { for (const [k, v] of m) { const f = v.filter((x) => x !== id); if (f.length) m.set(k, f); else m.delete(k); } };
  drop(ix.byName); drop(ix.byPhone); drop(ix.byEmail); drop(ix.byTax);
  if (ix.kind === "items") {
    const it = (await tx.query<ItemRec>("SELECT id, sku, name, unit, kind, sale_price, tax_bp, ref_cost, is_active FROM items WHERE id = $1", [id])).rows[0];
    for (const [k, v] of ix.bySku) if (v === id) ix.bySku.delete(k);
    if (!it) { ix.items.delete(id); return; }
    ix.items.set(id, it);
    if (it.sku) ix.bySku.set(it.sku, id);
    if (it.is_active) push(ix.byName, nameKey(it.name), id);
    const bc = await tx.query<{ barcode: string; unit: string }>("SELECT barcode, unit FROM item_barcodes WHERE item_id = $1 ORDER BY created_at, id", [id]);
    ix.barcodesOf.set(id, bc.rows.map((x) => ({ code: x.barcode, unit: x.unit })));
    for (const x of bc.rows) ix.byBarcode.set(x.barcode, { itemId: id, unit: x.unit });
    return;
  }
  const table = ix.kind === "customers" ? "SELECT id, name, phone, email FROM customers WHERE id = $1" : "SELECT id, name, phone, tax_id, is_active FROM suppliers WHERE id = $1";
  const c = (await tx.query<ContactRec>(table, [id])).rows[0];
  if (!c) { ix.contacts.delete(id); return; }
  ix.contacts.set(id, c);
  if (c.is_active === false) return;
  push(ix.byName, nameKey(c.name), id); push(ix.byPhone, c.phone ? phoneKey(c.phone) : null, id);
  if (ix.kind === "customers") push(ix.byEmail, c.email?.toLowerCase(), id); else push(ix.byTax, c.tax_id, id);
}

// ---------------------------------------------------------------- comparing one row with the company's records

/** The fields of an existing record that an import may change, as they are now. */
export type Snapshot = Record<string, string | number | null | { code: string; unit: string }[]>;

function snapshotOf(kind: ImportKind, ix: Index, id: string): Snapshot | null {
  if (kind === "items") {
    const it = ix.items.get(id);
    if (!it) return null;
    return { name: it.name, sku: it.sku, salePrice: Number(it.sale_price), refCost: it.ref_cost === null ? null : Number(it.ref_cost), taxBp: it.tax_bp, unit: it.unit, kind: it.kind, barcodes: ix.barcodesOf.get(id) ?? [] };
  }
  const c = ix.contacts.get(id);
  if (!c) return null;
  return kind === "customers" ? { name: c.name, phone: c.phone ?? null, email: c.email ?? null } : { name: c.name, phone: c.phone ?? null, taxId: c.tax_id ?? null };
}

export interface Change { field: string; ar: string; from: string | number | null; to: string | number | null }

/** What the row would change on the record (only values the file gives; an empty cell changes nothing). */
export function changesOf(kind: ImportKind, snap: Snapshot, data: RowData, vatRegistered: boolean): { changes: Change[]; notes: Issue[] } {
  const changes: Change[] = [], notes: Issue[] = [];
  const add = (field: string, ar: string, from: Snapshot[string] | undefined, to: string | number | null) => {
    const was = (from ?? null) as string | number | null;
    if (to !== null && to !== was) changes.push({ field, ar, from: was, to });
  };
  if (kind === "items") {
    const d = data as ItemData;
    add("name", "الاسم", snap.name, d.name);
    add("salePrice", "سعر البيع", snap.salePrice, d.salePrice);
    add("refCost", "سعر الشراء المرجعي", snap.refCost, d.refCost);
    if (vatRegistered) add("taxBp", "نسبة الضريبة", snap.taxBp, d.taxBp);
    if (d.unit !== null && d.unit !== snap.unit) notes.push({ field: "unit", code: "unit_kept", ar: `وحدة الصنف في الملف «${d.unit}» غير «${snap.unit}». الاستيراد مابيغيّرش وحدة صنف موجود.` });
    if (d.kind !== null && d.kind !== snap.kind) notes.push({ field: "kind", code: "kind_kept", ar: "النوع في الملف غير نوع الصنف الموجود. الاستيراد مابيغيّرش النوع." });
    if (d.sku !== null && snap.sku !== null && d.sku !== snap.sku) notes.push({ field: "sku", code: "sku_kept", ar: `كود الصنف في الملف «${d.sku}» غير كوده «${snap.sku}». الاستيراد مابيغيّرش كود صنف موجود.` });
    const have = new Set([...(snap.barcodes as { code: string }[]).map((b) => b.code), ...(snap.sku ? [snap.sku as string] : [])]);
    for (const b of d.barcodes) if (!have.has(b.code)) changes.push({ field: "barcode", ar: "باركود جديد", from: null, to: `${b.code} (${b.unit ?? snap.unit})` });
  } else {
    const d = data as CustomerData & SupplierData;
    add("name", "الاسم", snap.name, d.name);
    add("phone", "التليفون", snap.phone, d.phone);
    if (kind === "customers") add("email", "الإيميل", snap.email, d.email);
    else add("taxId", "الرقم الضريبي", snap.taxId, d.taxId);
  }
  return { changes, notes };
}

interface Verdict { state: RowState; matchId: string | null; candidates: Candidate[]; snapshot: Snapshot | null; issues: Issue[] }

/** Where one readable row stands against the company's records (the file's own repeats are found apart). */
function classify(kind: ImportKind, data: RowData, ix: Index, notThese: Set<string>): Verdict {
  const v = (state: RowState, extra: Partial<Verdict> = {}): Verdict => ({ state, matchId: null, candidates: [], snapshot: null, issues: [], ...extra });
  if (kind === "items") {
    const d = data as ItemData;
    const ids = new Set<string>();
    const why: string[] = [];
    for (const c of codesOfRow(d)) { const owners = codeOwners(ix, c); if (owners.size) { for (const o of owners) ids.add(o); why.push(`الكود ${c}`); } }
    if (ids.size > 1) {
      const names = [...ids].map((i) => `«${ix.items.get(i)?.name ?? "؟"}»`).join(" و");
      return v("conflict", { issues: [{ field: null, code: "codes_split", ar: `${why.join(" و")} بيشاوروا على أصناف مختلفة (${names}). صلّح الأكواد في الملف أو في الأصناف الأول.` }] });
    }
    if (ids.size === 1) {
      const id = [...ids][0]!;
      const it = ix.items.get(id)!;
      if (!it.is_active) return v("conflict", { issues: [{ field: null, code: "inactive_match", ar: `${why.join(" و")} بتاع صنف موقوف («${it.name}»). الاستيراد مابيعدّلش صنف موقوف.` }] });
      const snap = snapshotOf(kind, ix, id)!;
      const { changes, notes } = changesOf(kind, snap, d, ix.vatRegistered);
      return v(changes.length ? "existing" : "unchanged", { matchId: id, snapshot: snap, issues: notes });
    }
    const similar = (ix.byName.get(nameKey(d.name)) ?? []).filter((i) => !notThese.has(i));
    if (similar.length) return v("possible", { candidates: similar.slice(0, 5).map((id) => ({ id })) });
    return v("new");
  }
  const d = data as CustomerData & SupplierData;
  const ids = new Set<string>();
  for (const id of ix.byName.get(nameKey(d.name)) ?? []) ids.add(id);
  if (d.phone) for (const id of ix.byPhone.get(phoneKey(d.phone)) ?? []) ids.add(id);
  if (kind === "customers" && d.email) for (const id of ix.byEmail.get(d.email.toLowerCase()) ?? []) ids.add(id);
  if (kind === "suppliers" && d.taxId) for (const id of ix.byTax.get(d.taxId) ?? []) ids.add(id);
  for (const id of notThese) ids.delete(id);
  // A name, a phone or an e-mail is never an identity (P3-DATA-IMPORT-005): only a possible match.
  if (ids.size) return v("possible", { candidates: [...ids].slice(0, 5).map((id) => ({ id })) });
  return v("new");
}

/** Identity keys of a row: what two rows (or a row and a record) are compared by. */
function rowKeys(kind: ImportKind, data: RowData): { codes: string[]; soft: string[] } {
  if (kind === "items") {
    const d = data as ItemData;
    return { codes: [...new Set(codesOfRow(d))].map((c) => `code:${c}`), soft: [`nm:${nameKey(d.name)}`] };
  }
  const d = data as CustomerData & SupplierData;
  const soft = [`nm:${nameKey(d.name)}`];
  if (d.phone) soft.push(`ph:${phoneKey(d.phone)}`);
  if (kind === "customers" && d.email) soft.push(`em:${d.email.toLowerCase()}`);
  if (kind === "suppliers" && d.taxId) soft.push(`tax:${d.taxId}`);
  return { codes: [], soft };
}

// ---------------------------------------------------------------- check

interface StoredRow { id: string; row_no: number; cells: Cell[]; data: RowData | null; state: RowState; issues: Issue[]; match_id: string | null; candidates: Candidate[]; snapshot: Snapshot | null; decision: Decision | null }

async function writeRows(tx: Tx, rows: { id: string; data: RowData | null; state: RowState; issues: Issue[]; matchId: string | null; candidates: Candidate[]; snapshot: unknown }[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 500) {
    const p = rows.slice(i, i + 500);
    await tx.query(
      `UPDATE import_rows r SET data = t.data, state = t.state, issues = t.issues, match_id = t.match_id, candidates = t.candidates, snapshot = t.snapshot,
              decision = NULL, decided_by = NULL, decided_at = NULL
         FROM unnest($1::uuid[], $2::jsonb[], $3::text[], $4::jsonb[], $5::uuid[], $6::jsonb[], $7::jsonb[]) AS t(id, data, state, issues, match_id, candidates, snapshot)
        WHERE r.id = t.id AND r.done_at IS NULL`,
      [p.map((r) => r.id), p.map((r) => (r.data ? JSON.stringify(r.data) : null)), p.map((r) => r.state), p.map((r) => JSON.stringify(r.issues)),
        p.map((r) => r.matchId), p.map((r) => JSON.stringify(r.candidates)), p.map((r) => (r.snapshot ? JSON.stringify(r.snapshot) : null))],
    );
  }
}

export async function checkBatch(tx: Tx, ctx: Ctx, batchId: string): Promise<Record<RowState, number>> {
  await authorize(tx, ctx);
  const b = ready(await ownBatch(tx, ctx, batchId, true));
  requireWrite(ctx, b.kind);
  if (b.started_at) throw new AppError(409, "import_started", "الاستيراد بدأ من الملف ده، فالفحص اتقفل. صلّح الباقي وارفعه في ملف جديد.");
  const mapping = b.mapping ?? {};
  const problems = checkMapping(b.kind, b.header, mapping);
  if (problems.length) throw new AppError(400, "import_mapping", problems.map((p) => p.ar).join(" "));
  const rows = (await tx.query<StoredRow>("SELECT id, row_no, cells FROM import_rows WHERE batch_id = $1 ORDER BY row_no", [b.id])).rows;
  const ix = await loadIndex(tx, b.kind);
  const read = rows.map((r) => ({ r, ...readRow(b.kind, r.cells, mapping, b.header.length) }));
  // Codes repeated inside the file: every row that shares one is a conflict (no guess which is right).
  const codeRows = new Map<string, number[]>();
  for (const x of read) if (x.data) for (const k of rowKeys(b.kind, x.data).codes) { const a = codeRows.get(k) ?? []; a.push(x.r.row_no); codeRows.set(k, a); }
  const firstSoft = new Map<string, number>();
  const out = read.map((x) => {
    if (!x.data) return { id: x.r.id, data: null, state: "invalid" as RowState, issues: x.issues, matchId: null, candidates: [] as Candidate[], snapshot: null };
    const dup = rowKeys(b.kind, x.data).codes.filter((k) => (codeRows.get(k)?.length ?? 0) > 1);
    if (dup.length) {
      const others = [...new Set(dup.flatMap((k) => codeRows.get(k)!))].filter((n) => n !== x.r.row_no);
      return { id: x.r.id, data: x.data, state: "conflict" as RowState, issues: [{ field: null, code: "repeated_in_file", ar: `نفس الكود أو الباركود متكرر في الملف في السطر ${others.join("، ")}. سيب سطر واحد بس لكل كود.` }], matchId: null, candidates: [] as Candidate[], snapshot: null };
    }
    const verdict = classify(b.kind, x.data, ix, new Set());
    if (verdict.state === "new") {
      // A record that looks like an earlier row of the same file: same / different / later, never merged by itself.
      const soft = rowKeys(b.kind, x.data).soft;
      const earlier = soft.map((k) => firstSoft.get(k)).find((n) => n !== undefined);
      for (const k of soft) if (!firstSoft.has(k)) firstSoft.set(k, x.r.row_no);
      if (earlier !== undefined) return { id: x.r.id, data: x.data, ...verdict, state: "possible" as RowState, candidates: [{ row: earlier }] as Candidate[] };
    }
    return { id: x.r.id, data: x.data, ...verdict };
  });
  await writeRows(tx, out);
  await tx.query("UPDATE import_batches SET status = 'checked', checked_at = now() WHERE id = $1", [b.id]);
  const counts = Object.fromEntries(["pending", "invalid", "conflict", "new", "possible", "existing", "unchanged", "imported", "updated", "skipped"].map((s) => [s, 0])) as Record<RowState, number>;
  for (const r of out) counts[r.state]++;
  await audit(tx, ctx, "import.check", "import_batch", b.id, counts);
  return counts;
}

// ---------------------------------------------------------------- review decisions

export type ReviewAction =
  | { action: "create" | "update" | "skip" | "later"; rowIds: string[] }
  | { action: "createAllNew" | "skipAllExisting" | "skipAllUnresolved" }
  | { action: "same"; rowId: string; candidate: Candidate }
  | { action: "different"; rowId: string };

const ALLOWED: Record<Decision, RowState[]> = {
  create: ["new"],
  update: ["existing"],
  skip: ["invalid", "conflict", "new", "possible", "existing", "unchanged"],
  later: ["new", "possible", "existing"],
};

export async function reviewRows(tx: Tx, ctx: Ctx, batchId: string, a: ReviewAction): Promise<number> {
  await authorize(tx, ctx);
  const b = ready(await ownBatch(tx, ctx, batchId, true));
  requireWrite(ctx, b.kind);
  if (b.status !== "checked") throw new AppError(409, "import_not_checked", "افحص الملف الأول.");
  const decide = async (ids: string[] | null, states: RowState[], decision: Decision): Promise<number> => {
    const r = await tx.query(
      `UPDATE import_rows SET decision = $3, decided_by = $4, decided_at = now()
        WHERE batch_id = $1 AND done_at IS NULL AND state = ANY ($2) AND ($5::uuid[] IS NULL OR id = ANY ($5))`,
      [b.id, states, decision, ctx.userId, ids],
    );
    return r.rowCount ?? 0;
  };
  let n = 0;
  if (a.action === "createAllNew") n = await decide(null, ["new"], "create");
  else if (a.action === "skipAllExisting") n = await decide(null, ["existing", "unchanged"], "skip");
  else if (a.action === "skipAllUnresolved") n = await decide(null, ["invalid", "conflict"], "skip");
  else if (a.action === "create" || a.action === "update" || a.action === "skip" || a.action === "later") {
    const ids = a.rowIds.filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    if (!ids.length) throw new AppError(400, "invalid", "اختار سطر.");
    n = await decide(ids, ALLOWED[a.action], a.action);
    if (n !== ids.length) throw new AppError(409, "import_decision", "القرار ده مش مناسب لحالة السطر (مثلا: تحديث سطر مش موجود أصلًا، أو سطر اتنفّذ خلاص).");
  } else {
    const one = a as Extract<ReviewAction, { rowId: string }>;
    const row = (await tx.query<StoredRow>("SELECT id, row_no, data, state, candidates, snapshot FROM import_rows WHERE id = $1 AND batch_id = $2 AND done_at IS NULL", [one.rowId, b.id])).rows[0];
    if (!row || row.state !== "possible" || !row.data) throw new AppError(409, "import_decision", "السطر ده مش «تشابه» محتاج قرار.");
    if (one.action === "different") {
      // Different from every candidate: those are remembered, so the commit does not ask again for them;
      // the codes still have to be free (checked again when imported).
      const notThese = row.candidates.filter((c): c is { id: string } => "id" in c).map((c) => c.id);
      await tx.query(
        `UPDATE import_rows SET state = 'new', snapshot = $2, candidates = '[]', decision = NULL, decided_by = NULL, decided_at = NULL,
                issues = issues || $3::jsonb WHERE id = $1`,
        [row.id, JSON.stringify({ notThese, rows: row.candidates.filter((c): c is { row: number } => "row" in c).map((c) => c.row) }),
          JSON.stringify([{ field: null, code: "said_different", ar: "اتأكدت إنه مختلف عن المتشابه." }])],
      );
      n = 1;
    } else {
      const c = (one as Extract<ReviewAction, { action: "same" }>).candidate;
      if (!row.candidates.some((x) => ("id" in x && "id" in c && x.id === c.id) || ("row" in x && "row" in c && x.row === c.row))) {
        throw new AppError(409, "import_decision", "اختار واحد من المتشابهين اللي ظاهرين للسطر ده.");
      }
      if ("row" in c) {
        // The same as an earlier row of this file: this one is not imported (the earlier row is).
        await tx.query(
          `UPDATE import_rows SET decision = 'skip', decided_by = $2, decided_at = now(), issues = issues || $3::jsonb WHERE id = $1`,
          [row.id, ctx.userId, JSON.stringify([{ field: null, code: "same_as_row", ar: `نفس السطر ${c.row} في الملف، فمش هيتضاف تاني.` }])],
        );
      } else {
        const ix = await loadIndex(tx, b.kind);
        const snap = snapshotOf(b.kind, ix, c.id);
        if (!snap) throw notFound("record");
        if (b.kind === "items" && !ix.items.get(c.id)!.is_active) throw new AppError(409, "import_decision", "الصنف ده موقوف، والاستيراد مابيعدّلش صنف موقوف.");
        const { changes, notes } = changesOf(b.kind, snap, row.data, ix.vatRegistered);
        // Codes of the file must not belong to ANOTHER item (a barcode is one item's: P3-DATA-IMPORT-007).
        if (b.kind === "items") {
          const d = row.data as ItemData;
          if (codesOfRow(d).some((x) => [...codeOwners(ix, x)].some((o) => o !== c.id))) throw new AppError(409, "import_decision", "كود أو باركود في السطر ده بتاع صنف تاني، فمينفعش يبقى نفس الصنف ده.");
        }
        await tx.query(
          `UPDATE import_rows SET state = $2, match_id = $3, snapshot = $4, candidates = '[]', issues = $5, decision = NULL, decided_by = NULL, decided_at = NULL WHERE id = $1`,
          [row.id, changes.length ? "existing" : "unchanged", c.id, JSON.stringify(snap), JSON.stringify(notes)],
        );
      }
      n = 1;
    }
  }
  await audit(tx, ctx, "import.review", "import_batch", b.id, { action: a.action, rows: n });
  return n;
}

// ---------------------------------------------------------------- import (commit)

class RowRefused extends Error {
  constructor(readonly state: RowState, readonly issue: Issue, readonly extra: { matchId?: string | null; candidates?: Candidate[]; snapshot?: Snapshot | null } = {}) { super(issue.ar); }
}
const changed = (ar: string): Issue => ({ field: null, code: "changed_since_review", ar });

/** A fresh index limited to what this chunk needs is not worth the complexity: the whole index is read once per chunk, under the identity locks. */
async function applyRow(tx: Tx, ctx: Ctx, b: ReadyBatch, row: StoredRow, ix: Index): Promise<{ state: RowState; resultId: string | null }> {
  if (row.decision === "skip") return { state: "skipped", resultId: null };
  const data = row.data!;
  const reason = `استيراد من ملف «${b.file_name}» سطر ${row.row_no}`;
  if (row.decision === "create") {
    const said = row.snapshot as { notThese?: string[]; rows?: number[] } | null;
    const notThese = new Set(said?.notThese ?? []);
    if (said?.rows?.length) {
      // «Different from row N of this file»: the record imported from row N is not a match either.
      const made = await tx.query<{ result_id: string }>("SELECT result_id FROM import_rows WHERE batch_id = $1 AND row_no = ANY ($2) AND result_id IS NOT NULL", [b.id, said.rows]);
      for (const m of made.rows) notThese.add(m.result_id);
    }
    const fresh = classify(b.kind, data, ix, notThese);
    if (fresh.state !== "new") {
      throw new RowRefused(fresh.state, changed("من وقت المراجعة اتضاف أو اتغيّر سجل شبه السطر ده. راجعه تاني."), { matchId: fresh.matchId, candidates: fresh.candidates, snapshot: fresh.snapshot });
    }
    let id: string;
    if (b.kind === "items") {
      const d = data as ItemData;
      id = await createItem(tx, ctx, {
        name: d.name, sku: d.sku ?? undefined, unit: d.unit ?? "قطعة", kind: d.kind ?? "stock",
        salePrice: d.salePrice ?? 0, taxBp: ix.vatRegistered ? d.taxBp ?? 0 : 0, refCost: d.refCost,
      });
      for (const bc of d.barcodes) {
        await tx.query("INSERT INTO item_barcodes (org_id, item_id, barcode, unit, created_by, import_row_id) VALUES ($1, $2, $3, $4, $5, $6)",
          [ctx.orgId, id, bc.code, bc.unit ?? d.unit ?? "قطعة", ctx.userId, row.id]);
      }
    } else if (b.kind === "customers") {
      const d = data as CustomerData;
      id = await createCustomer(tx, ctx, { name: d.name, phone: d.phone, email: d.email });
    } else {
      const d = data as SupplierData;
      id = await createSupplier(tx, ctx, { name: d.name, phone: d.phone ?? undefined, taxId: d.taxId ?? undefined });
    }
    await audit(tx, ctx, "import.row.create", b.kind === "items" ? "item" : b.kind === "customers" ? "customer" : "supplier", id, { batchId: b.id, rowNo: row.row_no });
    return { state: "imported", resultId: id };
  }
  // update: the record must still be exactly what was reviewed, and the codes still its own.
  const id = row.match_id!;
  const now = snapshotOf(b.kind, ix, id);
  if (!now || (b.kind === "items" && !ix.items.get(id)!.is_active) || (b.kind === "suppliers" && ix.contacts.get(id)?.is_active === false)) {
    throw new RowRefused("conflict", changed("السجل اللي كان هيتحدّث اتوقف أو مابقاش موجود من وقت المراجعة."));
  }
  // Compared field by field, whatever order the stored JSON keeps its keys in.
  if (requestHash(now) !== requestHash(row.snapshot)) {
    throw new RowRefused("existing", changed("السجل اتغيّر من وقت ما راجعته. راجع الفروق الجديدة واختار تاني."), { matchId: id, snapshot: now });
  }
  if (b.kind === "items") {
    const d = data as ItemData;
    if (codesOfRow(d).some((x) => [...codeOwners(ix, x)].some((o) => o !== id))) throw new RowRefused("conflict", changed("كود أو باركود في السطر ده بقى بتاع صنف تاني."));
  }
  const { changes } = changesOf(b.kind, now, data, ix.vatRegistered);
  if (b.kind === "items") {
    const it = ix.items.get(id)!;
    await tx.query("SELECT 1 FROM items WHERE id = $1 FOR UPDATE", [id]);
    for (const c of changes) {
      if (c.field === "salePrice") await changeItemPrice(tx, ctx, { itemId: id, newPrice: c.to as number, reason });
    }
    const name = changes.find((c) => c.field === "name")?.to as string | undefined;
    const refCost = changes.find((c) => c.field === "refCost")?.to as number | undefined;
    const taxBp = changes.find((c) => c.field === "taxBp")?.to as number | undefined;
    if (name !== undefined || refCost !== undefined || taxBp !== undefined) {
      await tx.query("UPDATE items SET name = coalesce($2, name), ref_cost = coalesce($3, ref_cost), tax_bp = coalesce($4, tax_bp) WHERE id = $1", [id, name ?? null, refCost ?? null, taxBp ?? null]);
    }
    for (const bc of (data as ItemData).barcodes) {
      if (ix.byBarcode.get(bc.code)?.itemId === id || ix.bySku.get(bc.code) === id) continue; // already this item's code
      await tx.query("INSERT INTO item_barcodes (org_id, item_id, barcode, unit, created_by, import_row_id) VALUES ($1, $2, $3, $4, $5, $6)",
        [ctx.orgId, id, bc.code, bc.unit ?? it.unit, ctx.userId, row.id]);
    }
    await audit(tx, ctx, "item.update", "item", id, { batchId: b.id, rowNo: row.row_no, changes });
  } else {
    const d = data as CustomerData & SupplierData;
    if (b.kind === "customers") {
      await tx.query("SELECT 1 FROM customers WHERE id = $1 FOR UPDATE", [id]);
      await tx.query("UPDATE customers SET name = $2, phone = coalesce($3, phone), email = coalesce($4, email) WHERE id = $1", [id, d.name, d.phone, d.email]);
    } else {
      await tx.query("SELECT 1 FROM suppliers WHERE id = $1 FOR UPDATE", [id]);
      await tx.query("UPDATE suppliers SET name = $2, phone = coalesce($3, phone), tax_id = coalesce($4, tax_id) WHERE id = $1", [id, d.name, d.phone, d.taxId]);
    }
    await audit(tx, ctx, `${b.kind === "customers" ? "customer" : "supplier"}.update`, b.kind === "customers" ? "customer" : "supplier", id, { batchId: b.id, rowNo: row.row_no, changes });
  }
  return { state: "updated", resultId: id };
}

/**
 * Applies up to CHUNK approved rows of the batch, in this one short transaction. Call again until
 * `remaining` is 0. A row is applied whole or not at all; a row that is no longer what was reviewed goes
 * back to review with the reason. A row with an outcome is never applied again (the database refuses).
 */
export async function importChunk(tx: Tx, ctx: Ctx, batchId: string): Promise<{ done: number; remaining: number; refused: number }> {
  await authorize(tx, ctx);
  const b = ready(await ownBatch(tx, ctx, batchId, true));
  requireWrite(ctx, b.kind);
  if (b.status !== "checked") throw new AppError(409, "import_not_checked", "افحص الملف الأول.");
  const rows = (await tx.query<StoredRow>(
    `SELECT id, row_no, data, state, issues, match_id, candidates, snapshot, decision FROM import_rows
      WHERE batch_id = $1 AND done_at IS NULL AND decision IN ('create', 'update', 'skip') ORDER BY row_no LIMIT $2`, [b.id, CHUNK])).rows;
  if (!rows.length) return { done: 0, remaining: 0, refused: 0 };
  if (!b.started_at) await tx.query("UPDATE import_batches SET started_at = now() WHERE id = $1", [b.id]);
  // Every identity this chunk may create or change, locked in ascending order before any is used.
  // A record to be updated is locked through its own key too, so two imports updating the same records
  // in different row orders never wait on each other's row locks (deadlock).
  const keys = [...new Set(rows.filter((r) => r.decision !== "skip" && r.data).flatMap((r) => {
    const k = rowKeys(b.kind, r.data!);
    return [...k.codes, ...k.soft, ...(r.decision === "update" && r.match_id ? [`rec:${r.match_id}`] : [])];
  }))].sort();
  for (const k of keys) await lockKey(tx, "import_identity", `${b.kind}:${k}`);
  // Read after the locks: what the company has NOW, not what it had at review.
  const ix = await loadIndex(tx, b.kind);
  let done = 0, refused = 0;
  for (const row of rows) {
    await tx.query("SAVEPOINT import_row");
    try {
      const r = await applyRow(tx, ctx, b, row, ix);
      await tx.query("UPDATE import_rows SET state = $2, result_id = $3, done_at = now() WHERE id = $1", [row.id, r.state, r.resultId]);
      await tx.query("RELEASE SAVEPOINT import_row");
      done++;
      if (r.resultId) await refreshOne(tx, ix, r.resultId); // later rows of the chunk see this one
    } catch (e) {
      await tx.query("ROLLBACK TO SAVEPOINT import_row");
      let refusal: RowRefused;
      if (e instanceof RowRefused) refusal = e;
      else if ((e as { code?: string }).code === "23505") refusal = new RowRefused("conflict", changed("كود أو باركود في السطر ده اتسجّل لصنف تاني في نفس اللحظة."));
      else if (e instanceof AppError) refusal = new RowRefused(row.state, { field: null, code: e.code, ar: e.message });
      else throw e;
      await tx.query(
        `UPDATE import_rows SET state = $2, issues = issues || $3::jsonb, decision = NULL, decided_by = NULL, decided_at = NULL,
                match_id = coalesce($4, match_id), candidates = coalesce($5, candidates), snapshot = coalesce($6, snapshot) WHERE id = $1`,
        [row.id, refusal.state, JSON.stringify([refusal.issue]), refusal.extra.matchId ?? null,
          refusal.extra.candidates ? JSON.stringify(refusal.extra.candidates) : null, refusal.extra.snapshot ? JSON.stringify(refusal.extra.snapshot) : null],
      );
      refused++;
    }
  }
  const left = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM import_rows WHERE batch_id = $1 AND done_at IS NULL AND decision IN ('create', 'update', 'skip')", [b.id]);
  await audit(tx, ctx, "import.chunk", "import_batch", b.id, { done, refused });
  return { done, remaining: left.rows[0]!.n, refused };
}

// ---------------------------------------------------------------- reading

export interface BatchSummary {
  id: string; kind: ImportKind | null; suggestedKind: ImportKind | null; kindConfirmed: boolean; fileName: string; format: string; sheet: string | null; encoding: string | null; rowCount: number; status: string;
  createdAt: string; checkedAt: string | null; startedAt: string | null; counts: Record<string, number>; decided: Record<string, number>;
  /** Rows decided (create, update, skip) and not applied yet. */
  toRun: number;
}

async function countsOf(tx: Tx, batchId: string): Promise<{ counts: Record<string, number>; decided: Record<string, number>; toRun: number }> {
  const r = await tx.query<{ state: string; decision: string | null; open: boolean; n: number }>(
    "SELECT state, decision, done_at IS NULL AS open, count(*)::int AS n FROM import_rows WHERE batch_id = $1 GROUP BY 1, 2, 3", [batchId]);
  const counts: Record<string, number> = {}, decided: Record<string, number> = {};
  let toRun = 0;
  for (const x of r.rows) {
    counts[x.state] = (counts[x.state] ?? 0) + x.n;
    if (x.decision && x.open) decided[x.decision] = (decided[x.decision] ?? 0) + x.n;
    if (x.open && (x.decision === "create" || x.decision === "update" || x.decision === "skip")) toRun += x.n;
  }
  return { counts, decided, toRun };
}

const summary = (b: BatchRow, c: { counts: Record<string, number>; decided: Record<string, number>; toRun: number }): BatchSummary => ({
  id: b.id, kind: b.kind, suggestedKind: b.suggested_kind, kindConfirmed: b.kind_confirmed, fileName: b.file_name, format: b.file_format, sheet: b.sheet, encoding: b.encoding, rowCount: b.row_count, status: b.status,
  createdAt: b.created_at.toISOString(), checkedAt: b.checked_at?.toISOString() ?? null, startedAt: b.started_at?.toISOString() ?? null, ...c,
});

/** The caller's own batches, newest first. */
export async function myBatches(tx: Tx, ctx: Ctx): Promise<BatchSummary[]> {
  const kinds = importableKinds(ctx);
  if (!kinds.length) requireWrite(ctx, "items");
  const r = await tx.query<BatchRow>(
    `SELECT ${BATCH_COLUMNS} FROM import_batches WHERE created_by = $1 ORDER BY created_at DESC LIMIT 50`, [ctx.userId]);
  // One query at a time: a transaction is one connection.
  const out: BatchSummary[] = [];
  for (const b of r.rows) out.push(summary(b, await countsOf(tx, b.id)));
  return out;
}

export interface RowView {
  id: string; rowNo: number; state: RowState; decision: Decision | null; issues: Issue[]; data: RowData | null;
  cells: string[]; matchName: string | null; changes: Change[]; candidates: { key: string; label: string; candidate: Candidate }[];
}

export interface BatchView extends BatchSummary {
  header: string[]; mapping: Mapping; fields: { key: string; ar: string; required: boolean }[]; ignoredColumns: string[]; vatRegistered: boolean;
  rows: RowView[]; shown: RowState | "decided" | null; total: number;
  /** Kinds this person may import, the signals of each in the column names, and (while choosing) the file options. */
  kinds: ImportKind[]; kindSignals: Record<ImportKind, string[]>; choices: Inspection | null;
}

const nameOfRecord = async (tx: Tx, kind: ImportKind, ids: string[]): Promise<Map<string, string>> => {
  if (!ids.length) return new Map();
  const table = kind === "items" ? "items" : kind === "customers" ? "customers" : "suppliers";
  const extra = kind === "items" ? "coalesce(' — ' || sku, '')" : "coalesce(' — ' || phone, '')";
  const r = await tx.query<{ id: string; label: string }>(`SELECT id, name || ${extra} AS label FROM ${table} WHERE id = ANY ($1)`, [ids]);
  return new Map(r.rows.map((x) => [x.id, x.label]));
};

export async function batchView(tx: Tx, ctx: Ctx, batchId: string, show: RowState | "decided" | null, limit = 200): Promise<BatchView> {
  const b = await ownBatch(tx, ctx, batchId, false);
  requireBatchRight(ctx, b);
  const c = await countsOf(tx, b.id);
  const ix = { vatRegistered: (await vatStatus(tx)) === "registered" };
  const where = show === "decided" ? "AND decision IN ('create', 'update', 'skip') AND done_at IS NULL" : show ? "AND state = $2" : "";
  const rows = show
    ? (await tx.query<StoredRow>(`SELECT id, row_no, cells, data, state, issues, match_id, candidates, snapshot, decision FROM import_rows WHERE batch_id = $1 ${where} ORDER BY row_no LIMIT ${Math.min(limit, 500)}`,
      show === "decided" ? [b.id] : [b.id, show])).rows
    : [];
  const ids = [...new Set(rows.flatMap((r) => [r.match_id, ...r.candidates.filter((x): x is { id: string } => "id" in x).map((x) => x.id)]).filter((x): x is string => !!x))];
  const names = b.kind ? await nameOfRecord(tx, b.kind, ids) : new Map<string, string>();
  const view: RowView[] = rows.map((r) => ({
    id: r.id, rowNo: r.row_no, state: r.state, decision: r.decision, issues: r.issues, data: r.data,
    cells: (r.cells as Cell[]).map((x) => (x ? (x[0] === "f" ? "(معادلة)" : x[1]) : "")),
    matchName: r.match_id ? names.get(r.match_id) ?? null : null,
    changes: b.kind && r.snapshot && r.data && (r.state === "existing" || r.state === "unchanged") ? changesOf(b.kind, r.snapshot, r.data, ix.vatRegistered).changes : [],
    candidates: r.candidates.map((x) => ("id" in x ? { key: x.id, label: names.get(x.id) ?? "سجل موجود", candidate: x } : { key: `row-${x.row}`, label: `السطر ${x.row} في نفس الملف`, candidate: x })),
  }));
  return {
    ...summary(b, c), header: b.header, mapping: b.mapping ?? {}, fields: b.kind ? FIELDS[b.kind].map((f) => ({ key: f.key, ar: f.ar, required: !!f.required })) : [],
    ignoredColumns: wave2Columns(b.header).filter((h) => !Object.values(b.mapping ?? {}).includes(b.header.indexOf(h))), vatRegistered: ix.vatRegistered,
    rows: view, shown: show, total: show === "decided" ? c.toRun : show ? c.counts[show] ?? 0 : 0,
    kinds: importableKinds(ctx), kindSignals: suggestKind(b.header).signals, choices: b.status === "choosing" ? b.choices : null,
  };
}

// ---------------------------------------------------------------- report

const STATE_AR: Record<RowState, string> = {
  pending: "لسه ماتفحصش", invalid: "مرفوض: بيانات مش صحيحة", conflict: "مرفوض: تعارض في الأكواد", new: "جديد (مستني موافقتك)", possible: "متشابه (مستني قرارك)",
  existing: "موجود وفيه فروق (مستني قرارك)", unchanged: "موجود ومفيش فروق", imported: "اتضاف", updated: "اتحدّث", skipped: "اتخطّى",
};
export const ROW_STATE_AR = STATE_AR;

/** A cell for a spreadsheet: quoted, and never read as a formula by Excel (=, +, -, @, tab, CR at the start). */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, "\"\"")}"`;
}

export async function batchReportCsv(tx: Tx, ctx: Ctx, batchId: string): Promise<{ fileName: string; csv: string }> {
  const b = await ownBatch(tx, ctx, batchId, false);
  requireBatchRight(ctx, b);
  const rows = (await tx.query<StoredRow & { result_id: string | null }>(
    "SELECT id, row_no, cells, state, issues, decision, result_id FROM import_rows WHERE batch_id = $1 ORDER BY row_no", [b.id])).rows;
  const lines = [["السطر في الملف", "النتيجة", "القرار", "الملاحظات", ...b.header].map(csvCell).join(",")];
  for (const r of rows) {
    const cells = (r.cells as Cell[]).map((x) => (x ? (x[0] === "f" ? "" : x[1]) : ""));
    lines.push([r.row_no, STATE_AR[r.state], r.decision ?? "", (r.issues as Issue[]).map((i) => i.ar).join(" | "), ...cells].map(csvCell).join(","));
  }
  const base = b.file_name.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 60) || "import";
  return { fileName: `${base}-نتيجة.csv`, csv: "﻿" + lines.join("\r\n") + "\r\n" };
}
