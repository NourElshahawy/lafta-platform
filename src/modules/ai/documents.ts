// Invoices and receipts read by AI. A person uploads a photo or PDF, the AI
// reads its fields, a person checks and corrects them, and only then is an
// expense recorded. Calling the AI happens outside any database transaction,
// so a slow answer never holds locks.
import { assertWithinPlan } from "@/modules/plans/service";
import { z } from "zod";
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import { branchesFor, requirePermission, requireInAnyBranch } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { recordExpense, expenseSchema } from "@/modules/expenses/service";
import type { AiProvider, DocumentMediaType, DocumentReading } from "./claude";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** The file's real type from its first bytes; the name and the browser's claim are not trusted. */
export function sniffType(b: Buffer): DocumentMediaType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (b.length >= 5 && b.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  return null;
}

export type DocStatus = "uploaded" | "read" | "failed" | "posted" | "discarded";

export interface DocView {
  id: string; branchId: string; branchName: string; fileName: string; mediaType: DocumentMediaType; status: DocStatus;
  reading: DocumentReading | null; error: string | null; model: string | null; createdAt: string; createdBy: string; expenseId: string | null;
}

const COLS = `d.id, d.branch_id, b.name AS branch, d.file_name, d.media_type, d.status, d.extracted, d.error, d.model, d.created_at,
              u.name AS created_by, d.expense_id`;
type Row = {
  id: string; branch_id: string; branch: string; file_name: string; media_type: DocumentMediaType; status: DocStatus;
  extracted: DocumentReading | null; error: string | null; model: string | null; created_at: Date; created_by: string; expense_id: string | null;
};
const view = (x: Row): DocView => ({
  id: x.id, branchId: x.branch_id, branchName: x.branch, fileName: x.file_name, mediaType: x.media_type, status: x.status,
  reading: x.extracted, error: x.error, model: x.model, createdAt: x.created_at.toISOString(), createdBy: x.created_by, expenseId: x.expense_id,
});

