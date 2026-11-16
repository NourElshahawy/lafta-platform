// Invoices and receipts. A person uploads a photo or PDF, a reader (free and
// local by default, decision D-COST-001) fills in its fields, a person checks
// and corrects them, and only then is an expense recorded. Reading happens
// outside any database transaction, so a slow read never holds locks.
//
// The same file is read once per company: its SHA-256 fingerprint opens the
// earlier document, or reuses an earlier reading by the same reader. Only
// documents in branches the person may open are matched. A document being
// read is marked 'processing', so a second request does not read it again.
// The monthly limit follows decision D-COST-002: one unit for each reading
// the engine completed (even with missing fields), nothing for the same file
// again in this company, typing by hand, or an engine that failed or never
// ran. The units live in ocr_usage; usage() in plans counts them.
import { authorize } from "@/server/kernel/authorize";
import { createHash } from "node:crypto";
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

export type DocStatus = "uploaded" | "processing" | "read" | "failed" | "posted" | "discarded";

/** A reading job older than this is treated as crashed and may run again. */
export const STALE_PROCESSING_MINUTES = 10;
/** Uploads per company per day, to protect the server; separate from the plan's monthly reading limit. */
export const MAX_UPLOADS_PER_DAY = 300;

export const sha256 = (b: Buffer) => createHash("sha256").update(b).digest();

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

export interface Upload { id: string; duplicate: boolean }

/**
 * Keeps an uploaded file. The same bytes uploaded again open the earlier
 * document (when the person may see its branch) instead of making a copy.
 * Uploading never uses the monthly reading limit, so typing the fields by
 * hand always works.
 */
