// Importing items, customers and suppliers from a file (ERP phase 3, wave 1). Nothing here changes
// stock, balances, debts or the books: those are not imported in this wave (P3-DATA-IMPORT-002).
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { importableKinds, myBatches } from "@/modules/imports/service";
import { getOrganization } from "@/modules/orgs/service";
import { KIND_AR } from "@/modules/imports/fields";
import { IMPORT_LIMITS } from "@/modules/imports/files";
import { Flash } from "../../flash";
import { ifAllowed, requireSession } from "../../lib";
import { uploadImportAction } from "./actions";

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await ifAllowed(withOrg(user.id, org.id, async (tx, ctx) => ({ kinds: importableKinds(ctx), batches: await myBatches(tx, ctx), tz: (await getOrganization(tx)).timezone as string })));
  if (!d) {
    return (
      <>
        <div className="section-head"><h2>استيراد من ملف</h2></div>
        <p className="muted">الاستيراد محتاج صلاحية إضافة أصناف أو عملاء أو موردين. اطلبها من صاحب الشركة.</p>
      </>
    );
  }
  return (
    <>
      <Flash {...flash} />
      <div className="section-head"><h2>استيراد من ملف</h2></div>
      <p className="muted">
        ارفع ملف Excel (.xlsx) أو CSV فيه الأصناف أو العملاء أو الموردين من نظامك القديم. هتطابق الأعمدة، وتشوف الأخطاء والمتشابه، وتوافق
        على اللي يتضاف أو يتحدّث. مفيش حاجة بتتسجّل قبل موافقتك، والاستيراد ده مابيدخلش كميات مخزون ولا أرصدة ولا مديونيات.
      </p>
      <form action={uploadImportAction} className="card">
        <h3>ملف جديد</h3>
        <div className="field-grid">
          <label className="wide">الملف (.xlsx أو .csv، لحد 5 ميجا و{IMPORT_LIMITS.rows.toLocaleString("ar-EG")} سطر)
            <input name="file" type="file" required accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
          </label>
        </div>
        <p className="muted small">
          هنعرف من أسماء الأعمدة إذا كان الملف {d.kinds.map((k) => KIND_AR[k]).join(" أو ")}، وانت تأكد النوع أو تغيّره قبل أي فحص.
          لو الملف فيه أكتر من شيت، أو مش متأكدين من ترميزه، هنوريك أول السطور وتختار.
        </p>
        <details className="more-fields">
          <summary>إعدادات متقدمة</summary>
          <div className="field-grid">
            <label>ترميز ملف CSV
              <select name="encoding" defaultValue="auto">
                <option value="auto">تلقائي (ولو مش متأكدين هنسألك)</option>
                <option value="utf-8">UTF-8</option>
                <option value="windows-1256">ويندوز عربي (1256)</option>
              </select>
            </label>
          </div>
        </details>
        <p className="muted small">أول سطر في الملف لازم يكون أسماء الأعمدة. خلّي أعمدة الأكواد والباركود والتليفون «نص» (Text) في Excel علشان الأصفار اللي على الشمال ماتضيعش.</p>
        <button type="submit">ارفع الملف</button>
      </form>

      <h3>ملفاتك</h3>
      {d.batches.length === 0 ? <p className="muted">لسه مارفعتش ملفات.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>الملف</th><th>النوع</th><th>السطور</th><th>اتضاف</th><th>اتحدّث</th><th>مستني قرار</th><th>مرفوض</th><th>اترفع</th></tr></thead>
            <tbody>
              {d.batches.map((b) => {
                const c = b.counts;
                const waiting = (c.new ?? 0) + (c.possible ?? 0) + (c.existing ?? 0) + (c.pending ?? 0);
                return (
                  <tr key={b.id}>
                    <td><Link href={`/app/erp/import/${b.id}`}>{b.fileName}</Link></td>
                    <td>{b.kind ? KIND_AR[b.kind] : b.status === "choosing" ? "مستني اختيار الشيت أو الترميز" : "لسه ماتحددش"}</td>
                    <td>{b.rowCount.toLocaleString("ar-EG")}</td>
                    <td>{(c.imported ?? 0).toLocaleString("ar-EG")}</td>
                    <td>{(c.updated ?? 0).toLocaleString("ar-EG")}</td>
                    <td>{waiting.toLocaleString("ar-EG")}</td>
                    <td>{((c.invalid ?? 0) + (c.conflict ?? 0)).toLocaleString("ar-EG")}</td>
                    <td>{new Date(b.createdAt).toLocaleString("ar-EG", { timeZone: d.tz })}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
