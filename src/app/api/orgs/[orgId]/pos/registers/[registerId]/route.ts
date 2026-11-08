import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { openSession } from "@/modules/pos/service";

const schema = z.object({ openingCash: z.number().int().nonnegative() });

/** Opens a session on this register. */
export const POST = orgRoute<{ orgId: string; registerId: string }>(async ({ tx, ctx, params, body }) => ({
  sessionId: await openSession(tx, ctx, params.registerId, schema.parse(body).openingCash),
}));
