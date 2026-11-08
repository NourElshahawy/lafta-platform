import { orgRoute } from "@/server/kernel/http";
import { issuePart } from "@/modules/operations/service";

/** Issues the requested part from stock (needs inventory.manage). */
export const POST = orgRoute<{ orgId: string; partId: string }>(async ({ tx, ctx, params }) => issuePart(tx, ctx, params.partId));
