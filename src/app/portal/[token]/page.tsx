import type { Metadata } from "next";
import { withVisitor } from "@/server/kernel/db";
import { openPortal, portalView } from "@/modules/portal/service";
import { money } from "@/app/app/lib";
import { portalTicketAction } from "./actions";

export const metadata: Metadata = { title: "حسابي", robots: { index: false, follow: false }, referrer: "no-referrer" };

const BOOKING: Record<string, string> = { confirmed: "مؤكد", completed: "تم", cancelled: "ملغي", no_show: "ماحضرتش" };
const INVOICE: Record<string, string> = { issued: "عليها فلوس", paid: "مدفوعة", void: "ملغية" };
const ORDER: Record<string, string> = { placed: "وصل", confirmed: "اتأكد", shipped: "خرج للتوصيل", delivered: "اتسلّم", cancelled: "اتلغى" };
const TICKET: Record<string, string> = { open: "مفتوح", in_progress: "شغالين عليه", resolved: "اتحل", closed: "اتقفل" };

export default async function PortalPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { token } = await params;
  const { ok, error } = await searchParams;
  const d = await withVisitor(async (tx, enter) => {
    const s = await openPortal(tx, enter, token);
    return s ? { s, v: await portalView(tx, s) } : null;
  });
  if (!d) {
    return (
      <main><h1>اللينك ده مش شغال</h1><p className="muted">ممكن يكون انتهى أو اتلغى. اطلب لينك جديد من المكان اللي بتتعامل معاه.</p></main>
    );
  }
  const { s, v } = d;
  const now = Date.now();
  const upcoming = v.bookings.filter((b) => new Date(b.startsAt).getTime() >= now && b.status === "confirmed");
  const due = v.invoices.reduce((a, i) => a + (i.status === "issued" ? i.total - i.paid : 0), 0);
  return (
    <main>
      <p className="muted">{s.orgName}</p>
      <h1>أهلًا {s.customerName}</h1>
      {ok && <p className="flash ok" role="status">{ok}</p>}
      {error && <p className="flash error" role="alert">{error}</p>}
      <div className="stats">
        <div className="card stat"><div className="value">{upcoming.length}</div><div className="label">مواعيد جاية</div></div>
        <div className="card stat"><div className="value">{money(due)}</div><div className="label">مستحق عليك</div></div>
      </div>

      <h2>المواعيد</h2>
      {v.bookings.length === 0 ? <p className="muted">مفيش مواعيد.</p> : (
        <table className="table"><tbody>
          {v.bookings.map((b) => (
            <tr key={b.id}><td>{b.serviceName}</td><td>{b.branchName}</td><td>{new Date(b.startsAt).toLocaleString("ar-EG", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" })}</td><td>{BOOKING[b.status] ?? b.status}</td></tr>
          ))}
        </tbody></table>
      )}

      <h2>الفواتير</h2>
      {v.invoices.length === 0 ? <p className="muted">مفيش فواتير.</p> : (
        <table className="table"><tbody>
          {v.invoices.map((i) => (
            <tr key={i.number}><td>{i.number}</td><td>{i.issueDate}</td><td>{money(i.total)}</td><td>{INVOICE[i.status] ?? i.status}{i.status === "issued" && i.paid > 0 ? ` (اتدفع ${money(i.paid)})` : ""}</td></tr>
          ))}
        </tbody></table>
      )}

      {v.orders.length > 0 && (
        <>
          <h2>طلبات المتجر</h2>
          <table className="table"><tbody>
            {v.orders.map((o) => (
              <tr key={o.number}><td><a href={`/s/${o.storeSlug}/o/${o.token}`}>{o.number}</a></td><td>{money(o.total)}</td><td>{ORDER[o.status] ?? o.status}</td></tr>
            ))}
          </tbody></table>
        </>
      )}

      <h2>طلبات المساعدة</h2>
      {v.tickets.length > 0 && (
        <table className="table"><tbody>
          {v.tickets.map((t, i) => (
            <tr key={i}><td>{t.subject}{t.resolution && <div className="small muted">الرد: {t.resolution}</div>}</td><td>{TICKET[t.status] ?? t.status}</td></tr>
          ))}
        </tbody></table>
      )}
      <form action={portalTicketAction} className="card">
        <input type="hidden" name="token" value={token} />
        <label>محتاج إيه؟<input name="subject" required minLength={2} placeholder="مثال: عايز أغير ميعادي" /></label>
        <label>تفاصيل (اختياري)<textarea name="body" rows={3} /></label>
        <button type="submit">ابعت</button>
      </form>
      <p className="muted small">اللينك ده خاص بيك، ماتبعتهوش لحد.</p>
    </main>
  );
}
