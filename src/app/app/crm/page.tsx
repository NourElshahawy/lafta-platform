import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { crmSummary, listLeads, listOpenActivities, listOpportunities, LEAD_SOURCES, type Stage } from "@/modules/crm/service";
import { listCustomers } from "@/modules/catalog/service";
import { Flash } from "../flash";
import { clock, count, money, requireSession } from "../lib";
import { getOrganization } from "@/modules/orgs/service";
import {
  addLeadAction, addOpportunityAction, completeActivityAction, convertLeadAction, loseLeadAction,
  moveOpportunityAction, qualifyLeadAction,
} from "./actions";
import { CrmNav } from "./crm-nav";
import { KIND_AR, SOURCE_AR, STAGE_AR } from "./labels";

const OPEN: Stage[] = ["new", "qualified", "quoted"];

export default async function CrmPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    tz: (await getOrganization(tx)).timezone,
    summary: await crmSummary(tx, ctx),
    leads: await listLeads(tx, ctx),
    deals: await listOpportunities(tx, ctx),
    activities: await listOpenActivities(tx, ctx),
    customers: await listCustomers(tx, ctx),
  }));
  const now = Date.now();

  return (
    <>
      <CrmNav />
      <Flash {...flash} />

      <div className="stats">
        <div className="card stat"><div className="label">عملاء محتملين مفتوحين</div><div className="value">{count(d.summary.openLeads)}</div></div>
        <div className="card stat"><div className="label">قيمة الفرص المفتوحة</div><div className="value">{money(d.summary.pipelineValue)}</div>
          <div className="label">المتوقّع حسب الاحتمال: {money(d.summary.weightedValue)}</div></div>
        <div className="card stat main"><div className="label">اتكسب الشهر ده</div><div className="value">{money(d.summary.wonThisMonth)}</div></div>
      </div>

      <h2>فرص البيع</h2>
      <div className="board">
        {OPEN.map((stage) => (
          <section key={stage} className="column">
            <h3>{STAGE_AR[stage]}</h3>
            {d.deals.filter((o) => o.stage === stage).map((o) => (
              <div key={o.id} className="card deal">
                <strong>{o.title}</strong>
                <Link href={`/app/crm/customers/${o.customerId}`} className="small">{o.customerName}</Link>
                <span>{money(o.value)} · {o.probability}%</span>
                <form action={moveOpportunityAction} className="row">
                  <input type="hidden" name="opportunityId" value={o.id} />
                  <select name="stage" aria-label="المرحلة الجديدة" defaultValue={stage === "new" ? "qualified" : stage === "qualified" ? "quoted" : "won"}>
                    {(["new", "qualified", "quoted", "won", "lost"] as Stage[]).filter((s) => s !== stage).map((s) => (
                      <option key={s} value={s}>{STAGE_AR[s]}</option>
                    ))}
                  </select>
                  <input name="reason" placeholder="السبب (للمكسب/الخسارة)" aria-label="السبب" />
                  <button type="submit" className="secondary">نقل</button>
                </form>
              </div>
            ))}
          </section>
        ))}
      </div>
      {d.deals.some((o) => o.stage === "won" || o.stage === "lost") && (
        <p className="muted small">
          اتقفل آخر 30 يوم: {d.deals.filter((o) => o.stage === "won" || o.stage === "lost").map((o) => `${o.title} (${STAGE_AR[o.stage]}: ${o.closeReason})`).join("، ")}
        </p>
      )}
      {d.customers.length > 0 ? (
        <form action={addOpportunityAction} className="card inline-form">
          <label>العميل
            <select name="customerId" required>{d.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </label>
          <label>الفرصة<input name="title" required placeholder="مثلًا: باقة 10 جلسات" /></label>
          <label>القيمة بالجنيه<input name="value" type="text" data-number="" inputMode="decimal" min={0} step="0.01" required /></label>
          <label>متوقّع تتقفل<input name="expectedClose" type="date" /></label>
          <button type="submit">افتح فرصة</button>
        </form>
      ) : null}

      <h2>عملاء محتملين</h2>
      {d.leads.length === 0 ? <p className="muted">مفيش عملاء محتملين مفتوحين.</p> : (
        <ul className="bookings">
          {d.leads.map((l) => (
            <li key={l.id} className="card booking">
              <div className="booking-head">
                <strong>{l.name}</strong>{l.phone ? <bdi dir="ltr">{l.phone}</bdi> : null}
                <span className="badge">{SOURCE_AR[l.source]}</span>
                <span className="badge">{l.status === "new" ? "جديد" : "مؤهل"}</span>
                {l.interest ? <span className="muted small">{l.interest}</span> : null}
              </div>
              <div className="booking-actions">
                {l.status === "new" && (
                  <form action={qualifyLeadAction}><input type="hidden" name="leadId" value={l.id} /><button className="secondary">مؤهل</button></form>
                )}
                <form action={convertLeadAction} className="pay">
                  <input type="hidden" name="leadId" value={l.id} />
                  <input name="title" placeholder="فرصة (اختياري)" aria-label="عنوان الفرصة" />
                  <input name="value" type="text" data-number="" inputMode="decimal" min={0} step="0.01" placeholder="القيمة" aria-label="القيمة" />
                  <button>حوّله لعميل</button>
                </form>
                <form action={loseLeadAction} className="pay">
                  <input type="hidden" name="leadId" value={l.id} />
                  <input name="reason" placeholder="ليه؟" aria-label="سبب الخسارة" required />
                  <button className="secondary">خسرناه</button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form action={addLeadAction} className="card inline-form">
        <label>الاسم<input name="name" required /></label>
        <label>الموبايل<input name="phone" type="tel" dir="ltr" /></label>
        <label>جه منين
          <select name="source" defaultValue="whatsapp">{LEAD_SOURCES.map((s) => <option key={s} value={s}>{SOURCE_AR[s]}</option>)}</select>
        </label>
        <label>مهتم بإيه<input name="interest" /></label>
        <button type="submit">سجّل عميل محتمل</button>
      </form>

      <h2>متابعات مفتوحة</h2>
      {d.activities.length === 0 ? <p className="muted">مفيش متابعات مفتوحة. تقدر تضيفها من صفحة العميل.</p> : (
        <ul className="list-plain">
          {d.activities.map((a) => {
            const late = a.dueAt !== null && Date.parse(a.dueAt) < now;
            return (
              <li key={a.id} className={late ? "late" : ""}>
                <form action={completeActivityAction} className="row">
                  <input type="hidden" name="activityId" value={a.id} />
                  <span>{KIND_AR[a.kind]}: {a.subject} · <Link href={`/app/crm/customers/${a.customerId}`}>{a.customerName}</Link>
                    {a.dueAt ? <> · {late ? "فات ميعادها " : ""}{new Date(a.dueAt).toLocaleDateString("ar-EG", { timeZone: d.tz })} {clock(a.dueAt, d.tz)}</> : null}
                  </span>
                  <button className="secondary">تمّت</button>
                </form>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
