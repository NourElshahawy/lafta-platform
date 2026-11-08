import { orgRoute } from "@/server/kernel/http";
import { createAsset, listAssets } from "@/modules/assets/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ assets: await listAssets(tx, ctx) }));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createAsset(tx, ctx, body as never) }));