export async function uploadDocument(
  tx: Tx, ctx: Ctx, input: { branchId: string; fileName: string; content: Buffer },
): Promise<string> {
  requirePermission(ctx.access, "expense.record", input.branchId);
  if (input.content.length === 0) throw invalid("the file is empty");
  if (input.content.length > MAX_FILE_BYTES) throw new AppError(413, "too_large", "the file is bigger than 5 MB");
  const type = sniffType(input.content);
  if (!type) throw new AppError(415, "bad_file", "send a photo (JPG, PNG, WEBP) or a PDF");
  await assertWithinPlan(tx, "aiDocs");
  const name = input.fileName.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 200) || "document";
  const r = await tx.query<{ id: string }>(
    `INSERT INTO ai_documents (org_id, branch_id, file_name, media_type, content, created_by)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [ctx.orgId, input.branchId, name, type, input.content, ctx.userId],
  );
  await audit(tx, ctx, "document.upload", "ai_document", r.rows[0]!.id, { type, bytes: input.content.length });
  return r.rows[0]!.id;
}

async function lockDoc(tx: Tx, ctx: Ctx, id: string): Promise<{ branch_id: string; status: DocStatus }> {
  const r = await tx.query<{ branch_id: string; status: DocStatus }>("SELECT branch_id, status FROM ai_documents WHERE id = $1 FOR UPDATE", [id]);
  const d = r.rows[0];
  if (!d) throw notFound("document");
  requirePermission(ctx.access, "expense.record", d.branch_id);
  return d;
}

/**
 * Reads a document with the AI and keeps what it found. Three short steps:
 * take the file, ask the AI (no transaction open), save the answer. A failure
 * is saved too, so the person can type the fields by hand.
 */
export async function readDocument(userId: string, orgId: string, id: string, ai: AiProvider): Promise<DocStatus> {
  const file = await withOrg(userId, orgId, async (tx, ctx) => {
    const d = await lockDoc(tx, ctx, id);
    if (d.status === "posted" || d.status === "discarded") throw new AppError(409, "bad_transition", "this document is already done");
    const r = await tx.query<{ content: Buffer; media_type: DocumentMediaType }>("SELECT content, media_type FROM ai_documents WHERE id = $1", [id]);
    return r.rows[0]!;
  });
  let reading: DocumentReading | null = null;
  let error: string | null = null;
  try {
    reading = await ai.readDocument(file.content, file.media_type);
    if (!reading.isInvoice) error = "not_invoice";
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    error = e.code;
  }
  return withOrg(userId, orgId, async (tx, ctx) => {
    const d = await lockDoc(tx, ctx, id);
    if (d.status === "posted" || d.status === "discarded") return d.status;
    const status: DocStatus = reading ? "read" : "failed";
    await tx.query(
      "UPDATE ai_documents SET status = $2, extracted = $3, error = $4, model = $5, read_at = now() WHERE id = $1",
      [id, status, reading ? JSON.stringify(reading) : null, error, ai.model],
    );
    await audit(tx, ctx, "document.read", "ai_document", id, { status, error });
    return status;
  });
}

export const postDocumentSchema = expenseSchema.omit({ branchId: true });

/** A person checked the fields: records the expense and links it to the document. */
export async function postDocument(tx: Tx, ctx: Ctx, id: string, input: z.input<typeof postDocumentSchema>): Promise<{ expenseId: string; total: number }> {
  const d = await lockDoc(tx, ctx, id);
  if (d.status === "posted" || d.status === "discarded") throw new AppError(409, "bad_transition", "this document is already done");
  const e = await recordExpense(tx, ctx, { ...postDocumentSchema.parse(input), branchId: d.branch_id });
  await tx.query(
    "UPDATE ai_documents SET status = 'posted', expense_id = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1",
    [id, e.id, ctx.userId],
  );
  await audit(tx, ctx, "document.post", "ai_document", id, { expenseId: e.id, total: e.total });
  return { expenseId: e.id, total: e.total };
}

export async function discardDocument(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  const d = await lockDoc(tx, ctx, id);
  if (d.status === "posted" || d.status === "discarded") throw new AppError(409, "bad_transition", "this document is already done");
  await tx.query("UPDATE ai_documents SET status = 'discarded', reviewed_by = $2, reviewed_at = now() WHERE id = $1", [id, ctx.userId]);
  await audit(tx, ctx, "document.discard", "ai_document", id, {});
}

export async function listDocuments(tx: Tx, ctx: Ctx, limit = 50): Promise<DocView[]> {
  requireInAnyBranch(ctx.access, "expense.record");
  const scope = branchesFor(ctx.access, "expense.record");
  const r = await tx.query<Row>(
    `SELECT ${COLS} FROM ai_documents d JOIN branches b ON b.id = d.branch_id JOIN users u ON u.id = d.created_by
      WHERE $1::uuid[] IS NULL OR d.branch_id = ANY($1)
      ORDER BY (d.status IN ('uploaded', 'read', 'failed')) DESC, d.created_at DESC LIMIT $2`,
    [scope === "*" ? null : scope, limit],
  );
  return r.rows.map(view);
}

export async function getDocument(tx: Tx, ctx: Ctx, id: string): Promise<DocView> {
  const r = await tx.query<Row>(
    `SELECT ${COLS} FROM ai_documents d JOIN branches b ON b.id = d.branch_id JOIN users u ON u.id = d.created_by WHERE d.id = $1`,
    [id],
  );
  const d = r.rows[0];
  if (!d) throw notFound("document");
  requirePermission(ctx.access, "expense.record", d.branch_id);
  return view(d);
}

/** The uploaded file, for showing it next to the fields. */
export async function documentFile(tx: Tx, ctx: Ctx, id: string): Promise<{ content: Buffer; mediaType: DocumentMediaType }> {
  const r = await tx.query<{ branch_id: string; content: Buffer; media_type: DocumentMediaType }>(
    "SELECT branch_id, content, media_type FROM ai_documents WHERE id = $1", [id],
  );
  const d = r.rows[0];
  if (!d) throw notFound("document");
  requirePermission(ctx.access, "expense.record", d.branch_id);
  return { content: d.content, mediaType: d.media_type };
}

export interface DocSummary { toReview: number; failed: number; monthExpenses: number }

export async function documentSummary(tx: Tx, ctx: Ctx): Promise<DocSummary> {
  requireInAnyBranch(ctx.access, "expense.record");
  const scope = branchesFor(ctx.access, "expense.record");
  const r = await tx.query<{ review: number; failed: number; month: string }>(
    `SELECT (SELECT count(*)::int FROM ai_documents WHERE status IN ('uploaded', 'read') AND ($1::uuid[] IS NULL OR branch_id = ANY($1))) AS review,
            (SELECT count(*)::int FROM ai_documents WHERE status = 'failed' AND ($1::uuid[] IS NULL OR branch_id = ANY($1))) AS failed,
            (SELECT coalesce(sum(total), 0) FROM expenses
              WHERE expense_date >= date_trunc('month', (now() AT TIME ZONE (SELECT timezone FROM organizations WHERE id = app_current_org())))::date
                AND ($1::uuid[] IS NULL OR branch_id = ANY($1))) AS month`,
    [scope === "*" ? null : scope],
  );
  const x = r.rows[0]!;
  return { toReview: x.review, failed: x.failed, monthExpenses: Number(x.month) };
}
