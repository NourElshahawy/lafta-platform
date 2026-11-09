import Link from "next/link";
import { LogoutButton } from "./logout-button";
import { withOrg } from "@/server/kernel/db";
import { unreadCount } from "@/modules/notifications/service";
import { count, requireSession } from "./lib";
import { switchOrganization } from "./actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, org, orgs } = await requireSession();
  const unread = await withOrg(user.id, org.id, (tx, ctx) => unreadCount(tx, ctx));
  return (
    <main>
      <header className="topbar">
        <div>
          <h1>{org.name}</h1>
          <p className="muted">أهلًا {user.name}</p>
          {orgs.length > 1 && (
            <form action={switchOrganization} className="row small">
              <label>الشركة اللي شغال فيها
                <select name="orgId" defaultValue={org.id}>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
              </label>
              <button type="submit" className="secondary">افتح</button>
            </form>
          )}
        </div>
        <div className="topbar-actions">
          <Link href="/app/notifications" className="bell" aria-label={unread ? `الإشعارات، ${unread} جديدة` : "الإشعارات"}>
            الإشعارات{unread > 0 && <span className="dot">{count(Math.min(unread, 99))}</span>}
          </Link>
          <LogoutButton />
        </div>
      </header>
      <nav className="tabs" aria-label="أقسام">
        <Link href="/app">لوحة الشركة</Link>
        <Link href="/app/bookings">الحجوزات</Link>
        <Link href="/app/crm">CRM</Link>
        <Link href="/app/erp">ERP والمخازن</Link>
        <Link href="/app/erp/pos">الكاشير</Link>
        <Link href="/app/ops">التشغيل</Link>
        <Link href="/app/store">المتجر</Link>
        <Link href="/app/website">الموقع</Link>
        <Link href="/app/marketplace">دليل لفتة</Link>
        <Link href="/app/analytics">AI والتحليلات</Link>
        <Link href="/app/setup">الخدمات والعملاء</Link>
        <Link href="/app/settings">الإعدادات</Link>
      </nav>
      {children}
    </main>
  );
}
