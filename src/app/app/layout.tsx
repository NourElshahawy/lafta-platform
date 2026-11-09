import Link from "next/link";
import { LogoutButton } from "./logout-button";
import { requireSession } from "./lib";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, org } = await requireSession();
  return (
    <main>
      <header className="topbar">
        <div>
          <h1>{org.name}</h1>
          <p className="muted">أهلًا {user.name}</p>
        </div>
        <LogoutButton />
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
      </nav>
      {children}
    </main>
  );
}
