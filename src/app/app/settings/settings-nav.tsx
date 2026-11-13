import Link from "next/link";

export function SettingsNav() {
  return (
    <nav className="subnav" aria-label="الإعدادات">
      <Link href="/app/settings">الإعدادات</Link>
      <Link href="/app/settings/company">بيانات الشركة</Link>
      <Link href="/app/settings/team">الفريق والصلاحيات</Link>
      <Link href="/app/settings/systems">أنظمة الشركة</Link>
      <Link href="/app/settings/products">الفروع في المنتجات</Link>
      <Link href="/app/settings/integrations">الربط مع خدمات تانية</Link>
      <Link href="/app/settings/plan">باقة لفتة</Link>
      <Link href="/app/notifications">الإشعارات</Link>
      <Link href="/app/settings/account">حسابي وكلمة السر</Link>
    </nav>
  );
}
