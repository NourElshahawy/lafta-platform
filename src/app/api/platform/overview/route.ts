import { withUser } from "@/server/kernel/db";
import { userRoute } from "@/server/kernel/http";
import { platformAudit, platformSnapshot, serviceStates } from "@/modules/platform/service";

/** The platform operator's overview: counts and company metadata only. 401 without a session, 403 for anyone who is not an operator. */
export const GET = userRoute(async ({ user }) =>
  withUser(user.id, async (tx) => ({
    snapshot: await platformSnapshot(tx, "api"),
    services: await serviceStates(tx),
    audit: await platformAudit(tx, 20),
  })));
