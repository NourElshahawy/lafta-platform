import { withOrg } from "@/server/kernel/db";
import { can } from "@/server/kernel/access";
import { listBranches } from "@/modules/orgs/service";
import { listOpsAssets, listWorkOrders, partOptions } from "@/modules/operations/service";
import { Flash } from "../../flash";
import { money, requireSession } from "../../lib";
import { createWorkOrderAction, issuePartAction, registerAssetAction, requestPartAction, workOrderStatusAction } from "../actions";
import { PART_STATUS, WO_STATUS } from "../labels";
import { OpsNav } from "../ops-nav";

export default async function MaintenancePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const branches = await listBranches(tx);
    const canWork = branches.some((b) => can(ctx.access, "ops.work", b.id));
    return {
      assets: await listOpsAssets(tx, ctx),
      orders: await listWorkOrders(tx, ctx),
      parts: canWork ? await partOptions(tx, ctx) : { items: [], warehouses: [] },
      manageBranches: branches.filter((b) => can(ctx.access, "ops.manage", b.id)),
      canWork,
      issue: ctx.access.grants.has("inventory.manage"),
    };
  });
  const open = d.assets.filter((a) => a.status !== "retired");
  return (
    <>
      <OpsNav />
      <Flash {...flash} />
      <h2>الصيانة والمعدات</h2>
      {d.assets.length === 0 ? <p className="muted">مفيش أجهزة متسجلة. سجّل الأجهزة اللي بتحتاج صيانة، زي التكييف أو كرسي الأسنان.</p> : (
        <table className="table">
          <thead><tr><th>الجهاز</th><th>الفرع</th><th>الحالة</th><th>آخر صيانة</th><th>الصيانة الجاية</th><th>آخر فحص</th></tr></thead>
          <tbody>
            {d.assets.map((a) => (
              <tr key={a.id}>
                <td>{a.name}{a.serial && <span className="muted small"> · {a.serial}</span>}{a.location && <div className="muted small">{a.location}</div>}</td>
                <td>{a.branchName}</td>
                <td>{a.status === "active" ? "شغال" : a.status === "out_of_service" ? <span className="badge" style={{ borderColor: "var(--danger)" }}>واقف للصيانة</span> : "اتشال"}</td>
                <td>{a.lastServiceOn ?? "—"}</td>
                <td>{a.nextServiceOn ?? "—"}{a.serviceDue && <span className="badge">ميعادها جه</span>}</td>
                <td>{a.lastInspection === "pass" ? "عدى" : a.lastInspection === "fail" ? "ماعداش" : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {d.canWork && open.length > 0 && (
        <form action={createWorkOrderAction} className="card inline-form">
          <label>الجهاز<select name="assetId">{open.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.branchName})</option>)}</select></label>
          <label>المشكلة<input name="problem" required placeholder="مثال: التكييف مش بيبرّد" /></label>
          <button type="submit">افتح أمر صيانة</button>
        </form>
      )}

      <h3>أوامر الصيانة</h3>
      {d.orders.length === 0 ? <p className="muted">مفيش أوامر صيانة.</p> : d.orders.map((w) => {
        const closed = w.status === "done" || w.status === "cancelled";
        return (
          <div key={w.id} className="card" style={{ marginBottom: 12 }}>
            <strong>{w.number}</strong> · {w.assetName} · {w.branchName} <span className="badge">{WO_STATUS[w.status]}</span>
            <p>{w.problem}{w.laborMinutes > 0 && <span className="muted small"> · {w.laborMinutes} دقيقة شغل</span>}</p>
            {w.parts.length > 0 && (
              <table className="table">
                <thead><tr><th>القطعة</th><th>الكمية</th><th>الحالة</th><th>التكلفة</th><th></th></tr></thead>
                <tbody>
                  {w.parts.map((p) => (
                    <tr key={p.id}>
                      <td>{p.itemName}</td><td>{p.qty}</td><td>{PART_STATUS[p.status]}</td><td>{p.cost === null ? "—" : money(p.cost)}</td>
                      <td>{p.status === "requested" && d.issue && <form action={issuePartAction}><input type="hidden" name="partId" value={p.id} /><button className="secondary">اصرفها من المخزن</button></form>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {!closed && d.canWork && (
              <>
                {d.parts.items.length > 0 && (
                  <form action={requestPartAction} className="inline-form">
                    <input type="hidden" name="workOrderId" value={w.id} />
                    <label>قطعة غيار<select name="itemId">{d.parts.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
                    <label>من مخزن<select name="warehouseId">{d.parts.warehouses.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                    <label>الكمية<input name="qty" type="text" data-number="" inputMode="decimal" min={1} defaultValue={1} /></label>
                    <button className="secondary">اطلب القطعة</button>
                  </form>
                )}
                <form action={workOrderStatusAction} className="inline-form">
                  <input type="hidden" name="workOrderId" value={w.id} />
                  <label>دقايق الشغل<input name="laborMinutes" type="text" data-number="" inputMode="decimal" min={0} defaultValue={0} /></label>
                  <label>ملاحظات<input name="notes" /></label>
                  {w.status === "open" && <button name="status" value="in_progress" className="secondary">بدأنا</button>}
                  <button name="status" value="done">خلصت الصيانة</button>
                  {d.manageBranches.some((b) => b.name === w.branchName) && <button name="status" value="cancelled" className="secondary">الغي</button>}
                </form>
              </>
            )}
          </div>
        );
      })}
      <p className="muted small">الفني بيطلب القطعة، وأمين المخزن بس هو اللي يصرفها. لما تتصرف بتخرج من المخزن بمتوسط التكلفة وتتقيّد مصروف صيانة.</p>

      {d.manageBranches.length > 0 && (
        <>
          <h3>سجّل جهاز</h3>
          <form action={registerAssetAction} className="card inline-form">
            <label>الجهاز<input name="name" required placeholder="مثال: تكييف الاستقبال" /></label>
            <label>الفرع<select name="branchId">{d.manageBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label>المكان<input name="location" /></label>
            <label>الرقم المسلسل<input name="serial" /></label>
            <label>صيانة كل كام يوم<input name="serviceEveryDays" type="text" data-number="" inputMode="decimal" min={1} placeholder="مثال: 90" /></label>
            <button type="submit">سجّل</button>
          </form>
        </>
      )}
    </>
  );
}
