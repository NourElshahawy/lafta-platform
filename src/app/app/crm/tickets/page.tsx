import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { listTickets } from "@/modules/crm/service";
import { listCustomers } from "@/modules/catalog/service";
import { Flash } from "../../flash";
import { requireSession } from "../../lib";
import { openTicketAction, ticketStatusAction } from "../actions";
import { CrmNav } from "../crm-nav";
import { CHANNEL_AR, PRIORITY_AR, TICKET_STATUS_AR } from "../labels";

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; all?: string }> }) {
  const { user, org } = await requireSession();
  const sp = await searchParams;
  const showAll = sp.all === "1";
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    tickets: await listTickets(tx, ctx, { open: !showAll }),
    customers: await listCustomers(tx, ctx),
  }));

  return (
    <>
      <CrmNav />
      <Flash ok={sp.ok} error={sp.error} />
      <h2>تذاكر الدعم {showAll ? "(الكل)" : "(المفتوحة)"}</h2>
      <p className="small"><Link href={showAll ? "/app/crm/tickets" : "/app/crm/tickets?all=1"}>{showAll ? "اعرض المفتوحة بس" : "اعرض الكل"}</Link></p>
      {d.tickets.length === 0 ? <p className="muted">مفيش تذاكر مفتوحة.</p> : (
        <ul className="bookings">
          {d.tickets.map((t) => (
            <li key={t.id} className={`card booking prio-${t.priority}`}>
              <div className="booking-head">
                <strong>{t.subject}</strong> · <Link href={`/app/crm/customers/${t.customerId}`}>{t.customerName}</Link>
                <span className="badge">{PRIORITY_AR[t.priority]}</span>
                <span className="badge">{CHANNEL_AR[t.channel]}</span>
                <span className="badge">{TICKET_STATUS_AR[t.status]}</span>
              </div>
              {t.resolution ? <p className="small">الحل: {t.resolution}</p> : null}
              <div className="booking-actions">
                {t.status === "open" && (
                  <form action={ticketStatusAction}>
                    <input type="hidden" name="ticketId" value={t.id} /><input type="hidden" name="status" value="in_progress" />
                    <button className="secondary">هنشتغل عليها</button>
                  </form>
                )}
                {(t.status === "open" || t.status === "in_progress") && (
                  <form action={ticketStatusAction} className="pay">
                    <input type="hidden" name="ticketId" value={t.id} /><input type="hidden" name="status" value="resolved" />
                    <input name="resolution" placeholder="اتحلّت إزاي؟" aria-label="الحل" required />
                    <button>اتحلّت</button>
                  </form>
                )}
                {t.status === "resolved" && (
                  <form action={ticketStatusAction}>
                    <input type="hidden" name="ticketId" value={t.id} /><input type="hidden" name="status" value="closed" />
                    <button className="secondary">اقفلها</button>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {d.customers.length > 0 && (
        <form action={openTicketAction} className="card inline-form">
          <label>العميل
            <select name="customerId" required>{d.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </label>
          <label>المشكلة<input name="subject" required /></label>
          <label>جت منين
            <select name="channel" defaultValue="phone">{Object.entries(CHANNEL_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          <label>الأهمية
            <select name="priority" defaultValue="normal">{Object.entries(PRIORITY_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          <button type="submit">افتح تذكرة</button>
        </form>
      )}
    </>
  );
}
