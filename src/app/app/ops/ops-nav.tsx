import Link from "next/link";

export function OpsNav() {
  return (
    <nav className="subnav" aria-label="التشغيل">
      <Link href="/app/ops">المهام</Link>
      <Link href="/app/ops/inspections">التفتيش</Link>
      <Link href="/app/ops/incidents">الحوادث</Link>
      <Link href="/app/ops/maintenance">الصيانة والمعدات</Link>
      <Link href="/app/ops/reports">تقارير التشغيل</Link>
    </nav>
  );
}
