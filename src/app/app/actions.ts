"use server";

// Form actions for the /app screens. Each one runs the same service code the
// API uses, inside withOrg(), then sends the person back to the page with a
// short Arabic message.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import { localDate } from "@/server/kernel/time";
import { createCustomer, createProvider, createService } from "@/modules/catalog/service";
import { createBooking, setBookingStatus, type BookingStatus } from "@/modules/booking/service";
import { issueInvoiceForBooking, recordPayment } from "@/modules/billing/service";
import { getOrganization } from "@/modules/orgs/service";
import { errorMessage, ORG_COOKIE, poundsToPiasters, requireSession, zonedToIso } from "./lib";

async function run(back: string, okMessage: string, fn: (tx: Tx, ctx: Ctx) => Promise<unknown>): Promise<never> {
  const { user, org } = await requireSession();
  let target: string;
  try {
    await withOrg(user.id, org.id, fn);
    target = `${back}?ok=${encodeURIComponent(okMessage)}`;
  } catch (e) {
    target = `${back}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function addService(f: FormData) {
  await run("/app/setup", "اتضافت الخدمة.", (tx, ctx) =>
    createService(tx, ctx, {
      name: text(f, "name"),
      durationMin: Number(text(f, "durationMin")),
      price: poundsToPiasters(f.get("price")),
      taxBp: Math.round(Number(text(f, "taxPercent") || "14") * 100),
    }),
  );
}

export async function addProvider(f: FormData) {
  await run("/app/setup", "اتضاف مقدّم الخدمة.", (tx, ctx) =>
    createProvider(tx, ctx, { name: text(f, "name"), branchId: text(f, "branchId") }),
  );
}

export async function addCustomer(f: FormData) {
  const back = text(f, "back") === "bookings" ? "/app/bookings" : "/app/setup";
  await run(back, "اتضاف العميل.", (tx, ctx) =>
    createCustomer(tx, ctx, { name: text(f, "name"), phone: text(f, "phone") || null }),
  );
}

export async function addBooking(f: FormData) {
  await run("/app/bookings", "اتعمل الحجز.", async (tx, ctx) => {
    const org = await getOrganization(tx);
    const provider = await tx.query<{ branch_id: string }>("SELECT branch_id FROM providers WHERE id = $1", [
      text(f, "providerId"),
    ]);
    const date = text(f, "date") || localDate(new Date(), org.timezone);
    return createBooking(tx, ctx, {
      branchId: provider.rows[0]?.branch_id ?? "",
      customerId: text(f, "customerId"),
      serviceId: text(f, "serviceId"),
      providerId: text(f, "providerId"),
      startsAt: zonedToIso(date, text(f, "time"), org.timezone),
    });
  });
}

export async function changeBookingStatus(f: FormData) {
  const status = text(f, "status") as BookingStatus;
  const ok = status === "completed" ? "الحجز اتقفل كـ تم." : status === "cancelled" ? "الحجز اتلغى." : "اتسجّل إنه ماحضرش.";
  await run("/app/bookings", ok, (tx, ctx) => setBookingStatus(tx, ctx, text(f, "bookingId"), status));
}

export async function issueInvoice(f: FormData) {
  await run("/app/bookings", "اتعملت الفاتورة واتسجّل القيد.", (tx, ctx) =>
    issueInvoiceForBooking(tx, ctx, text(f, "bookingId")),
  );
}

export async function collectPayment(f: FormData) {
  await run("/app/bookings", "اتسجّل التحصيل.", (tx, ctx) =>
    recordPayment(tx, ctx, {
      invoiceId: text(f, "invoiceId"),
      amount: poundsToPiasters(f.get("amount")),
      method: text(f, "method") as "cash" | "card" | "transfer",
      // One key per rendered form, so a double click does not charge twice.
      idempotencyKey: text(f, "formKey") || undefined,
    }),
  );
}

/** Switches the organization the person works in. Only an organization they are an active member of can be chosen. */
export async function switchOrganization(f: FormData) {
  const { orgs } = await requireSession();
  const id = text(f, "orgId");
  if (!orgs.some((o) => o.id === id)) redirect("/app?error=" + encodeURIComponent("مش عضو في الشركة دي."));
  (await cookies()).set(ORG_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  redirect("/app");
}
