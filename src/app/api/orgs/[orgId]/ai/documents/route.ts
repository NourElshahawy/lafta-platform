import { withOrg } from "@/server/kernel/db";
import { invalid } from "@/server/kernel/errors";
import { documentReader, readerKind } from "@/modules/ai/providers";
import { orgAiRoute } from "@/modules/ai/route";
import { limitUpload } from "@/server/kernel/rate-limit";
import { getDocument, listDocuments, readDocument, uploadDocument } from "@/modules/ai/documents";

export const GET = orgAiRoute(async ({ user, params }) => ({
  documents: await withOrg(user.id, params.orgId, (tx, ctx) => listDocuments(tx, ctx)),
  reader: await readerKind(),
}));

/**
 * Uploads a photo or PDF as base64 ({ branchId, fileName, contentBase64 }) and reads it when this server
 * has a reader. The same file again returns the earlier document with duplicate: true and is not read again.
 */
export const POST = orgAiRoute(async ({ user, params, body }) => {
  const b64 = typeof body.contentBase64 === "string" ? body.contentBase64 : "";
  if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw invalid("contentBase64 must be base64");
  await limitUpload(params.orgId, user.id);
  const { id, duplicate } = await withOrg(user.id, params.orgId, (tx, ctx) => uploadDocument(tx, ctx, {
    branchId: String(body.branchId ?? ""), fileName: String(body.fileName ?? "document"), content: Buffer.from(b64, "base64"),
  }));
  const ai = await documentReader();
  if (ai && !duplicate) await readDocument(user.id, params.orgId, id, ai);
  return { duplicate, document: await withOrg(user.id, params.orgId, (tx, ctx) => getDocument(tx, ctx, id)) };
});