export async function uploadDocument(
  tx: Tx, ctx: Ctx, input: { branchId: string; fileName: string; content: Buffer },
): Promise<Upload> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "expense.record", input.branchId);
  if (input.content.length === 0) throw invalid("the file is empty");
  if (input.content.length > MAX_FILE_BYTES) throw new AppError(413, "too_large", "the file is bigger than 5 MB");
  const type = sniffType(input.content);
  if (!type) throw new AppError(415, "bad_file", "send a photo (JPG, PNG, WEBP) or a PDF");
  const hash = sha256(input.content);
  // One upload of the same bytes at a time, so two at once do not both make a document.
  await tx.query("SELECT pg_advisory_xact_lock(hashtext(app_current_org()::text || 'doc' || $1))", [hash.toString("hex")]);
  const scope = branchesFor(ctx.access, "expense.record");
  const same = await tx.query<{ id: string }>(
    `SELECT id FROM ai_documents WHERE content_sha256 = $1 AND status <> 'discarded' AND ($2::uuid[] IS NULL OR branch_id = ANY($2))
      ORDER BY created_at LIMIT 1`,
    [hash, scope === "*" ? null : scope],
  );
  if (same.rows[0]) {
    await audit(tx, ctx, "document.upload_again", "ai_document", same.rows[0].id, { bytes: input.content.length });
    return { id: same.rows[0].id, duplicate: true };
  }
  const today = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM ai_documents WHERE created_at > now() - interval '1 day'");
  if (today.rows[0]!.n >= MAX_UPLOADS_PER_DAY) throw new AppError(429, "too_many_uploads", "too many files today, try again tomorrow");
  const name = input.fileName.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 200) || "document";
  const r = await tx.query<{ id: string }>(
    `INSERT INTO ai_documents (org_id, branch_id, file_name, media_type, content, content_sha256, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [ctx.orgId, input.branchId, name, type, input.content, hash, ctx.userId],
  );
  await audit(tx, ctx, "document.upload", "ai_document", r.rows[0]!.id, { type, bytes: input.content.length });
  return { id: r.rows[0]!.id, duplicate: false };
}

type Locked = { branch_id: string; status: DocStatus; model: string | null; content_sha256: Buffer; fresh: boolean };

async function lockDoc(tx: Tx, ctx: Ctx, id: string): Promise<Locked> {
  const r = await tx.query<Locked>(
    `SELECT branch_id, status, model, content_sha256,
            coalesce(processing_started_at > now() - make_interval(mins => $2), false) AS fresh
       FROM ai_documents WHERE id = $1 FOR UPDATE`,
    [id, STALE_PROCESSING_MINUTES],
  );
  const d = r.rows[0];
  if (!d) throw notFound("document");
  requirePermission(ctx.access, "expense.record", d.branch_id);
  return d;
}

type Claim =
  | { kind: "done"; status: DocStatus }
  | { kind: "run"; content: Buffer; mediaType: DocumentMediaType; usageId: string };

/**
 * Reads a document and keeps what was found, in three short steps: claim it
 * (no other request reads it meanwhile), read it with no transaction open,
 * save the answer. A failure is saved too, so the person can type the fields.
 *
 * No reading job runs when the document was already read by this reader, is
 * being read now, or the same file was already read in a branch the person
 * may open; those cost nothing and do not count toward the monthly limit.
 */
export async function readDocument(userId: string, orgId: string, id: string, ai: AiProvider): Promise<DocStatus> {
  const claim = await withOrg(userId, orgId, async (tx, ctx): Promise<Claim> => {
    const d = await lockDoc(tx, ctx, id);
    if (d.status === "posted" || d.status === "discarded") throw new AppError(409, "bad_transition", "this document is already done");
    if (d.status === "processing" && d.fresh) return { kind: "done", status: "processing" };
    if (d.status === "read" && d.model === ai.model) return { kind: "done", status: "read" };
    // One claim per file at a time in this company, so two documents with the
    // same bytes read at the same moment are charged once.
    await tx.query("SELECT pg_advisory_xact_lock(hashtext(app_current_org()::text || 'read' || encode($1::bytea, 'hex')))", [d.content_sha256]);
    const scope = branchesFor(ctx.access, "expense.record");
    const scopeArg = scope === "*" ? null : scope;
    const earlier = await tx.query<{ extracted: DocumentReading | null; error: string | null; status: DocStatus; fresh: boolean }>(
      `SELECT extracted, error, status, coalesce(processing_started_at > now() - make_interval(mins => $4), false) AS fresh
         FROM ai_documents
        WHERE content_sha256 = $1 AND id <> $2 AND ($3::uuid[] IS NULL OR branch_id = ANY($3))
          AND ((model = $5 AND extracted IS NOT NULL) OR status = 'processing')
        ORDER BY (extracted IS NOT NULL) DESC, created_at DESC LIMIT 1`,
      [d.content_sha256, id, scopeArg, STALE_PROCESSING_MINUTES, ai.model],
    );
    const e = earlier.rows[0];
    if (e && e.status === "processing" && e.fresh) return { kind: "done", status: d.status };
    if (e && e.status !== "processing") {
      const status: DocStatus = "read";
      await tx.query(
        "UPDATE ai_documents SET status = $2, extracted = $3, error = $4, model = $5, read_at = now(), processing_started_at = NULL WHERE id = $1",
        [id, status, JSON.stringify(e.extracted), e.error, ai.model],
      );
      await audit(tx, ctx, "document.read", "ai_document", id, { status, reused: true });
      return { kind: "done", status };
    }
    // A job left running by a crash gives its reservation back before a new one is made.
    await tx.query("UPDATE ocr_usage SET outcome = 'failed', finished_at = now() WHERE document_id = $1 AND outcome = 'running'", [id]);
    // The same bytes already used a unit in this company (in any branch, by any
    // reader version): this job runs but is not charged. Nothing about that
    // other document is shown to the person.
    const paid = await tx.query(
      `SELECT 1 FROM ocr_usage u JOIN ai_documents x ON x.id = u.document_id
        WHERE x.content_sha256 = $1 AND u.charged
          AND (u.outcome = 'read' OR (u.outcome = 'running' AND u.created_at > now() - make_interval(mins => $2)))
        LIMIT 1`,
      [d.content_sha256, STALE_PROCESSING_MINUTES],
    );
    const charged = paid.rowCount === 0;
    if (charged) await assertWithinPlan(tx, "aiDocs");
    const usageId = (await tx.query<{ id: string }>(
      "INSERT INTO ocr_usage (org_id, document_id, engine, charged) VALUES ($1, $2, $3, $4) RETURNING id",
      [ctx.orgId, id, ai.model, charged])).rows[0]!.id;
    await tx.query("UPDATE ai_documents SET status = 'processing', processing_started_at = now() WHERE id = $1", [id]);
    const f = await tx.query<{ content: Buffer; media_type: DocumentMediaType }>("SELECT content, media_type FROM ai_documents WHERE id = $1", [id]);
    return { kind: "run", content: f.rows[0]!.content, mediaType: f.rows[0]!.media_type, usageId };
  });
  if (claim.kind === "done") return claim.status;

  let reading: DocumentReading | null = null;
  let error: string | null = null;
  let crash: unknown = null;
  try {
    reading = await ai.readDocument(claim.content, claim.mediaType);
    if (!reading.isInvoice) error = "not_invoice";
  } catch (e) {
    if (e instanceof AppError) error = e.code;
    else { error = "reader_crashed"; crash = e; }
  }
  const status = await withOrg(userId, orgId, async (tx, ctx) => {
    const d = await lockDoc(tx, ctx, id);
    if (error === "ocr_unavailable") {
      // No engine ran, so nothing is kept.
      await tx.query("DELETE FROM ocr_usage WHERE id = $1", [claim.usageId]);
    } else {
      // A completed reading uses its unit; a failed engine gives it back. Only a
      // reservation still running is changed, so finishing twice changes nothing.
      await tx.query("UPDATE ocr_usage SET outcome = $2, finished_at = now() WHERE id = $1 AND outcome = 'running'", [claim.usageId, reading ? "read" : "failed"]);
    }
    if (d.status !== "processing") return d.status; // posted or discarded by a person meanwhile
    const next: DocStatus = reading ? "read" : "failed";
    await tx.query(
      "UPDATE ai_documents SET status = $2, extracted = $3, error = $4, model = $5, read_at = now(), processing_started_at = NULL WHERE id = $1",
      [id, next, reading ? JSON.stringify(reading) : null, error, ai.model],
    );
    await audit(tx, ctx, "document.read", "ai_document", id, { status: next, error, engine: ai.model });
    return next;
  });
  if (crash) throw crash;
  return status;
}

export const postDocumentSchema = expenseSchema.omit({ branchId: true });

/** A person checked the fields: records the expense and links it to the document. */
export async function postDocument(tx: Tx, ctx: Ctx, id: string, input: z.input<typeof postDocumentSchema>): Promise<{ expenseId: string; total: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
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
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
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
      ORDER BY (d.status IN ('uploaded', 'processing', 'read', 'failed')) DESC, d.created_at DESC LIMIT $2`,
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
    `SELECT (SELECT count(*)::int FROM ai_documents WHERE status IN ('uploaded', 'processing', 'read') AND ($1::uuid[] IS NULL OR branch_id = ANY($1))) AS review,
            (SELECT count(*)::int FROM ai_documents WHERE status = 'failed' AND ($1::uuid[] IS NULL OR branch_id = ANY($1))) AS failed,
            (SELECT coalesce(sum(total), 0) FROM expenses
              WHERE expense_date >= date_trunc('month', (now() AT TIME ZONE (SELECT timezone FROM organizations WHERE id = app_current_org())))::date
                AND ($1::uuid[] IS NULL OR branch_id = ANY($1))) AS month`,
    [scope === "*" ? null : scope],
  );
  const x = r.rows[0]!;
  return { toReview: x.review, failed: x.failed, monthExpenses: Number(x.month) };
}
