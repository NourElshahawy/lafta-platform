import { orgRoute } from "@/server/kernel/http";
import { createBom, listBoms } from "@/modules/manufacturing/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ boms: await listBoms(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => createBom(tx, ctx, body as never));
