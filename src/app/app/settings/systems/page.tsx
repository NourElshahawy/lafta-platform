// Which products the company uses (D-UX-001). Switching one off keeps its
// data and closes it everywhere (screens, API, public pages) until it is on
// again. Who may switch products and whether the plan decides it are open
// questions; for now the owner (org.manage) does, and it is audited.
import { withOrg } from "@/server/kernel/db";
import { disabledProducts, PRODUCT_KEYS } from "@/modules/products/activation";
import { fitOf } from "@/modules/dashboard/adaptive";
import { getActivities } from "@/modules/orgs/service";
import { MATURITY_AR, SYSTEMS } from "@/modules/products/registry";
import { Flash } from "../../flash";
import { requireSession } from "../../lib";
import { SettingsNav } from "../settings-nav";
import { productSwitchAction } from "../actions";

export default async function SystemsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    manage: ctx.access.grants.has("org.manage"),
    off: await disabledProducts(tx),
    activities: await getActivities(tx),
  }));
  const rows = SYSTEMS.filter((s) => s.product && (PRODUCT_KEYS as readonly string[]).includes(s.product));
  return (
    <>
      <SettingsNav />
      <Flash {...flash} />
      <h2>أنظمة لفتة اللي الشركة بتستخدمها</h2>
      <p className="muted">
        المنتج اللي تقفله بياناته بتفضل محفوظة، بس بيتقفل على الكل: الشاشات والـAPI والصفحات العامة (المتجر، الموقع، الدليل). لما تفتحه تاني كل حاجة بترجع زي ما كانت.
        «مناسب لنشاطك» اقتراح بس حسب نشاط الشركة: مابيفتحش ولا بيقفل حاجة، والاختيار ليك.
        مين يقدر يفتح ويقفل المنتجات، وهل الباقة هي اللي بتحدد، لسه مش متقرر؛ دلوقتي مالك الشركة بس، وكل تغيير بيتسجّل.
      </p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th scope="col">المنتج</th><th scope="col">الحالة</th><th scope="col">جاهزيته</th><th scope="col"></th></tr></thead>
          <tbody>
            {rows.map((s) => {
              const on = !d.off.has(s.product as never);
              return (
                <tr key={s.key}>
                  <td><strong>{s.nameAr}</strong>{fitOf(d.activities, s.key) > 0 && <> <span className="state approved">مناسب لنشاطك</span></>}<div className="muted small">{s.summaryAr}</div></td>
                  <td><span className={`state ${on ? "posted" : "disabled"}`}>{on ? "مفعّل" : "مقفول"}</span></td>
                  <td className="small">{MATURITY_AR[s.maturity]}</td>
                  <td>
                    {d.manage ? (
                      <form action={productSwitchAction}>
                        <input type="hidden" name="product" value={s.product!} />
                        <input type="hidden" name="enabled" value={on ? "0" : "1"} />
                        <button type="submit" className={on ? "secondary" : ""}>{on ? "اقفله" : "فعّله"}</button>
                      </form>
                    ) : <span className="muted small">مالك الشركة بس</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
