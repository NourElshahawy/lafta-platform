// One import file: map the columns, check, review (new, existing with differences, similar, refused),
// decide, import the decided rows, download the outcome of every row. ERP phase 3, wave 1.
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { AppError } from "@/server/kernel/errors";
import { batchView, ROW_STATE_AR, type BatchView, type Change, type RowState, type RowView } from "@/modules/imports/service";
import { KIND_AR, type ItemData } from "@/modules/imports/fields";
import { Flash } from "../../../flash";
import { ifAllowed, money, requireSession } from "../../../lib";
import { importAction, mapAndCheckAction, reviewAction } from "../actions";

const TABS: (RowState | "decided")[] = ["possible", "existing", "new", "conflict", "invalid", "unchanged", "decided", "imported", "updated", "skipped"];
const TAB_AR: Record<string, string> = { ...ROW_STATE_AR, possible: "متشابه", existing: "موجود وفيه فروق", new: "جديد", conflict: "تعارض", invalid: "بيانات غلط", unchanged: "موجود من غير فروق", decided: "اتقرر ومستني التنفيذ", imported: "اتضاف", updated: "اتحدّث", skipped: "اتخطّى" };
const DECISION_AR: Record<string, string> = { create: "هيتضاف", update: "هيتحدّث", skip: "هيتخطّى", later: "بعدين" };

function showValue(c: Change, v: string | number | null): string {
  if (v === null) return "—";
  if (c.field === "salePrice" || c.field === "refCost") return money(Number(v));
  if (c.field === "taxBp") return `${Number(v) / 100}٪`;
  return String(v);
}

function RowSummary({ r, kind }: { r: RowView; kind: BatchView["kind"] }) {
  if (!r.data) return <span className="muted">{r.cells.filter(Boolean).slice(0, 4).join(" · ")}</span>;
  if (kind === "items") {
    const d = r.data as ItemData;
    return <span>{d.name}{d.sku ? <span className="muted"> · كود <bdi dir="ltr">{d.sku}</bdi></span> : null}{d.salePrice !== null ? <span className="muted"> · {money(d.salePrice)}</span> : null}{d.barcodes.length ? <span className="muted"> · باركود {d.barcodes.map((b) => <span key={b.code}><bdi dir="ltr">{b.code}</bdi>{b.unit ? ` (${b.unit})` : ""} </span>)}</span> : null}</span>;
  }
  const d = r.data as { name: string; phone?: string | null; email?: string | null; taxId?: string | null };
  return <span>{d.name}{d.phone ? <span className="muted"> · <bdi dir="ltr">{d.phone}</bdi></span> : null}{d.email ? <span className="muted"> · <bdi dir="ltr">{d.email}</bdi></span> : null}{d.taxId ? <span className="muted"> · ضريبي <bdi dir="ltr">{d.taxId}</bdi></span> : null}</span>;
}

function Decide({ batchId, show, rowId, action, label, candidate, secondary }: { batchId: string; show: string; rowId?: string; action: string; label: string; candidate?: string; secondary?: boolean }) {
  return (
    <form action={reviewAction} className="inline-form">
      <input type="hidden" name="batchId" value={batchId} />
      <input type="hidden" name="show" value={show} />
      <input type="hidden" name="action" value={action} />
      {rowId && <input type="hidden" name="rowId" value={rowId} />}
      {candidate && <input type="hidden" name="candidate" value={candidate} />}
      <button type="submit" className={secondary ? "secondary" : undefined}>{label}</button>
    </form>
  );
}

