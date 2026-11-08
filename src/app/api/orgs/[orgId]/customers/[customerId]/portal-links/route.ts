import { orgRoute } from "@/server/kernel/http";
import { activePortalLinks, createPortalLink, revokePortalLinks } from "@/modules/portal/service";

type P = { orgId: string; customerId: string };

export const GET = orgRoute<P>(async ({ tx, ctx, params }) => activePortalLinks(tx, ctx, params.customerId));
/** Makes a new link; the secret is in the answer and is never shown again. */
export const POST = orgRoute<P>(async ({ tx, ctx, params, body }) =>
  createPortalLink(tx, ctx, params.customerId, typeof body.days === "number" ? body.days : 30));
/** Stops every link of this customer. */
export const DELETE = orgRoute<P>(async ({ tx, ctx, params }) => ({ revoked: await revokePortalLinks(tx, ctx, params.customerId) }));
