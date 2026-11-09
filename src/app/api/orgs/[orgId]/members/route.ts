import { orgRoute, readJson, userRoute } from "@/server/kernel/http";
import { listMembers } from "@/modules/orgs/service";
import { inviteMember } from "@/modules/identity/accounts";

export const GET = orgRoute(async ({ tx, ctx }) => ({ members: await listMembers(tx, ctx) }));

/**
 * Adds a member: { email, name, roleKey, branchId? }. A person without a LAFTA
 * account is "invited" and gets a link that works once for 7 days. While no
 * mail service is approved, the answer carries the link so it can be passed on by hand.
 */
export const POST = userRoute<{ orgId: string }>(async ({ req, user, params }) =>
  inviteMember(user.id, params.orgId, (await readJson(req)) as never));
