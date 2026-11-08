import { withNewOrg } from "@/server/kernel/db";
import { readJson, userRoute } from "@/server/kernel/http";
import { createOrganization, newOrgId } from "@/modules/orgs/service";

/** Another organization for the signed-in user (e.g. a second brand). */
export const POST = userRoute(async ({ req, user }) => {
  const body = await readJson(req);
  const orgId = newOrgId();
  return withNewOrg(user.id, orgId, (tx) => createOrganization(tx, user.id, orgId, body as never));
});
