import { randomUUID } from "node:crypto";
import { withOrg } from "@/server/kernel/db";
import { listItems, listWarehouses, stockLevels } from "@/modules/inventory/service";
import { listBranches } from "@/modules/orgs/service";
import { Flash } from "../../flash";
import { count, money, requireSession } from "../../lib";
import { addWarehouseAction, countAction, openingStockAction, reorderLevelAction, transferAction } from "../actions";
import { Icon } from "../../shell/icons";
import { ErpNav } from "../erp-nav";

export default async function StockPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    levels: await stockLevels(tx, ctx),
    warehouses: await listWarehouses(tx, ctx),
    items: (await listItems(tx, ctx)).filter((i) => i.kind === "stock"),
    branches: await listBranches(tx),
    canManage: ctx.access.grants.has("inventory.manage"),
  }));
  // Honest figures only: the cost is the stock's own recorded value; the sale side is today's prices.
  const atCost = d.items.reduce((a, i) => a + i.value, 0);
  const atSale = d.items.reduce((a, i) => a + Math.round(i.onHand * i.salePrice), 0);
  // A warning needs a level the owner set; no level, no guess.
  const low = d.items.filter((i) => i.reorderLevel > 0 && i.onHand <= i.reorderLevel);
  const withLevel = d.items.filter((i) => i.reorderLevel > 0).length;
  const noLevel = d.items.length - withLevel;
  const itemOptions = d.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>);
  const whOptions = d.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>);
  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      {d.items.length > 0 && (
        <>
          <section className="figures" aria-label="ملخص المخزون">
            <div className="figure">
              <span className="tile-icon"><Icon name="box" /></span>
              <span className="figure-label">قيمة المخزون بالتكلفة</span>
              <span className="figure-value">{money(atCost)}</span>
              <span className="figure-note">اللي دفعته فعلًا في البضاعة الموجودة (من الاستلامات والجرد)</span>
            </div>
            <div className="figure">
              <span className="tile-icon"><Icon name="coins" /></span>
              <span className="figure-label">لو اتباع كله بسعر البيع الحالي</span>
              <span className="figure-value">{money(atSale)}</span>
              <span className="figure-note">الموجود × سعر بيع كل صنف دلوقتي</span>
            </div>
            <div className="figure">
              <span className="tile-icon"><Icon name="chart" /></span>
              <span className="figure-label">فرق متوقع (تقديري)</span>
              <span className="figure-value"><bdi>{money(atSale - atCost)}</bdi></span>
              <span className="figure-note">مش صافي ربح: قبل الخصومات والمصاريف والضرايب، وبيتغيّر مع الأسعار</span>
            </div>
          </section>

          <section aria-labelledby="low-stock">
            <h3 id="low-stock">أصناف قرّبت تخلص</h3>
            {low.length === 0 ? <p className="muted">{withLevel === 0 ? "لسه ماحددتش حد تنبيه لأي صنف، فمفيش تنبيهات." : "مفيش صنف وصل لحد التنبيه بتاعه."}</p> : (
              <ul className="alerts">
                {low.map((i) => (
                  <li key={i.id} className="card alert warning"><span className="tile-icon"><Icon name="alert" /></span>
                    <span><strong>{i.name}</strong>: موجود {count(i.onHand)} {i.unit}، وحد التنبيه {count(i.reorderLevel)}.</span></li>
                ))}
              </ul>
            )}
            {d.canManage && (
              <form action={reorderLevelAction} className="card inline-form">
                <label>الصنف<select name="itemId" required defaultValue="">
                  <option value="" disabled>اختار صنف</option>
                  {d.items.map((i) => <option key={i.id} value={i.id}>{i.name} · موجود {count(i.onHand)} · {i.reorderLevel > 0 ? `حد التنبيه ${count(i.reorderLevel)}` : "من غير حد تنبيه"}</option>)}
                </select></label>
                <label>نبّهني لما الموجود يوصل لـ<input name="level" type="text" data-number="" inputMode="decimal" min={0} step="any" required placeholder="مثال: 5" /></label>
                <button type="submit" className="secondary">احفظ حد التنبيه</button>
                <p className="muted small full">{noLevel > 0 ? `${count(noLevel)} صنف من غير حد تنبيه: لفتة مابتفترضش رقم من عندها. ` : ""}اكتب 0 لو مش عايز تنبيه للصنف.</p>
              </form>
            )}
          </section>
        </>
      )}

      <h2>المخزون في كل مخزن</h2>
      {d.warehouses.length === 0 ? (
        <div className="card next-step"><p><strong>الشركة لسه مالهاش مخزن.</strong> أول مخزن بيتعمل مع أول مكان بيع.</p><a className="button" href="/app/erp/pos">جهّز نقطة البيع</a></div>
      ) : d.levels.length === 0 ? (
        <p className="muted">المخزن فاضي. {d.items.length === 0 ? "ضيف الأصناف الأول، وبعدها" : "البضاعة بتدخل لما تستلم أمر شراء، أو"} اكتب الكمية اللي عندك فعلًا في «رصيد أول المدة والجرد» تحت.</p>
      ) : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>الصنف</th><th>المخزن</th><th>الموجود</th><th>محجوز</th><th>متاح</th><th>متوسط التكلفة</th><th>القيمة</th></tr></thead>
          <tbody>
            {d.levels.map((l) => (
              <tr key={l.itemId + l.warehouseId}>
                <td>{l.itemName}</td><td>{l.warehouseName}</td><td>{count(l.qty)} {l.unit}</td><td>{count(l.reserved)}</td>
                <td>{count(l.available)}</td><td>{money(l.avgCost)}</td><td>{money(l.value)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      {d.items.length > 0 && d.warehouses.length > 1 && (
        <>
          <h3>نقل بين مخزنين</h3>
          <form action={transferAction} className="card inline-form">
        <input type="hidden" name="formKey" value={randomUUID()} />
            <label>الصنف<select name="itemId" required>{itemOptions}</select></label>
            <label>من<select name="from" required>{whOptions}</select></label>
            <label>إلى<select name="to" required defaultValue={d.warehouses[1]!.id}>{whOptions}</select></label>
            <label>الكمية<input name="qty" type="text" data-number="" inputMode="decimal" min={0.001} step="any" required /></label>
            <button type="submit">انقل</button>
          </form>
        </>
      )}

      {d.items.length > 0 && (
        <>
          <h3 id="opening">رصيد أول المدة</h3>
          <p className="muted small">بضاعة كانت عندك قبل ما تبدأ على لفتة، لصنف المخزن لسه مافيهوش منه حاجة. بتدخل المخزون بتكلفتها وتتقيّد على «أرصدة افتتاحية»: مش مكسب ومش مصروف، ومابتأثرش على الربح غير لما تتباع.</p>
          <form action={openingStockAction} className="card inline-form">
            <label>المخزن<select name="warehouseId" required>{whOptions}</select></label>
            <label>الصنف<select name="itemId" required>{itemOptions}</select></label>
            <label>الكمية الموجودة<input name="qty" type="text" data-number="" inputMode="decimal" min={0.001} step="any" required /></label>
            <label>تكلفة الوحدة بالجنيه<input name="unitCost" type="text" data-number="" inputMode="decimal" min={0} step="0.01" required /></label>
            <button type="submit">سجّل رصيد أول المدة</button>
          </form>

          <h3 id="count">الجرد</h3>
          <p className="muted small">عدّيت البضاعة ولقيت العدد أقل أو أكتر من المسجّل؟ اكتب العدد الفعلي، والفرق بيتقيّد في حساب «فروقات الجرد» (عجز أو زيادة بتأثر على الربح).</p>
          <form action={countAction} className="card inline-form">
            <label>المخزن<select name="warehouseId" required>{whOptions}</select></label>
            <label>الصنف<select name="itemId" required>{itemOptions}</select></label>
            <label>العدد الفعلي<input name="counted" type="text" data-number="" inputMode="decimal" min={0} step="any" required /></label>
            <label>السبب<input name="reason" required placeholder="مثال: جرد آخر الشهر" /></label>
            <label>تكلفة الوحدة (لو المخزن كان فاضي)<input name="unitCost" type="text" data-number="" inputMode="decimal" min={0} step="0.01" /></label>
            <button type="submit">سجّل الجرد</button>
          </form>
        </>
      )}

      <h3>المخازن</h3>
      <ul className="list">{d.warehouses.map((w) => <li key={w.id}><strong>{w.name}</strong> · {w.branchName}</li>)}</ul>
      <form action={addWarehouseAction} className="card inline-form">
        <label>اسم المخزن<input name="name" required /></label>
        <label>الفرع<select name="branchId" required>{d.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <button type="submit">ضيف مخزن</button>
      </form>
    </>
  );
}
