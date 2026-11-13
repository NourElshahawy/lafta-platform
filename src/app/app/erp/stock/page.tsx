import { randomUUID } from "node:crypto";
import { withOrg } from "@/server/kernel/db";
import { listItems, listWarehouses, stockLevels } from "@/modules/inventory/service";
import { listBranches } from "@/modules/orgs/service";
import { Flash } from "../../flash";
import { count, money, requireSession } from "../../lib";
import { addWarehouseAction, countAction, transferAction } from "../actions";
import { ErpNav } from "../erp-nav";

export default async function StockPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    levels: await stockLevels(tx, ctx),
    warehouses: await listWarehouses(tx, ctx),
    items: (await listItems(tx, ctx)).filter((i) => i.kind === "stock"),
    branches: await listBranches(tx),
  }));
  const itemOptions = d.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>);
  const whOptions = d.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>);
  return (
    <>
      <ErpNav />
      <Flash {...flash} />
      <h2>المخزون في كل مخزن</h2>
      {d.warehouses.length === 0 ? (
        <div className="card next-step"><p><strong>الشركة لسه مالهاش مخزن.</strong> أول مخزن بيتعمل مع أول مكان بيع.</p><a className="button" href="/app/erp/pos">جهّز نقطة البيع</a></div>
      ) : d.levels.length === 0 ? (
        <p className="muted">المخزن فاضي. {d.items.length === 0 ? "ضيف الأصناف الأول، وبعدها" : "البضاعة بتدخل لما تستلم أمر شراء، أو"} اكتب الكمية اللي عندك فعلًا في «رصيد أول المدة والجرد» تحت.</p>
      ) : (
        <table className="table">
          <thead><tr><th>الصنف</th><th>المخزن</th><th>الموجود</th><th>محجوز</th><th>متاح</th><th>متوسط التكلفة</th><th>القيمة</th></tr></thead>
          <tbody>
            {d.levels.map((l) => (
              <tr key={l.itemId + l.warehouseId}>
                <td>{l.itemName}</td><td>{l.warehouseName}</td><td>{count(l.qty)} {l.unit}</td><td>{count(l.reserved)}</td>
                <td>{count(l.available)}</td><td>{money(l.avgCost)}</td><td>{money(l.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {d.items.length > 0 && d.warehouses.length > 1 && (
        <>
          <h3>نقل بين مخزنين</h3>
          <form action={transferAction} className="card inline-form">
        <input type="hidden" name="formKey" value={randomUUID()} />
            <label>الصنف<select name="itemId" required>{itemOptions}</select></label>
            <label>من<select name="from" required>{whOptions}</select></label>
            <label>إلى<select name="to" required defaultValue={d.warehouses[1]!.id}>{whOptions}</select></label>
            <label>الكمية<input name="qty" type="number" min={0.001} step="any" required /></label>
            <button type="submit">انقل</button>
          </form>
        </>
      )}

      {d.items.length > 0 && (
        <>
          <h3 id="opening">رصيد أول المدة والجرد</h3>
          <p className="muted small">عندك بضاعة قبل ما تبدأ على لفتة؟ اختار الصنف واكتب العدد اللي عندك فعلًا وتكلفة الوحدة، والسبب «رصيد أول المدة». ونفس النموذج للجرد بعد كده: لو العدد أقل أو أكتر من المسجّل، الفرق بيتقيّد في حساب «فروقات الجرد».</p>
          <form action={countAction} className="card inline-form">
            <label>المخزن<select name="warehouseId" required>{whOptions}</select></label>
            <label>الصنف<select name="itemId" required>{itemOptions}</select></label>
            <label>العدد الفعلي<input name="counted" type="number" min={0} step="any" required /></label>
            <label>السبب<input name="reason" required placeholder="رصيد أول المدة" /></label>
            <label>تكلفة الوحدة (لو المخزن كان فاضي)<input name="unitCost" type="number" min={0} step="0.01" /></label>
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
