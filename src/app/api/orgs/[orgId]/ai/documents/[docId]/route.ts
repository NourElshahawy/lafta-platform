import { withOrg } from "@/server/kernel/db";
import { AppError, invalid } from "@/server/kernel/errors";
import { claudeProvider } from "@/modules/ai/claude";
import { orgAiRoute } from "@/modules/ai/route";
import { discardDocument, getDocument, postDocument, readDocument } from "@/modules/ai/documents";

type P = { orgId: string; docId: string };

export const GET = orgAiRoute<P>(async ({ user, params }) => ({
  document: await withOrg(user.id, params.orgId, (tx, ctx) => getDocument(tx, ctx, params.docId)),
}));

/**
 * { action: "read" } reads it (again) with AI; { action: "post", ...expense fields } records the
 * checked expense; { action: "discard" } drops it.
 */
export const POST = orgAiRoute<P>(async ({ user, params, body }) => {
  const { orgId, docId } = params;
  if (body.action === "read") {
    const ai = claudeProvider();
    if (!ai) throw new AppError(503, "ai_unavailable", "AI is not set up on this server");
    return { status: await readDocument(user.id, orgId, docId, ai) };
  }
  if (body.action === "post") {
    const { action: _a, ...fields } = body;
    return withOrg(user.id, orgId, (tx, ctx) => postDocument(tx, ctx, docId, fields as never));
  }
  if (body.action === "discard") return withOrg(user.id, orgId, (tx, ctx) => discardDocument(tx, ctx, docId));
  throw invalid("action must be read, post or discard");
});
