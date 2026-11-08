import { orgRoute } from "@/server/kernel/http";
import { listOpsAssets, registerAsset } from "@/modules/operations/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ assets: await listOpsAssets(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await registerAsset(tx, ctx, body as never) }));
