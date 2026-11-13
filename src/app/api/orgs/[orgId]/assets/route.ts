import { orgRoute } from "@/server/kernel/http";
import { createAsset, listAssets } from "@/modules/assets/service";

export const GET = orgRoute(async ({ tx, ctx }) => ({ assets: await listAssets(tx, ctx) }));
/** Buys an asset. An `Idempotency-Key` header (or `idempotencyKey`) makes a retry return the first asset. */
export const POST = orgRoute(async ({ tx, ctx, body, req }) => ({ id: await createAsset(tx, ctx, { ...(body as object), idempotencyKey: req.headers.get("idempotency-key") ?? (body as { idempotencyKey?: string }).idempotencyKey } as never) }));
