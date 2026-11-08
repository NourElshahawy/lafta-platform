import { orgRoute } from "@/server/kernel/http";
import { getOrganization } from "@/modules/orgs/service";

export const GET = orgRoute(async ({ tx }) => getOrganization(tx));
