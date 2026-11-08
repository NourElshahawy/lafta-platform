import { orgRoute } from "@/server/kernel/http";
import { createBranch, listBranches } from "@/modules/orgs/service";

export const GET = orgRoute(async ({ tx }) => ({ branches: await listBranches(tx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createBranch(tx, ctx, body as never) }));
