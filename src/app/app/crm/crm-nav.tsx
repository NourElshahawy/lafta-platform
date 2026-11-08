import Link from "next/link";

export function CrmNav() {
  return (
    <nav className="subnav" aria-label="CRM">
      <Link href="/app/crm">الفرص والعملاء المحتملين</Link>
      <Link href="/app/crm/customers">العملاء</Link>
      <Link href="/app/crm/tickets">الدعم</Link>
    </nav>
  );
}
