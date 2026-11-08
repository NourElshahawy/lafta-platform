import { orgRoute } from "@/server/kernel/http";
import { issueInvoiceForBooking } from "@/modules/billing/service";

export const POST = orgRoute<{ orgId: string; bookingId: string }>(async ({ tx, ctx, params }) =>
  issueInvoiceForBooking(tx, ctx, params.bookingId),
);
