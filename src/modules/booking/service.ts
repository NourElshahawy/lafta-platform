// Appointments with a provider (decision O-007, type "appointment with
// staff"). The database refuses two overlapping live bookings for the same
// provider, so double booking is impossible even under concurrent requests.
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchesFor, requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { toMinor } from "@/server/kernel/money";
import { saleTaxRate } from "@/modules/tax/status";

export const bookingSchema = z.object({
  branchId: z.uuid(),
  customerId: z.uuid(),
  serviceId: z.uuid(),
  providerId: z.uuid(),
  startsAt: z.iso.datetime({ offset: true }),
  notes: z.string().max(1000).default(""),
});

export type BookingStatus = "confirmed" | "completed" | "cancelled" | "no_show";

export async function createBooking(tx: Tx, ctx: Ctx, input: z.input<typeof bookingSchema>): Promise<string> {
  const d = bookingSchema.parse(input);
  requirePermission(ctx.access, "booking.manage", d.branchId);

  const p = await tx.query<{ branch_id: string }>("SELECT branch_id FROM providers WHERE id = $1 AND is_active", [d.providerId]);
  if (!p.rows[0]) throw notFound("provider");
  if (p.rows[0].branch_id !== d.branchId) throw invalid("this provider does not work in this branch");

  const s = await tx.query<{ duration_min: number; price: string; tax_bp: number }>(
    "SELECT duration_min, price, tax_bp FROM services WHERE id = $1 AND is_active",
    [d.serviceId],
  );
  const svc = s.rows[0];
  if (!svc) throw notFound("service");

  const r = await tx.query<{ id: string }>(
    `INSERT INTO bookings (org_id, branch_id, customer_id, service_id, provider_id, starts_at, ends_at, price, tax_bp, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $6::timestamptz + make_interval(mins => $7), $8, $9, $10, $11)
     RETURNING id`,
    [ctx.orgId, d.branchId, d.customerId, d.serviceId, d.providerId, d.startsAt, svc.duration_min, svc.price, (await saleTaxRate(tx))(svc.tax_bp), d.notes, ctx.userId],
  );
  const id = r.rows[0]!.id;
  await audit(tx, ctx, "booking.create", "booking", id, { startsAt: d.startsAt, providerId: d.providerId });
  return id;
}

const ALLOWED: Record<BookingStatus, BookingStatus[]> = {
  confirmed: ["completed", "cancelled", "no_show"],
  completed: [],
  cancelled: [],
  no_show: [],
};

export async function setBookingStatus(tx: Tx, ctx: Ctx, bookingId: string, next: BookingStatus): Promise<void> {
  const r = await tx.query<{ status: BookingStatus; branch_id: string }>(
    "SELECT status, branch_id FROM bookings WHERE id = $1 FOR UPDATE",
    [bookingId],
  );
  const b = r.rows[0];
  if (!b) throw notFound("booking");
  requirePermission(ctx.access, "booking.manage", b.branch_id);
  if (!ALLOWED[b.status].includes(next)) {
    throw new AppError(409, "bad_transition", `a ${b.status} booking cannot become ${next}`);
  }
  if (next === "cancelled" || next === "no_show") {
    // An invoice (and its posted entry, and maybe a payment) stands behind this booking. Cancelling it directly
    // would leave the books without the booking they bill. How to settle that is not decided (Q-BOOK-01):
    // nothing is reversed or refunded here, the change is refused and recorded for whoever reviews it.
    const inv = await tx.query<{ number: string }>("SELECT number FROM invoices WHERE booking_id = $1 LIMIT 1", [bookingId]);
    if (inv.rows[0]) {
      throw new AppError(409, "booking_invoiced", `this booking has invoice ${inv.rows[0].number}; it cannot be cancelled before the invoice is settled`);
    }
  }
  await tx.query("UPDATE bookings SET status = $2 WHERE id = $1", [bookingId, next]);
  await audit(tx, ctx, `booking.${next}`, "booking", bookingId);
}

export interface BookingView {
  id: string;
  branchId: string;
  customerName: string;
  serviceName: string;
  providerName: string;
  startsAt: string;
  endsAt: string;
  status: BookingStatus;
  price: number;
  taxBp: number;
  invoice: { id: string; number: string; total: number; paid: number } | null;
}

/** Bookings between two instants, only in branches the member can see. */
export async function listBookings(tx: Tx, ctx: Ctx, from: string, to: string): Promise<BookingView[]> {
  const scope = branchesFor(ctx.access, "booking.view");
  if (scope !== "*" && scope.length === 0) requirePermission(ctx.access, "booking.view");
  const r = await tx.query<{ id: string; branch_id: string; customer: string; service: string; provider: string; starts_at: Date; ends_at: Date; status: BookingStatus; price: string; tax_bp: number; invoice_id: string | null; invoice_number: string | null; invoice_total: string | null; invoice_paid: string | null }>(
    `SELECT b.id, b.branch_id, c.name AS customer, s.name AS service, p.name AS provider,
            b.starts_at, b.ends_at, b.status, b.price, b.tax_bp,
            i.id AS invoice_id, i.number AS invoice_number, i.total AS invoice_total, i.paid AS invoice_paid
       FROM bookings b
       LEFT JOIN invoices i ON i.booking_id = b.id
       JOIN customers c ON c.id = b.customer_id
       JOIN services s ON s.id = b.service_id
       JOIN providers p ON p.id = b.provider_id
      WHERE b.starts_at >= $1 AND b.starts_at < $2
        AND ($3::uuid[] IS NULL OR b.branch_id = ANY($3))
      ORDER BY b.starts_at`,
    [from, to, scope === "*" ? null : scope],
  );
  return r.rows.map((b) => ({
    id: b.id,
    branchId: b.branch_id,
    customerName: b.customer,
    serviceName: b.service,
    providerName: b.provider,
    startsAt: b.starts_at.toISOString(),
    endsAt: b.ends_at.toISOString(),
    status: b.status,
    price: toMinor(b.price),
    taxBp: b.tax_bp,
    invoice: b.invoice_id
      ? { id: b.invoice_id, number: b.invoice_number!, total: toMinor(b.invoice_total), paid: toMinor(b.invoice_paid) }
      : null,
  }));
}
