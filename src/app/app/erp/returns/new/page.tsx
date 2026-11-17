import { randomUUID } from "node:crypto";
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { returnableLines, type ReturnKind } from "@/modules/returns/service";
import { Flash } from "../../../flash";
import { count, errorMessage, money, requireSession } from "../../../lib";
import { ErpNav } from "../../erp-nav";
import { createReturnAction } from "../actions";
import { RETURN_KIND_AR } from "../labels";

const KINDS: ReturnKind[] = ["pos_sale", "sales_order", "supplier"];

export default async function NewReturnPage({ searchParams }: { searchParams: Promise<{ kind?: string; source?: string; ok?: string; error?: string }> }) {
  const q = await searchParams;
  const kind = KINDS.find((k) => k === q.kind) ?? "pos_sale";
  const { user, org } = await requireSession();
  let d;
  try {
    d = await withOrg(user.id, org.id, (tx, ctx) => returnableLines(tx, ctx, kind, q.source ?? ""));
  } catch (e) {
    return <><ErpNav /><section className="card"><p>{errorMessage(e)}</p><Link href="/app/erp/returns">ارجع للمرتجعات</Link></section></>;
  }
  const open = d.lines.filter((l) => l.returnable > 0);
  return (
    <>
      <ErpNav />
      <Flash ok={q.ok} error={q.error} />
      <h2>{RETURN_KIND_AR[kind]} عن {d.label} <bdi dir="ltr">{d.number}</bdi></h2>
      {open.length === 0 ? <p className="muted">مفيش حاجة فاضلة ترجع من المستند ده.</p> : (
        <form action={createReturnAction} className="card stack">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="sourceId" value={q.source} />
          <input type="hidden" name="formKey" value={randomUUID()} />
          <div className="table-wrap"><table className="table form-lines">
            <thead><tr><th>الصنف</th><th>{kind === "supplier" ? "اتفوتر" : "اتباع"}</th><th>رجع قبل كده</th><th>يرجع كام</th>{kind !== "supplier" && <th>حالته</th>}</tr></thead>
            <tbody>
              {open.map((l) => (
                <tr key={l.sourceLineId}>
                  <td data-label="الصنف">{l.name} <span className="muted small">({money(l.unitPrice)} لل{l.unit})</span><input type="hidden" name="lineId" value={l.sourceLineId} /></td>
                  <td data-label={kind === "supplier" ? "اتفوتر" : "اتباع"}>{count(l.qty)} {l.unit}</td><td data-label="رجع قبل كده">{count(l.returned)}</td>
                  <td data-label="يرجع كام"><input name={`qty_${l.sourceLineId}`} type="text" data-number="" inputMode="decimal" min={0} step="any" max={l.returnable} placeholder={`لحد ${count(l.returnable)}`} aria-label={`الكمية الراجعة من ${l.name}`} /></td>
                  {kind !== "supplier" && (
                    <td data-label="حالته">
                      <select name={`cond_${l.sourceLineId}`} defaultValue="inspect" aria-label="حالة الصنف">
                        <option value="inspect">محتاج فحص</option><option value="sellable">سليم ويتباع تاني</option><option value="damaged">تالف</option>
                      </select>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table></div>
          <label>السبب<input name="reason" required minLength={3} placeholder="مثلًا: العميل اشترى زيادة" /></label>
          <button type="submit">اعمل المرتجع (مسودة)</button>
          <p className="muted small">المبلغ بيتحسب من سعر المستند الأصلي وخصمه وضريبته، مش من السعر الحالي.</p>
        </form>
      )}
    </>
  );
}
