import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { isUuid } from "@/server/kernel/db";
import { customerTimeline, listOpportunities, listTickets } from "@/modules/crm/service";
import { getOrganization } from "@/modules/orgs/service";
import { Flash } from "../../../flash";
import { clock, money, requireSession } from "../../../lib";
import { addActivityAction, addOpportunityAction, openTicketAction, portalLinkAction, revokePortalAction } from "../../actions";
import { activePortalLinks } from "@/modules/portal/service";
import { CrmNav } from "../../crm-nav";
import { CHANNEL_AR, KIND_AR, PRIORITY_AR, STAGE_AR, TICKET_STATUS_AR } from "../../labels";

const KIND_TITLE: Record<string, string> = {
  booking: "حجز", invoice: "فاتورة", payment: "دفعة", activity: "متابعة", ticket: "تذكرة", opportunity: "فرصة بيع", pos_sale: "شراء من الكاشير",
};
const METHOD_AR: Record<string, string> = { cash: "كاش", card: "كارت", transfer: "تحويل" };
const BOOKING_AR: Record<string, string> = { confirmed: "مؤكد", completed: "تم", cancelled: "ملغي", no_show: "ماحضرش" };

export default async function CustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ customerId: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { customerId } = await params;
  if (!isUuid(customerId)) notFound();
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const c = await tx.query<{ name: string; phone: string | null; email: string | null }>(
      "SELECT name, phone, email FROM customers WHERE id = $1",
      [customerId],
    );
    if (!c.rows[0]) return null;
    return {
      customer: c.rows[0],
      tz: (await getOrganization(tx)).timezone,
      timeline: await customerTimeline(tx, ctx, customerId),
      deals: await listOpportunities(tx, ctx, { customerId }),
      tickets: await listTickets(tx, ctx, { customerId }),
      portal: await activePortalLinks(tx, ctx, customerId),
      canManage: ctx.access.grants.has("crm.manage"),
    };
  });
  if (!d) notFound();
  const here = `/app/crm/customers/${customerId}`;
  const freshToken = (await cookies()).get("portal_link_once")?.value;
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}`;
  const freshLink = freshToken && /^[A-Za-z0-9_-]{43}$/.test(freshToken) ? `${origin}/portal/${freshToken}` : null;

  const detail = (kind: string, v: string) => {
    if (kind === "invoice") return money(Number(v));
    if (kind === "payment" || kind === "pos_sale") return money(Number(v));
    if (kind === "booking") return BOOKING_AR[v] ?? v;
    if (kind === "activity") return KIND_AR[v] ?? v;
    if (kind === "ticket") return TICKET_STATUS_AR[v] ?? v;
    if (kind === "opportunity") return STAGE_AR[v] ?? v;
    return v;
  };

  return (
    <>
      <CrmNav />
      <Flash {...flash} />
      <h2>{d.customer.name}</h2>
      <div className="card" style={{ marginBottom: 16 }}>
        <strong>بوابة العميل</strong>{" "}
        <span className="muted small">{d.portal.count ? `فيه لينك شغال لحد ${new Date(d.portal.expiresAt!).toLocaleDateString("ar-EG")}` : "مفيش لينك شغال"}</span>
        {freshLink && (
          <p className="small">ابعت اللينك ده للعميل (بيظهر مرة واحدة بس):<br /><input readOnly value={freshLink} dir="ltr" style={{ width: "100%" }} aria-label="لينك البوابة" /></p>
        )}
        {d.canManage && (
          <div className="inline-form">
            <form action={portalLinkAction}><input type="hidden" name="customerId" value={customerId} /><button className="secondary">اعمل لينك بوابة</button></form>
            {d.portal.count > 0 && <form action={revokePortalAction}><input type="hidden" name="customerId" value={customerId} /><button className="secondary">الغي اللينكات</button></form>}
          </div>
        )}
        <p className="muted small">العميل بيشوف من اللينك مواعيده وفواتيره وطلباته، ويقدر يبعت طلب مساعدة بيوصل في الدعم.</p>
      </div>
      <p className="muted">{d.customer.phone ? <bdi dir="ltr">{d.customer.phone}</bdi> : "مفيش رقم"}{d.customer.email ? <> · {d.customer.email}</> : null}</p>

      <div className="two-col">
        <section>
          <h3>اللي حصل معاه</h3>
          {d.timeline.length === 0 ? <p className="muted">لسه مفيش حاجة.</p> : (
            <ol className="timeline">
              {d.timeline.map((e, i) => (
                <li key={i}>
                  <span className="muted small">{new Date(e.at).toLocaleDateString("ar-EG", { timeZone: d.tz })} {clock(e.at, d.tz)}</span>
                  <div><strong>{KIND_TITLE[e.kind]}</strong>: {e.kind === "payment" ? METHOD_AR[e.title] : <bdi>{e.title}</bdi>} · {detail(e.kind, e.detail)}</div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section>
          <h3>متابعة جديدة</h3>
          <form action={addActivityAction} className="card stack">
            <input type="hidden" name="customerId" value={customerId} />
            <input type="hidden" name="back" value={here} />
            <label>النوع
              <select name="kind" defaultValue="call">{Object.entries(KIND_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </label>
            <label>الموضوع<input name="subject" required /></label>
            <label>الميعاد (اختياري)<input name="dueDate" type="date" /></label>
            <label>الساعة<input name="dueTime" type="time" defaultValue="10:00" /></label>
            <button type="submit">سجّل</button>
          </form>

          <h3>فرصة بيع</h3>
          {d.deals.map((o) => <p key={o.id}>{o.title} · {money(o.value)} · {STAGE_AR[o.stage]}</p>)}
          <form action={addOpportunityAction} className="card stack">
            <input type="hidden" name="customerId" value={customerId} />
            <input type="hidden" name="back" value={here} />
            <label>الفرصة<input name="title" required /></label>
            <label>القيمة بالجنيه<input name="value" type="text" data-number="" inputMode="decimal" min={0} step="0.01" required /></label>
            <button type="submit">افتح فرصة</button>
          </form>

          <h3>تذكرة دعم</h3>
          {d.tickets.map((t) => <p key={t.id}>{t.subject} · {PRIORITY_AR[t.priority]} · {TICKET_STATUS_AR[t.status]}</p>)}
          <form action={openTicketAction} className="card stack">
            <input type="hidden" name="customerId" value={customerId} />
            <input type="hidden" name="back" value={here} />
            <label>المشكلة<input name="subject" required /></label>
            <label>جت منين
              <select name="channel" defaultValue="phone">{Object.entries(CHANNEL_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </label>
            <label>الأهمية
              <select name="priority" defaultValue="normal">{Object.entries(PRIORITY_AR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </label>
            <button type="submit">افتح تذكرة</button>
          </form>
        </section>
      </div>
    </>
  );
}
