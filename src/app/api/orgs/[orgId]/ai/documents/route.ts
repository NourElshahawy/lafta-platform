import { withOrg } from "@/server/kernel/db";
import { invalid } from "@/server/kernel/errors";
import { claudeProvider } from "@/modules/ai/claude";
import { orgAiRoute } from "@/modules/ai/route";
import { getDocument, listDocuments, readDocument, uploadDocument } from "@/modules/ai/documents";

export const GET = orgAiRoute(async ({ user, params }) => ({
  documents: await withOrg(user.id, params.orgId, (tx, ctx) => listDocuments(tx, ctx)),
  aiEnabled: !!process.env.ANTHROPIC_API_KEY,
}));

/** Uploads a photo or PDF as base64 ({ branchId, fileName, contentBase64 }) and reads it with AI when AI is on. */
export const POST = orgAiRoute(async ({ user, params, body }) => {
  const b64 = typeof body.contentBase64 === "string" ? body.contentBase64 : "";
  if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw invalid("contentBase64 must be base64");
  const id = await withOrg(user.id, params.orgId, (tx, ctx) => uploadDocument(tx, ctx, {
    branchId: String(body.branchId ?? ""), fileName: String(body.fileName ?? "document"), content: Buffer.from(b64, "base64"),
  }));
  const ai = claudeProvider();
  if (ai) await readDocument(user.id, params.orgId, id, ai);
  return { document: await withOrg(user.id, params.orgId, (tx, ctx) => getDocument(tx, ctx, id)) };
});