export default async function ImportBatchPage({ params, searchParams }: { params: Promise<{ batchId: string }>; searchParams: Promise<{ ok?: string; error?: string; show?: string }> }) {
  const { user, org } = await requireSession();
  const { batchId } = await params;
  const sp = await searchParams;
  const want = TABS.includes(sp.show as RowState) ? (sp.show as RowState | "decided") : null;
  // Another person's file, another company's, or an address that names none: said in place, never the error screen.
  const first = await ifAllowed(withOrg(user.id, org.id, (tx, ctx) => batchView(tx, ctx, batchId, null)))
    .catch((e) => { if (e instanceof AppError && e.status === 404) return null; throw e; });
  if (!first) return <><Link href="/app/erp/import">رجوع للاستيراد</Link><p className="muted">الملف ده مش موجود، أو مش من ملفاتك.</p></>;
  const show = want ?? (first.status === "checked" ? TABS.find((t) => t !== "decided" && (first.counts[t] ?? 0) > 0) ?? null : null);
  const v = show ? await withOrg(user.id, org.id, (tx, ctx) => batchView(tx, ctx, batchId, show)) : first;
  const frozen = !!v.startedAt;
  const showKey = show ?? "";
  return (
    <>
      <Flash ok={sp.ok} error={sp.error} />
      <p><Link href="/app/erp/import">← كل الملفات</Link></p>
      <div className="section-head">
        <h2>{v.fileName}</h2>
        <span className="muted">{KIND_AR[v.kind]} · {v.rowCount.toLocaleString("ar-EG")} سطر · {v.format === "xlsx" ? `Excel${v.sheet ? ` (شيت «${v.sheet}»)` : ""}` : `CSV${v.encoding ? ` (${v.encoding})` : ""}`}</span>
      </div>
      {v.ignoredColumns.length > 0 && (
        <p className="flash error" role="status">الأعمدة دي شكلها كميات أو أرصدة أو مديونيات، ومش هتتقرا خالص في الاستيراد ده: {v.ignoredColumns.map((c) => `«${c}»`).join("، ")}. الأرصدة الافتتاحية والمديونيات ليها خطوة لوحدها بعدين.</p>
      )}

      <form action={mapAndCheckAction} className="card">
        <h3>١. مطابقة الأعمدة</h3>
        {frozen && <p className="muted">الاستيراد بدأ من الملف ده، فالمطابقة اتقفلت. لو محتاج تغيّرها ارفع الملف تاني.</p>}
        <input type="hidden" name="batchId" value={v.id} />
        <div className="field-grid">
          {v.fields.filter((f) => v.kind !== "items" || f.key !== "taxPercent" || v.vatRegistered).map((f) => (
            <label key={f.key}>{f.ar}{f.required ? " *" : ""}
              <select name={`map.${f.key}`} defaultValue={v.mapping[f.key] !== undefined ? String(v.mapping[f.key]) : ""} disabled={frozen}>
                <option value="">— مش موجود في الملف —</option>
                {v.header.map((h, i) => <option key={i} value={i}>{h || `(عمود ${i + 1} من غير اسم)`}</option>)}
              </select>
            </label>
          ))}
        </div>
        {v.kind === "items" && <p className="muted small">كل باركود ليه وحدة (قطعة، كرتونة...). الوحدة اسم بس: مفيش تحويل بين الكرتونة والقطعة، ومفيش سعر ولا مخزون بيتغيّر بسببها. لو مفيش وحدة للباركود، بياخد وحدة الصنف.</p>}
        {!frozen && <button type="submit">{v.status === "checked" ? "احفظ وافحص تاني" : "احفظ وافحص الملف"}</button>}
      </form>

      {v.status === "checked" && (
        <>
          <h3>٢. المراجعة</h3>
          <nav className="tabs" aria-label="حالات السطور">
            {TABS.map((t) => {
              const n = t === "decided" ? v.toRun : v.counts[t] ?? 0;
              if (!n) return null;
              return <Link key={t} href={`/app/erp/import/${v.id}?show=${t}`} aria-current={show === t ? "page" : undefined}>{TAB_AR[t]} ({n.toLocaleString("ar-EG")})</Link>;
            })}
          </nav>
          <div className="row-actions">
            {(v.counts.new ?? 0) > 0 && <Decide batchId={v.id} show={showKey} action="createAllNew" label={`وافق على إضافة كل الجديد (${(v.counts.new ?? 0).toLocaleString("ar-EG")})`} />}
            {((v.counts.existing ?? 0) + (v.counts.unchanged ?? 0)) > 0 && <Decide batchId={v.id} show={showKey} action="skipAllExisting" label="تخطّى كل الموجود" secondary />}
            {((v.counts.invalid ?? 0) + (v.counts.conflict ?? 0)) > 0 && <Decide batchId={v.id} show={showKey} action="skipAllUnresolved" label="تخطّى كل المرفوض" secondary />}
          </div>
          {show && (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>السطر</th><th>البيانات</th><th>التفاصيل</th><th>القرار</th></tr></thead>
                <tbody>
                  {v.rows.map((r) => (
                    <tr key={r.id}>
                      <td>{r.rowNo}</td>
                      <td><RowSummary r={r} kind={v.kind} /></td>
                      <td>
                        {r.matchName && <div>نفس: <strong>{r.matchName}</strong></div>}
                        {r.changes.length > 0 && <ul className="small">{r.changes.map((c, i) => <li key={i}>{c.ar}: {showValue(c, c.from)} ← {showValue(c, c.to)}</li>)}</ul>}
                        {r.issues.length > 0 && <ul className="small">{r.issues.map((x, i) => <li key={i}>{x.ar}</li>)}</ul>}
                        {r.state === "possible" && r.candidates.length > 0 && <div className="small">شبه: {r.candidates.map((c) => c.label).join("، ")}</div>}
                      </td>
                      <td>
                        {r.decision && <div className="state approved">{DECISION_AR[r.decision]}</div>}
                        {!["imported", "updated", "skipped"].includes(r.state) && (
                          <div className="row-actions">
                            {r.state === "new" && <Decide batchId={v.id} show={showKey} rowId={r.id} action="create" label="ضيف" />}
                            {r.state === "existing" && <Decide batchId={v.id} show={showKey} rowId={r.id} action="update" label="حدّث" />}
                            {r.state === "possible" && r.candidates.map((c) => <Decide key={c.key} batchId={v.id} show={showKey} rowId={r.id} action="same" candidate={"id" in c.candidate ? `id:${c.candidate.id}` : `row:${c.candidate.row}`} label={`نفس «${c.label}»`} />)}
                            {r.state === "possible" && <Decide batchId={v.id} show={showKey} rowId={r.id} action="different" label="مختلف" secondary />}
                            {["new", "possible", "existing"].includes(r.state) && r.decision !== "later" && <Decide batchId={v.id} show={showKey} rowId={r.id} action="later" label="بعدين" secondary />}
                            {r.decision !== "skip" && <Decide batchId={v.id} show={showKey} rowId={r.id} action="skip" label="تخطّي" secondary />}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {v.total > v.rows.length && <p className="muted small">ظاهر أول {v.rows.length.toLocaleString("ar-EG")} من {v.total.toLocaleString("ar-EG")}. القرارات الجماعية فوق بتشمل الكل؛ والتقرير فيه كل السطور.</p>}
            </div>
          )}

          <form action={importAction} className="card">
            <h3>٣. التنفيذ</h3>
            <p className="muted">بيتنفّذ بس السطور اللي قررت فيها «ضيف» أو «حدّث» أو «تخطّي». كل سطر بيتفحص تاني لحظة التنفيذ؛ لو حاجة اتغيّرت من وقت المراجعة بيرجع للمراجعة ومش بيتنفّذ.</p>
            <input type="hidden" name="batchId" value={v.id} />
            <button type="submit" disabled={v.toRun === 0}>{frozen ? "كمّل التنفيذ" : "نفّذ القرارات"}</button>
            <span className="muted small"> ({v.toRun.toLocaleString("ar-EG")} سطر مستني التنفيذ)</span>
          </form>
          <p><a href={`/app/erp/import/${v.id}/report`} download>نزّل تقرير كل السطور (CSV)</a> · <span className="muted small">صلّح المرفوض في الملف وارفعه تاني: اللي اتضاف قبل كده هيظهر «موجود» ومش هيتكرر.</span></p>
        </>
      )}
    </>
  );
}
