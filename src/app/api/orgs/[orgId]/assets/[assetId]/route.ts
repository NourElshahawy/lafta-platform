import { orgRoute } from "@/server/kernel/http";
import { disposeAsset } from "@/modules/assets/service";

/** Disposes of the asset. */
export const POST = orgRoute<{ orgId: string; assetId: string }>(async ({ tx, ctx, params }) => {
  await disposeAsset(tx, ctx, params.assetId);
  return { ok: true };
});
