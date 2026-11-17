"use server";

// Form actions of the import screens (ERP phase 3, wave 1). The file is read OUTSIDE any database
// transaction (no lock is held while bytes are parsed); the service checks the limits again.
import { redirect } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { limitUpload } from "@/server/kernel/rate-limit";
import { inspectImportFile, readImportFile, IMPORT_LIMITS, type CsvEncoding } from "@/modules/imports/files";
import { checkBatch, confirmFileChoice, createBatch, createPendingBatch, importChunk, pendingFile, reviewRows, setMapping, type Candidate, type ReviewAction } from "@/modules/imports/service";
import { IMPORT_KINDS, type ImportKind, type Mapping } from "@/modules/imports/fields";
import { errorMessage, requireSession } from "../../lib";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (path: string, kind: "ok" | "error", msg: string): never => redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}`);
const isId = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

const KIND_NOTE: Record<ImportKind, string> = { items: "أصناف", customers: "عملاء", suppliers: "موردين" };
const kindNote = (kind: ImportKind | null, suggested: ImportKind | null) =>
  kind ? ` اقترحنا إنه «${KIND_NOTE[kind]}» من أسماء الأعمدة: أكّد النوع أو غيّره في مطابقة الأعمدة.`
    : suggested ? ` الملف شكله «${KIND_NOTE[suggested]}»، ودي مش من صلاحياتك: اختار نوع تقدر تستورده أو اطلب الصلاحية.`
      : " ماقدرناش نعرف من أسماء الأعمدة هو أصناف ولا عملاء ولا موردين: اختار النوع بنفسك.";

/**
 * Uploads a file. It is inspected first (outside any transaction): a file whose encoding is not certain,
 * or a workbook with several sheets holding data, waits for the person's choice with a real preview of
 * each option; any other file is read now. The kind is only SUGGESTED and is confirmed in the mapping step.
 */
export async function uploadImportAction(f: FormData) {
  const { user, org } = await requireSession();
  const file = f.get("file");
  if (!(file instanceof File) || file.size === 0) back("/app/erp/import", "error", "اختار ملف CSV أو Excel (.xlsx).");
  const blob = file as File;
  if (blob.size > IMPORT_LIMITS.fileBytes) back("/app/erp/import", "error", "الملف أكبر من 5 ميجا. قسّمه لأكتر من ملف.");
  const encoding = (["auto", "utf-8", "windows-1256"].includes(text(f, "encoding")) ? text(f, "encoding") : "auto") as CsvEncoding;
  let id = "";
  let note = "";
  try {
    await limitUpload(org.id, user.id);
    const content = Buffer.from(await blob.arrayBuffer());
    const inspection = inspectImportFile(content, encoding);
    if (inspection.needsChoice) {
      ({ id } = await withOrg(user.id, org.id, (tx, ctx) => createPendingBatch(tx, ctx, { fileName: blob.name, content, inspection })));
      note = inspection.format === "xlsx" ? "الملف فيه أكتر من شيت فيه بيانات. اختار الشيت اللي عايز تستورده." : "مش متأكدين من ترميز الملف. بص على أول السطور بكل ترميز واختار اللي الحروف فيه سليمة.";
    } else {
      const parsed = readImportFile(content, { encoding: (inspection.encoding?.chosen as CsvEncoding | undefined) ?? encoding, sheet: inspection.sheets?.chosen ?? null });
      const r = await withOrg(user.id, org.id, (tx, ctx) => createBatch(tx, ctx, { fileName: blob.name, content, parsed }));
      id = r.id;
      note = (r.sameFileAs ? "الملف ده اترفع قبل كده: اللي اتضاف منه هيظهر «موجود» ومش هيتكرر." : `اترفع ${parsed.rows.length.toLocaleString("ar-EG")} سطر.`) + kindNote(r.kind, r.suggested);
      if (inspection.sheets && inspection.sheets.options.length > 1) note += ` اتقرا شيت «${parsed.sheet}» لأنه الوحيد اللي فيه بيانات.`;
    }
  } catch (e) {
    back("/app/erp/import", "error", errorMessage(e));
  }
  back(`/app/erp/import/${id}`, "ok", note);
}

/** The person's choice of encoding or sheet for a kept file: read now with it, the file then dropped. */
export async function chooseFileAction(f: FormData) {
  const { user, org } = await requireSession();
  const id = text(f, "batchId");
  if (!isId(id)) back("/app/erp/import", "error", "مش لاقيين الملف ده.");
  const page = `/app/erp/import/${id}`;
  const enc = text(f, "encoding");
  const sheet = text(f, "sheet");
  let note = "";
  try {
    const kept = await withOrg(user.id, org.id, (tx, ctx) => pendingFile(tx, ctx, id));
    if (kept.choices.format === "csv" && !["utf-8", "windows-1256"].includes(enc)) back(page, "error", "اختار الترميز اللي الحروف فيه سليمة.");
    if (kept.choices.format === "xlsx" && !sheet) back(page, "error", "اختار الشيت.");
    const parsed = readImportFile(kept.content, kept.choices.format === "csv" ? { encoding: enc as CsvEncoding } : { sheet });
    const r = await withOrg(user.id, org.id, (tx, ctx) => confirmFileChoice(tx, ctx, id, { content: kept.content, parsed }));
    note = `اتقرا ${parsed.rows.length.toLocaleString("ar-EG")} سطر.` + kindNote(r.kind, r.suggested);
  } catch (e) {
    if ((e as { digest?: string }).digest?.startsWith("NEXT_REDIRECT")) throw e;
    back(page, "error", errorMessage(e));
  }
  back(page, "ok", note);
}

/** Confirms the kind and the columns, then checks. A changed kind first shows its own fields (nothing checked). */
export async function mapAndCheckAction(f: FormData) {
  const { user, org } = await requireSession();
  const id = text(f, "batchId");
  if (!isId(id)) back("/app/erp/import", "error", "مش لاقيين الملف ده.");
  const kindRaw = text(f, "kind");
  if (!IMPORT_KINDS.includes(kindRaw as ImportKind)) back(`/app/erp/import/${id}`, "error", "اختار نوع البيانات اللي في الملف: أصناف أو عملاء أو موردين.");
  const kind = kindRaw as ImportKind;
  const mapping: Mapping = {};
  for (const [k, v] of f.entries()) {
    if (!k.startsWith("map.") || typeof v !== "string" || v === "") continue;
    const n = Number(v);
    if (Number.isInteger(n)) mapping[k.slice(4)] = n;
  }
  let msg = "";
  try {
    msg = await withOrg(user.id, org.id, async (tx, ctx) => {
      const { kindChanged } = await setMapping(tx, ctx, id, mapping, kind);
      if (kindChanged) return `النوع بقى «${KIND_NOTE[kind]}». راجع مطابقة الأعمدة لخانات النوع ده ودوس «احفظ وافحص».`;
      const counts = await checkBatch(tx, ctx, id);
      return `اتفحص الملف: ${counts.new} جديد، ${counts.existing + counts.unchanged} موجود، ${counts.possible} متشابه، ${counts.invalid + counts.conflict} مرفوض.`;
    });
  } catch (e) {
    back(`/app/erp/import/${id}`, "error", errorMessage(e));
  }
  back(`/app/erp/import/${id}`, "ok", msg);
}

export async function reviewAction(f: FormData) {
  const { user, org } = await requireSession();
  const id = text(f, "batchId");
  const show = text(f, "show");
  const page = `/app/erp/import/${id}${show ? `?show=${encodeURIComponent(show)}` : ""}`;
  if (!isId(id)) back("/app/erp/import", "error", "مش لاقيين الملف ده.");
  const action = text(f, "action");
  const rowIds = f.getAll("rowId").map(String).filter(isId);
  let a: ReviewAction;
  if (action === "createAllNew" || action === "skipAllExisting" || action === "skipAllUnresolved") a = { action };
  else if (action === "create" || action === "update" || action === "skip" || action === "later") a = { action, rowIds };
  else if (action === "different") a = { action, rowId: rowIds[0] ?? "" };
  else if (action === "same") {
    const c = text(f, "candidate");
    const candidate: Candidate = c.startsWith("row:") ? { row: Number(c.slice(4)) } : { id: c.slice(3) };
    a = { action, rowId: rowIds[0] ?? "", candidate };
  } else back(page, "error", "اختار قرار.");
  let n = 0;
  try {
    n = await withOrg(user.id, org.id, (tx, ctx) => reviewRows(tx, ctx, id, a!));
  } catch (e) {
    back(page, "error", errorMessage(e));
  }
  back(page, "ok", `اتسجّل القرار لـ${n.toLocaleString("ar-EG")} سطر.`);
}

/** Applies the decided rows in short transactions (CHUNK rows each) for at most ~20 seconds per request. */
export async function importAction(f: FormData) {
  const { user, org } = await requireSession();
  const id = text(f, "batchId");
  if (!isId(id)) back("/app/erp/import", "error", "مش لاقيين الملف ده.");
  const t0 = Date.now();
  let done = 0, refused = 0, remaining = 0;
  try {
    for (;;) {
      const r = await withOrg(user.id, org.id, (tx, ctx) => importChunk(tx, ctx, id));
      done += r.done; refused += r.refused; remaining = r.remaining;
      if (r.remaining === 0 || r.done + r.refused === 0 || Date.now() - t0 > 20_000) break;
    }
  } catch (e) {
    back(`/app/erp/import/${id}`, "error", `${done ? `اتنفّذ ${done} سطر قبل ما يقف. ` : ""}${errorMessage(e)}`);
  }
  const parts = [`اتنفّذ ${done.toLocaleString("ar-EG")} سطر`];
  if (refused) parts.push(`و${refused.toLocaleString("ar-EG")} سطر رجع للمراجعة لأن البيانات اتغيّرت (السبب مكتوب جنبه)`);
  if (remaining) parts.push(`وفاضل ${remaining.toLocaleString("ar-EG")} سطر: دوس «كمّل التنفيذ»`);
  back(`/app/erp/import/${id}`, refused ? "error" : "ok", parts.join("، ") + ".");
}
