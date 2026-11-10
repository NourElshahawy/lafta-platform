import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { listCustomers } from "@/modules/catalog/service";
import { requireSession } from "../../lib";
import { CrmNav } from "../crm-nav";

export default async function CustomersPage() {
  const { user, org } = await requireSession();
  const customers = await withOrg(user.id, org.id, (tx, ctx) => listCustomers(tx, ctx));
  return (
    <>
      <CrmNav />
      <h2>العملاء</h2>
      {customers.length === 0 ? (
        <p className="muted">مفيش عملاء لسه. ضيفهم من <Link href="/app/setup">الخدمات والعملاء</Link> أو حوّل عميل محتمل.</p>
      ) : (
        <ul className="list">
          {customers.map((c) => (
            <li key={c.id}><Link href={`/app/crm/customers/${c.id}`}>{c.name}</Link>{c.phone ? <> · <bdi dir="ltr">{c.phone}</bdi></> : null}</li>
          ))}
        </ul>
      )}
    </>
  );
}
