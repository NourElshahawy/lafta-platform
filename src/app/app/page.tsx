import { redirect } from "next/navigation";
import { withOrg, withUser } from "@/server/kernel/db";
import { currentUser } from "@/server/kernel/http";
import { can } from "@/server/kernel/access";
import { listMyOrganizations } from "@/modules/orgs/service";
import { todaySummary } from "@/modules/dashboard/service";
import { LogoutButton } from "./logout-button";

export const dynamic = "force-dynamic";

const money = (piasters: number, currency: string) =>
  new Intl.NumberFormat("ar-EG", { style: "currency", currency, maximumFractionDigits: 2 }).format(piasters / 100);

const time = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("ar-EG", { timeStyle: "short", timeZone }).format(new Date(iso));

export default async function DashboardPage() {
  const user = await currentUser();
  if (!user) redirect("/login");

  const orgs = await withUser(user.id, (tx) => listMyOrganizations(tx, user.id));
  const org = orgs[0];
  if (!org) {
    return (
      <main>
        <h1>أهلًا {user.name}</h1>
        <p className="muted">إنت لسه مش عضو في أي منظمة.</p>
      </main>
    );
  }

  const summary = await withOrg(user.id, org.id, async (tx, ctx) =>
    can(ctx.access, "dashboard.view") ? todaySummary(tx, ctx) : null,
  );

  return (
    <main>
      <div className="topbar">
        <div>
          <h1>{org.name}</h1>
          <p className="muted">أهلًا {user.name}</p>
        </div>
        <LogoutButton />
      </div>

      <h2>النهاردة</h2>
      {summary ? (
        <>
          <div className="stats">
            <div className="card stat main">
              <div className="label">الإيراد (قبل الضريبة)</div>
              <div className="value">{money(summary.revenue, summary.currency)}</div>
            </div>
            <div className="card stat">
              <div className="label">المحصّل</div>
              <div className="value">{money(summary.collected, summary.currency)}</div>
            </div>
            <div className="card stat">
              <div className="label">الحجوزات</div>
              <div className="value">{summary.bookings.toLocaleString("ar-EG")}</div>
            </div>
          </div>
          <p className="muted">آخر تحديث: {time(summary.asOf, summary.timezone)}. الإيراد محسوب من القيود المحاسبية المرحّلة.</p>
        </>
      ) : (
        <p className="muted">مالكش صلاحية تشوف أرقام الداشبورد.</p>
      )}
    </main>
  );
}
