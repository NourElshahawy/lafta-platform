import { paidNoteWriter } from "@/modules/ai/providers";
import { orgAiRoute } from "@/modules/ai/route";
import { writeNote } from "@/modules/analytics/service";

/** Writes a short Arabic summary of the last six months and keeps it (locally, unless a paid AI was approved). */
export const POST = orgAiRoute(async ({ user, params }) => ({ note: await writeNote(user.id, params.orgId, paidNoteWriter()) }));
