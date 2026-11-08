import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { setBookingStatus } from "@/modules/booking/service";

const schema = z.object({ status: z.enum(["completed", "cancelled", "no_show"]) });

export const POST = orgRoute<{ orgId: string; bookingId: string }>(async ({ tx, ctx, params, body }) => {
  await setBookingStatus(tx, ctx, params.bookingId, schema.parse(body).status);
  return { ok: true };
});
