import { orgRoute } from "@/server/kernel/http";
import { invalid } from "@/server/kernel/errors";
import { createBooking, listBookings } from "@/modules/booking/service";

/** GET ?from=ISO&to=ISO */
export const GET = orgRoute(async ({ tx, ctx, req }) => {
  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");
  if (!from || !to || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(to))) {
    throw invalid("from and to are required ISO dates");
  }
  return { bookings: await listBookings(tx, ctx, from, to) };
});
export const POST = orgRoute(async ({ tx, ctx, body }) => ({ id: await createBooking(tx, ctx, body as never) }));
