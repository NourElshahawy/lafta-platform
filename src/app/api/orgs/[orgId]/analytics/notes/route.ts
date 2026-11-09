import { AppError } from "@/server/kernel/errors";
import { claudeProvider } from "@/modules/ai/claude";
import { orgAiRoute } from "@/modules/ai/route";
import { writeNote } from "@/modules/analytics/service";

/** Asks the AI for a short Arabic summary of the last six months and keeps it. */
export const POST = orgAiRoute(async ({ user, params }) => {
  const ai = claudeProvider();
  if (!ai) throw new AppError(503, "ai_unavailable", "AI is not set up on this server");
  return { note: await writeNote(user.id, params.orgId, ai) };
});
