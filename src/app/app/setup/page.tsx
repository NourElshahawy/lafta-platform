import { withOrg } from "@/server/kernel/db";
import { listBranches } from "@/modules/orgs/service";
import { CUSTOMER_READERS, listCustomers, listProviders, listServices } from "@/modules/catalog/service";
import { addCustomer, addProvider, addService } from "../actions";
import { Flash } from "../flash";
import { money, requireSession } from "../lib";

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const { services, providers, customers, branches } = await withOrg(user.id, org.id, async (tx, ctx) => ({
    services: await listServices(tx),
    providers: await listProviders(tx),
    customers: CUSTOMER_READERS.some((p) => ctx.access.grants.has(p)) ? await listCustomers(tx, ctx) : [],
    branches: await listBranches(tx),
  }));
  const branchName = new Map(branches.map((b) => [b.id, b.name]));

  return (
    <>
      <Flash {...flash} />

      <section>
        <h2>١. الخدمات</h2>
        {services.length > 0 ? (
          <ul className="list">
            {services.map((s) => (
              <li key={s.id}>
                <strong>{s.name}</strong> · {s.durationMin} دقيقة · {money(s.price)}
                {s.taxBp > 0 ? ` + ${s.taxBp / 100}% ضريبة` : " · بدون ضريبة"}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">مفيش خدمات لسه. مثال: كشف، 30 دقيقة، 500 جنيه.</p>
        )}
        <form action={addService} className="card inline-form">
          <label>اسم الخدمة<input name="name" required /></label>
          <label>المدة بالدقايق<input name="durationMin" type="text" data-number="" inputMode="decimal" min={5} max={1440} defaultValue={30} required /></label>
          <label>السعر بالجنيه<input name="price" type="text" data-number="" inputMode="decimal" min={0} step="0.01" required /></label>
          <label>الضريبة %<input name="taxPercent" type="text" data-number="" inputMode="decimal" min={0} max={100} step="0.01" defaultValue={14} /></label>
          <button type="submit">ضيف الخدمة</button>
        </form>
      </section>

      <section>
        <h2>٢. مقدّمو الخدمة</h2>
        {providers.length > 0 ? (
          <ul className="list">
            {providers.map((p) => (
              <li key={p.id}><strong>{p.name}</strong> · {branchName.get(p.branchId)}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">مفيش حد لسه. ده الدكتور أو الكوافير اللي الحجز بيبقى معاه.</p>
        )}
        <form action={addProvider} className="card inline-form">
          <label>الاسم<input name="name" required /></label>
          <label>
            الفرع
            <select name="branchId" defaultValue={branches[0]?.id}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <button type="submit">ضيف</button>
        </form>
      </section>

      <section>
        <h2>٣. العملاء</h2>
        {customers.length > 0 ? (
          <ul className="list">
            {customers.map((c) => (
              <li key={c.id}><strong>{c.name}</strong>{c.phone ? <> · <span dir="ltr">{c.phone}</span></> : null}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">مفيش عملاء لسه. تقدر تضيفهم هنا أو من صفحة الحجوزات.</p>
        )}
        <form action={addCustomer} className="card inline-form">
          <label>الاسم<input name="name" required /></label>
          <label>الموبايل<input name="phone" type="tel" dir="ltr" /></label>
          <button type="submit">ضيف العميل</button>
        </form>
      </section>
    </>
  );
}
