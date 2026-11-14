// The company's systems (D-SYSTEMS-CATALOG-001). The owner sees the whole catalog with a
// truthful state for each system and chooses which ones the company uses; right after
// sign-up this is the first screen (?welcome=1). Switching one off keeps its data and
// closes it everywhere until it is on again. Other members do not get the catalog: they
// see only the systems their role opens.
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { disabledProducts } from "@/modules/products/activation";
import { buildCatalog, systemsChosen, type CatalogState } from "@/modules/products/catalog";
import { getActivities } from "@/modules/orgs/service";
import { Flash } from "../../flash";
import { requireSession } from "../../lib";
import { navSystems } from "../../shell/context";
import { SettingsNav } from "../settings-nav";
import { saveSystemsAction } from "../actions";


export default async function SystemsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; welcome?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const welcome = flash.welcome === "1";
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const manage = ctx.access.grants.has("org.manage");
    return {
      manage,
      chosen: manage ? await systemsChosen(tx) : true,
      catalog: manage ? buildCatalog({ activities: await getActivities(tx), off: await disabledProducts(tx) }) : [],
      mine: navSystems(ctx.access).filter((s) => s.state === "open").map((s) => ({ name: s.system.nameAr, href: s.entry })),
    };
  });

  if (!d.manage) {
    return (
      <>
        <SettingsNav title="أنظمة الشركة" lead="صاحب الشركة هو اللي بيختار الأنظمة اللي الشركة بتشتغل بيها. دي الأنظمة المفتوحة ليك:" />
        {d.mine.length === 0 ? <p className="empty">مفيش نظام مفتوح ليك. اطلب من مدير الشركة يديك دور.</p> : (
          <ul className="list">{d.mine.map((s) => <li key={s.href}><Link href={s.href}>{s.name}</Link></li>)}</ul>
        )}
      </>
    );
  }

  const selectable = d.catalog.filter((c) => c.product);
  // A brand-new company that has not chosen yet: what fits its activity is ticked as a suggestion.
  // After a choice exists, the ticks are simply what is on.
  const ticked = (c: (typeof selectable)[number]) => (d.chosen ? c.enabled : c.fits);

  return (
    <>
      {welcome ? (
        <header className="dash-head">
          <h1>أهلًا بيك في لفتة. هتشتغل على إيه؟</h1>
          <p className="muted">اختار اللي هتشتغل بيه دلوقتي. اللي يناسب نشاطك متعلّم عليه كاقتراح، والاختيار ليك. تقدر ترجع للصفحة دي في أي وقت من «الإعدادات».</p>
        </header>
      ) : (
        <SettingsNav title="أنظمة الشركة" lead="الأنظمة اللي شركتك شغّالة بيها. تقدر تضيف نظام أو تقفله؛ اللي تقفله بياناته بتفضل محفوظة لحد ما تفتحه تاني." />
      )}
      <Flash ok={flash.ok} error={flash.error} />
      {!d.chosen && !welcome && <p className="flash ok" role="status">لسه ماخترتش أنظمة الشركة. كل الأنظمة مفتوحة دلوقتي؛ اختار اللي محتاجه واحفظ.</p>}

      <form action={saveSystemsAction}>
        {welcome && <input type="hidden" name="welcome" value="1" />}
        <h3>اختار أنظمتك</h3>
        <ul className="catalog">
          {selectable.map((c) => (
            <li key={c.key}>
              <label className="catalog-item">
                <span className="catalog-head">
                  <input type="checkbox" name="product" value={c.product!} defaultChecked={ticked(c)} />
                  <span className="catalog-name">{c.nameAr}</span>
                </span>
                <span className="catalog-tags">
                  {c.fits && <span className="state approved">مناسب لنشاطك</span>}
                  {d.chosen && <span className={`state ${c.enabled ? "posted" : "draft"}`}>{c.enabled ? "مفعّل دلوقتي" : "مقفول دلوقتي"}</span>}
                </span>
                <p>{c.summaryAr}</p>
              </label>
            </li>
          ))}
        </ul>
        <div className="catalog-actions">
          <button type="submit">{welcome ? "احفظ اختياري وافتح لوحة الشركة" : "احفظ الاختيار"}</button>
          {welcome && <Link href="/app">سيب كل الأنظمة مفتوحة دلوقتي وكمّل</Link>}
        </div>
      </form>

    </>
  );
}
