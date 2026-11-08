import { orgRoute } from "@/server/kernel/http";
import { addMember, listMembers } from "@/modules/orgs/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ members: await listMembers(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ membershipId: await addMember(tx, ctx, body as never) }));
