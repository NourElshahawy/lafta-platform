import { orgAiRoute } from "@/modules/ai/route";
import { notFound } from "@/server/kernel/errors";
import { verifyIntegration } from "@/modules/integrations/service";

/** Checks the saved credentials with the service. The outside call holds no database transaction. */
export const POST = orgAiRoute<{ orgId: string; provider: string }>(async ({ user, params }) => {
  if (params.provider !== "whatsapp" && params.provider !== "paymob") throw notFound("integration");
  return { status: await verifyIntegration(user.id, params.orgId, params.provider) };
});
