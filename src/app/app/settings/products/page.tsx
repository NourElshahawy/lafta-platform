import { withOrg } from "@/server/kernel/db";
import { BRANCH_PRODUCTS, productBranchMatrix, type BranchProduct } from "@/modules/products/branches";
import { isOffered } from "@/modules/products/activation";
import { Flash } from "../../flash";
import { requireSession } from "../../lib";
import { SettingsNav } from "../settings-nav";
import { productBranchAction } from "../actions";

const STATUS_AR = { none: "مش مربوط", assigned: "مربوط (مش ظاهر للعملاء)", active: "ظاهر للعملاء" } as const;

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const rows = await withOrg(user.id, org.id, async (tx, ctx) => (ctx.access.grants.get("branches.manage") === "*" ? productBranchMatrix(tx, ctx) : null));
  if (!rows) return (<><SettingsNav title="الفروع في كل منتج" /><p className="empty">الصفحة دي لمدير الفروع على مستوى الشركة.</p></>);
  const btn = (product: BranchProduct, branchId: string, op: string, label: string, secondary = true) => (
    <form action={productBranchAction} key={op}>
      <input type="hidden" name="product" value={product} /><input type="hidden" name="branchId" value={branchId} /><input type="hidden" name="op" value={op} />
      <button type="submit" className={secondary ? "secondary" : ""}>{label}</button>
    </form>
  );
  return (
    <>
      <SettingsNav title="الفروع في كل منتج" lead="الفرع الجديد مش بيتضاف لوحده لأي منتج. اربطه الأول عشان فريقك يجهّزه، وبعدين اعرضه للعملاء لما الشروط الأساسية تكتمل. لو حاجة أساسية نقصت بعد كده، الطلبات الجديدة في الفرع ده بس هي اللي بتقف، واللي اتعمل قبل كده بيفضل زي ما هو." />
      <Flash {...flash} />
      {rows.length === 0 ? <p className="muted">مفيش فروع. المنتجات بتشتغل على مستوى الشركة.</p> : (Object.keys(BRANCH_PRODUCTS) as BranchProduct[]).filter((p) => isOffered(p)).map((p) => (
        <section key={p}>
          <h2>{BRANCH_PRODUCTS[p]}</h2>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>الفرع</th><th>الحالة</th><th>الجاهزية</th><th></th></tr></thead>
              <tbody>
                {rows.filter((r) => r.product === p).map((r) => (
                  <tr key={r.branchId}>
                    <td>{r.branchName}</td>
                    <td><span className={`badge ${r.status === "active" ? "completed" : ""}`}>{STATUS_AR[r.status]}</span>{r.status === "active" && !r.ready ? <div className="flash error small">ناقص حاجة أساسية: الطلبات الجديدة واقفة</div> : null}</td>
                    <td><ul className="small">{r.checks.map((c) => <li key={c.key}>{c.ok ? "✓" : c.essential ? "✗" : "!"} {c.labelAr}{c.essential ? "" : " (مش ضروري)"}</li>)}</ul></td>
                    <td className="row">
                      {r.status === "none" && btn(p, r.branchId, "assign", "اربط الفرع", false)}
                      {r.status === "assigned" && <>{btn(p, r.branchId, "activate", "اعرضه للعملاء", false)}{btn(p, r.branchId, "unassign", "شيل الربط")}</>}
                      {r.status === "active" && btn(p, r.branchId, "deactivate", "اخفيه عن العملاء")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  );
}
