import Link from "next/link";
import { randomUUID } from "node:crypto";
import { withOrg } from "@/server/kernel/db";
import { localDate } from "@/server/kernel/time";
import { getOrganization } from "@/modules/orgs/service";
import { listCustomers, listProviders, listServices } from "@/modules/catalog/service";
import { listBookings, type BookingView } from "@/modules/booking/service";
import { addBooking, addCustomer, changeBookingStatus, collectPayment, issueInvoice } from "../actions";
import { Flash } from "../flash";
import { clock, money, requireSession, zonedToIso } from "../lib";

const STATUS: Record<BookingView["status"], string> = {
  confirmed: "مؤكد",
  completed: "تم",
  cancelled: "ملغي",
  no_show: "ماحضرش",
};

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const data = await withOrg(user.id, org.id, async (tx, ctx) => {
    const o = await getOrganization(tx);
    const today = localDate(new Date(), o.timezone);
    const tomorrow = localDate(new Date(Date.now() + 36 * 3600 * 1000), o.timezone);
    return {
      timezone: o.timezone,
      today,
      services: await listServices(tx),
      providers: await listProviders(tx),
      customers: await listCustomers(tx, ctx),
      bookings: await listBookings(tx, ctx, zonedToIso(today, "00:00", o.timezone), zonedToIso(tomorrow, "00:00", o.timezone)),
    };
  });
  const { timezone, today, services, providers, customers, bookings } = data;
  const now = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: timezone }).format(new Date());

  if (services.length === 0 || providers.length === 0) {
    return (
      <div className="card next-step">
        <p><strong>قبل أول حجز</strong> محتاج خدمة واحدة على الأقل ومقدّم خدمة واحد.</p>
        <Link className="button" href="/app/setup">ضيفهم من هنا</Link>
      </div>
    );
  }

  return (
    <>
      <Flash {...flash} />

      <section>
        <h2>حجز جديد</h2>
        {customers.length === 0 ? (
          <form action={addCustomer} className="card inline-form">
            <p className="muted full">ضيف أول عميل الأول:</p>
            <input type="hidden" name="back" value="bookings" />
            <label>اسم العميل<input name="name" required /></label>
            <label>الموبايل<input name="phone" type="tel" dir="ltr" /></label>
            <button type="submit">ضيف العميل</button>
          </form>
        ) : (
          <form action={addBooking} className="card inline-form">
            <label>
              العميل
              <select name="customerId" required>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label>
              الخدمة
              <select name="serviceId" required>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name} · {money(s.price)}</option>)}
              </select>
            </label>
            <label>
              مع مين
              <select name="providerId" required>
                {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label>اليوم<input name="date" type="date" defaultValue={today} required /></label>
            <label>الساعة<input name="time" type="time" defaultValue={now} required /></label>
            <button type="submit">احجز</button>
          </form>
        )}
      </section>

      <section>
        <h2>حجوزات النهاردة</h2>
        {bookings.length === 0 ? (
          <p className="muted">مفيش حجوزات النهاردة لسه.</p>
        ) : (
          <ul className="bookings">
            {bookings.map((b) => <BookingRow key={b.id} b={b} timezone={timezone} />)}
          </ul>
        )}
        <p className="muted small">الخطوات: احجز ← اعمل الفاتورة (بيتسجّل الإيراد) ← حصّل الفلوس (بيتسجّل المحصّل). الأرقام بتظهر في صفحة "النهاردة".</p>
      </section>
    </>
  );
}

function BookingRow({ b, timezone }: { b: BookingView; timezone: string }) {
  const due = b.invoice ? b.invoice.total - b.invoice.paid : 0;
  const live = b.status === "confirmed" || b.status === "completed";
  return (
    <li className="card booking">
      <div className="booking-head">
        <strong>{clock(b.startsAt, timezone)}</strong> · {b.customerName} · {b.serviceName} مع {b.providerName}
        <span className={`badge ${b.status}`}>{STATUS[b.status]}</span>
      </div>

      <div className="booking-actions">
        {b.invoice ? (
          <span>
            فاتورة <bdi dir="ltr">{b.invoice.number}</bdi> · <bdi>{money(b.invoice.total)}</bdi>
            {due === 0 ? <span className="badge completed">مدفوعة</span> : <> · الباقي {money(due)}</>}
          </span>
        ) : live ? (
          <form action={issueInvoice}>
            <input type="hidden" name="bookingId" value={b.id} />
            <button type="submit">اعمل الفاتورة</button>
          </form>
        ) : null}

        {b.invoice && due > 0 && (
          <form action={collectPayment} className="pay">
            <input type="hidden" name="invoiceId" value={b.invoice.id} />
            <input type="hidden" name="formKey" value={randomUUID()} />
            <label className="sr-only" htmlFor={`amt-${b.id}`}>المبلغ بالجنيه</label>
            <input id={`amt-${b.id}`} name="amount" type="text" data-number="" inputMode="decimal" min={0.01} step="0.01" defaultValue={due / 100} required />
            <select name="method" aria-label="طريقة الدفع" defaultValue="cash">
              <option value="cash">كاش</option>
              <option value="card">كارت</option>
              <option value="transfer">تحويل</option>
            </select>
            <button type="submit">حصّل</button>
          </form>
        )}

        {b.status === "confirmed" && (
          <>
            <form action={changeBookingStatus}>
              <input type="hidden" name="bookingId" value={b.id} />
              <input type="hidden" name="status" value="completed" />
              <button type="submit" className="secondary">تم</button>
            </form>
            {!b.invoice && (
              <form action={changeBookingStatus}>
                <input type="hidden" name="bookingId" value={b.id} />
                <input type="hidden" name="status" value="cancelled" />
                <button type="submit" className="secondary">إلغاء</button>
              </form>
            )}
          </>
        )}
      </div>
    </li>
  );
}
