"use server";

// Form actions for analytics and for invoices read by AI.
import { redirect } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { AppError } from "@/server/kernel/errors";
import { documentReader, paidNoteWriter } from "@/modules/ai/providers";
import { limitUpload } from "@/server/kernel/rate-limit";
import { discardDocument, postDocument, readDocument, uploadDocument, MAX_FILE_BYTES } from "@/modules/ai/documents";
import { recordExpense } from "@/modules/expenses/service";
import { writeNote } from "@/modules/analytics/service";
import { errorMessage, poundsToPiasters, requireSession } from "../lib";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const go = (path: string, kind: "ok" | "error", msg: string): never => redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}`);

export async function writeNoteAction() {
  const { user, org } = await requireSession();
  let back = "/app/analytics?ok=" + encodeURIComponent("الملخص اتكتب.");
  try {
    await writeNote(user.id, org.id, paidNoteWriter());
  } catch (e) {
    back = "/app/analytics?error=" + encodeURIComponent(errorMessage(e));
  }
  redirect(back);
}

/** Uploads a photo or PDF and, when this server has a reader, reads it right away. */
export async function uploadDocumentAction(f: FormData) {
  const { user, org } = await requireSession();
  const file = f.get("file");
  if (!(file instanceof File) || file.size === 0) go("/app/analytics/documents", "error", "اختار صورة الفاتورة أو ملف PDF.");
  const blob = file as File;
  if (blob.size > MAX_FILE_BYTES) go("/app/analytics/documents", "error", "الملف أكبر من 5 ميجا. صوّره بجودة أقل.");
  let id = "";
  let duplicate = false;
  try {
    await limitUpload(org.id, user.id);
    const content = Buffer.from(await blob.arrayBuffer());
    ({ id, duplicate } = await withOrg(user.id, org.id, (tx, ctx) => uploadDocument(tx, ctx, { branchId: text(f, "branchId"), fileName: blob.name, content })));
  } catch (e) {
    go("/app/analytics/documents", "error", errorMessage(e));
  }
  const ai = await documentReader();
  let note = duplicate ? "?ok=" + encodeURIComponent("الملف ده اترفع قبل كده، فتحنالك نفس الفاتورة من غير ما نقراها تاني.") : "";
  if (ai && !duplicate) {
    try {
      await readDocument(user.id, org.id, id, ai);
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      note = "?error=" + encodeURIComponent(errorMessage(e));
    }
  }
  redirect(`/app/analytics/documents/${id}${note}`);
}

export async function rereadDocumentAction(f: FormData) {
  const { user, org } = await requireSession();
  const id = text(f, "docId");
  const ai = await documentReader();
  const back = `/app/analytics/documents/${id}`;
  if (!ai) go(back, "error", "مفيش برنامج قراءة متسطّب على السيرفر. اكتب البيانات بإيدك.");
  try {
    await readDocument(user.id, org.id, id, ai!);
  } catch (e) {
    go(back, "error", errorMessage(e));
  }
  redirect(back);
}

export async function postDocumentAction(f: FormData) {
  const { user, org } = await requireSession();
  const id = text(f, "docId");
  let target = "";
  try {
    const r = await withOrg(user.id, org.id, (tx, ctx) => postDocument(tx, ctx, id, {
      date: text(f, "date"), supplierName: text(f, "supplierName"), supplierRef: text(f, "supplierRef"), accountCode: text(f, "accountCode"),
      description: text(f, "description"), subtotal: poundsToPiasters(text(f, "subtotal")), tax: poundsToPiasters(text(f, "tax") || "0"),
      paidFrom: text(f, "paidFrom") === "bank" ? "bank" : "cash",
    }));
    target = `/app/analytics/documents?ok=${encodeURIComponent(`اتسجّل المصروف (${(r.total / 100).toLocaleString("ar-EG")} جنيه) واتقيّد في الحسابات.`)}`;
  } catch (e) {
    target = `/app/analytics/documents/${id}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

export async function discardDocumentAction(f: FormData) {
  const { user, org } = await requireSession();
  const id = text(f, "docId");
  let target = `/app/analytics/documents?ok=${encodeURIComponent("الملف اتشال من القائمة.")}`;
  try {
    await withOrg(user.id, org.id, (tx, ctx) => discardDocument(tx, ctx, id));
  } catch (e) {
    target = `/app/analytics/documents/${id}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

export async function recordExpenseAction(f: FormData) {
  const { user, org } = await requireSession();
  let target = `/app/analytics/documents?ok=${encodeURIComponent("اتسجّل المصروف واتقيّد في الحسابات.")}`;
  try {
    await withOrg(user.id, org.id, (tx, ctx) => recordExpense(tx, ctx, {
      branchId: text(f, "branchId"), date: text(f, "date"), supplierName: text(f, "supplierName"), supplierRef: text(f, "supplierRef"),
      accountCode: text(f, "accountCode"), description: text(f, "description"), subtotal: poundsToPiasters(text(f, "subtotal")),
      tax: poundsToPiasters(text(f, "tax") || "0"), paidFrom: text(f, "paidFrom") === "bank" ? "bank" : "cash",
      overdrawReason: text(f, "overdrawReason") || undefined, idempotencyKey: text(f, "formKey") || undefined,
    }));
  } catch (e) {
    target = `/app/analytics/documents?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}
