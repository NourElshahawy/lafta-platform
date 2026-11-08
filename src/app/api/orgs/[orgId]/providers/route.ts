import { orgRoute } from "@/server/kernel/http";
import { createProvider, listProviders } from "@/modules/catalog/service";

export const GET = orgRoute(async ({ tx, req }) => ({
  providers: await listProviders(tx, req.nextUrl.searchParams.get("branchId") ?? undefined),
}));
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createProvider(tx, ctx, body as never) }));
