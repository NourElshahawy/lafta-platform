import { z } from "zod";
import { isUuid, withOrg } from "@/server/kernel/db";
import { notFound } from "@/server/kernel/errors";
import { readJson, userRoute } from "@/server/kernel/http";
import { resendInvitation, revokeInvitation } from "@/modules/identity/accounts";

const schema = z.object({ action: z.enum(["resend", "revoke"]) });

/** { action: "resend" } makes a new link (the old one stops working); { action: "revoke" } cancels it. */
export const POST = userRoute<{ orgId: string; membershipId: string }>(async ({ req, user, params }) => {
  const { action } = schema.parse(await readJson(req));
  if (!isUuid(params.membershipId)) throw notFound("membership");
  if (action === "resend") return resendInvitation(user.id, params.orgId, params.membershipId);
  await withOrg(user.id, params.orgId, (tx, ctx) => revokeInvitation(tx, ctx, params.membershipId));
  return { ok: true };
});
