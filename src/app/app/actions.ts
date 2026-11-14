"use server";

// Form actions for the /app screens. Each one runs the same service code the
// API uses, inside withOrg(), then sends the person back to the page with a
// short Arabic message.
import { AppError } from "@/server/kernel/errors";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import { localDate } from "@/server/kernel/time";
import { createCustomer, createProvider, createService, setCustomerDiscount } from "@/modules/catalog/service";
import { createBooking, setBookingStatus, type BookingStatus } from "@/modules/booking/service";
import { issueInvoiceForBooking, recordPayment } from "@/modules/billing/service";
import { getOrganization } from "@/modules/orgs/service";
import { errorMessage, formNumber, ORG_COOKIE, poundsToPiasters, requireSession, zonedToIso } from "./lib";
import { BRANCH_COOKIE, visibleBranches } from "./shell/context";
import { onboardingCookie } from "@/modules/dashboard/onboarding";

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
      durationMin: formNumber(text(f, "durationMin"), NaN),
      price: poundsToPiasters(f.get("price")),
      taxBp: Math.round(formNumber(text(f, "taxPercent"), 14) * 100),
    }),
  );
}

export async function addProvider(f: FormData) {
  await run("/app/setup", "اتضاف مقدّم الخدمة.", (tx, ctx) =>
    createProvider(tx, ctx, { name: text(f, "name"), branchId: text(f, "branchId") }),
  );
}

/** A customer's fixed discount, typed as a percent («5» or «٧٫٥»); empty or 0 removes it. */
export async function customerDiscountAction(f: FormData) {
  await run("/app/customers", "اتحفظ خصم العميل. هيتطبّق على مبيعاته الجاية في الكاشير.", (tx, ctx) => {
    const percent = formNumber(text(f, "percent"), 0);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new AppError(400, "invalid", "نسبة الخصم من 0 لـ 100");
    return setCustomerDiscount(tx, ctx, text(f, "customerId"), Math.round(percent * 100));
  });
}

export async function addCustomer(f: FormData) {
  const back = { bookings: "/app/bookings", customers: "/app/customers" }[text(f, "back")] ?? "/app/setup";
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
  const jar = await cookies();
  jar.set(ORG_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  jar.delete(BRANCH_COOKIE); // a branch belongs to one company
  redirect("/app");
}

/**
 * Closes the first-run guide for this company, for good, in this browser. It changes no
 * company data and no access: the guide is only a set of links.
 */
export async function dismissOnboarding() {
  const { org } = await requireSession();
  (await cookies()).set(onboardingCookie(org.id), "off", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  redirect("/app?ok=" + encodeURIComponent("قفلنا خطوات البداية. كل الشاشات موجودة في القائمة."));
}

/** The branch the person looks at ("" = all branches they may see). Only a branch they may see is kept. */
export async function switchBranch(f: FormData) {
  const { user, org } = await requireSession();
  const id = text(f, "branchId");
  const back = text(f, "back").startsWith("/app") ? text(f, "back") : "/app";
  const jar = await cookies();
  if (!id) {
    jar.delete(BRANCH_COOKIE);
    redirect(back);
  }
  const ok = await withOrg(user.id, org.id, async (tx, ctx) => (await visibleBranches(tx, ctx.access)).branches.some((b) => b.id === id));
  if (!ok) redirect("/app?error=" + encodeURIComponent("مالكش صلاحية على الفرع ده."));
  jar.set(BRANCH_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 90 });
  redirect(back);
}
