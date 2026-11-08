import { withOrg } from "@/server/kernel/db";
import { opsReport } from "@/modules/operations/service";
import { requireSession } from "../../lib";
import { OpsNav } from "../ops-nav";

const pct = (n: number | null) => (n === null ? "—" : `${n}٪`);

export default async function OpsReportsPage() {
  const { user, org } = await requireSession();
  const rows = await withOrg(user.id, org.id, (tx, ctx) => opsReport(tx, ctx));
  return (
    <>
      <OpsNav />
      <h2>تقارير التشغيل</h2>
      <p className="muted">آخر 30 يوم لكل فرع. المهام الملغية مش بتتحسب إنها خلصت.</p>
      <table className="table">
        <thead><tr><th>الفرع</th><th>مهام خلصت</th><th>في ميعادها</th><th>متأخرة دلوقتي</th><th>فحوصات</th><th>نسبة النجاح</th><th>حوادث مفتوحة</th><th>صيانة مفتوحة</th></tr></thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.branchId}>
              <td>{b.name}</td><td>{b.tasksDone}</td><td>{pct(b.onTimeRate)}</td><td>{b.tasksOverdue}</td>
              <td>{b.inspections}</td><td>{pct(b.inspectionPassRate)}</td><td>{b.openIncidents}</td><td>{b.openWorkOrders}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
