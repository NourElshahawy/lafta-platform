import Link from "next/link";

export function AnalyticsNav() {
  return (
    <nav className="subnav" aria-label="AI والتحليلات">
      <Link href="/app/analytics">التحليلات</Link>
      <Link href="/app/analytics/documents">قراءة الفواتير والمصروفات</Link>
    </nav>
  );
}
