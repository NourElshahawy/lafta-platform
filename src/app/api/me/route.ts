import { withUser } from "@/server/kernel/db";
import { userRoute } from "@/server/kernel/http";
import { listMyOrganizations } from "@/modules/orgs/service";

export const GET = userRoute(async ({ user }) => ({
  user,
  organizations: await withUser(user.id, (tx) => listMyOrganizations(tx, user.id)),
}));
