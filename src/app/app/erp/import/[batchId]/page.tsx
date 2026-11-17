// One import file: map the columns, check, review (new, existing with differences, similar, refused),
// decide, import the decided rows, download the outcome of every row. ERP phase 3, wave 1.
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { AppError } from "@/server/kernel/errors";
import { batchView, ROW_STATE_AR, type BatchView, type Change, type RowState, type RowView } from "@/modules/imports/service";
import { KIND_AR, type ItemData } from "@/modules/imports/fields";
import { Flash } from "../../../flash";
import { ifAllowed, money, requireSession } from "../../../lib";
import { chooseFileAction, importAction, mapAndCheckAction, reviewAction } from "../actions";

/** The real first rows of a file option (a sheet, an encoding), exactly as they would be read. */
function Preview({ rows }: { rows: string[][] }) {
  if (!rows.length) return null;
  return (
    <div className="table-wrap">
      <table className="table preview-table">
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => (i === 0 ? <th key={j}>{c}</th> : <td key={j}>{c}</td>))}</tr>)}</tbody>
      </table>
    </div>
  );
}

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
        <span className="muted">{v.kind ? KIND_AR[v.kind] : "النوع لسه ماتحددش"} · {v.rowCount.toLocaleString("ar-EG")} سطر · {v.format === "xlsx" ? `Excel${v.sheet ? ` (شيت «${v.sheet}»)` : ""}` : `CSV${v.encoding ? ` (${v.encoding})` : ""}`}</span>
      </div>

      {v.status === "choosing" && v.choices && (
        <form action={chooseFileAction} className="card">
          <input type="hidden" name="batchId" value={v.id} />
          {v.choices.sheets && (
            <>
              <h3>اختار الشيت</h3>
              <p className="muted">الملف فيه أكتر من شيت فيه بيانات، ومش هنفترض إن الأول هو المطلوب. ده أول كام سطر من كل شيت.</p>
              {v.choices.sheets.options.map((o) => (
                <fieldset key={o.name} className="choice-option" disabled={!!o.error || o.rows === 0}>
                  <label className="check"><input type="radio" name="sheet" value={o.name} required /> <strong>{o.name}</strong> <span className="muted">· {o.error ? "مش مقروء" : o.rows === 0 ? "فاضي" : `${o.rows.toLocaleString("ar-EG")} سطر`}</span></label>
                  {o.error && <p className="muted small">{o.error}</p>}
                  <Preview rows={o.preview} />
                </fieldset>
              ))}
            </>
          )}
          {v.choices.encoding && (
            <>
              <h3>اختار ترميز الملف</h3>
              <p className="muted">مش متأكدين من ترميز الملف. بص على أول السطور بكل ترميز واختار اللي الحروف العربي فيه مقروءة. الأحرف مش بتتصلّح من نفسها: لو الاتنين شكلهم غلط، احفظ الملف من Excel كـ«CSV UTF-8» وارفعه تاني.</p>
              {v.choices.encoding.options.map((o) => (
                <fieldset key={o.encoding} className="choice-option" disabled={!!o.error}>
                  <label className="check"><input type="radio" name="encoding" value={o.encoding} required /> <strong>{o.encoding === "utf-8" ? "UTF-8" : "ويندوز عربي (1256)"}</strong>{o.broken && <span className="state disabled"> الحروف شكلها مش سليمة</span>}</label>
                  {o.error && <p className="muted small">{o.error}</p>}
                  <Preview rows={o.preview} />
                </fieldset>
              ))}
            </>
          )}
          <div className="form-actions"><button type="submit">اقرا الملف باختياري</button></div>
        </form>
      )}

      {v.ignoredColumns.length > 0 && (
        <p className="flash error" role="status">الأعمدة دي شكلها كميات أو أرصدة أو مديونيات، ومش هتتقرا خالص في الاستيراد ده: {v.ignoredColumns.map((c) => `«${c}»`).join("، ")}. الأرصدة الافتتاحية والمديونيات ليها خطوة لوحدها بعدين.</p>
      )}

      {v.status !== "choosing" && (
      <form action={mapAndCheckAction} className="card">
        <h3>١. نوع البيانات ومطابقة الأعمدة</h3>
        {frozen && <p className="muted">الاستيراد بدأ من الملف ده، فالنوع والمطابقة اتقفلوا. لو محتاج تغيّرهم ارفع الملف تاني.</p>}
        <input type="hidden" name="batchId" value={v.id} />
        <div className="field-grid">
          <label className="wide">الملف ده فيه
            <select name="kind" required defaultValue={v.kind ?? ""} disabled={frozen}>
              <option value="" disabled>اختار: أصناف أو عملاء أو موردين</option>
              {v.kinds.map((k) => <option key={k} value={k}>{KIND_AR[k]}</option>)}
            </select>
          </label>
        </div>
        {!frozen && (
          <p className="muted small">
            {v.kindConfirmed ? "النوع ده انت أكّدته." : v.kind && v.kind === v.suggestedKind ? `ده اقتراح من أسماء الأعمدة (${v.kindSignals[v.kind].slice(0, 4).map((h) => `«${h}»`).join("، ")}). أكّده بـ«احفظ وافحص»، أو غيّره.` : v.suggestedKind && !v.kinds.includes(v.suggestedKind) ? `الأعمدة شكلها ${KIND_AR[v.suggestedKind]}، ودي مش من صلاحياتك.` : "ماقدرناش نعرف النوع من أسماء الأعمدة (أو فيها علامات لأكتر من نوع). اختاره بنفسك."}
            {" "}لو غيّرت النوع، هنعرض خانات النوع الجديد الأول، ومفيش حاجة بتتفحص قبل ما تراجعها.
          </p>
        )}
        {v.kind && <div className="field-grid">
          {v.fields.filter((f) => v.kind !== "items" || f.key !== "taxPercent" || v.vatRegistered).map((f) => (
            <label key={f.key}>{f.ar}{f.required ? " *" : ""}
              <select name={`map.${f.key}`} defaultValue={v.mapping[f.key] !== undefined ? String(v.mapping[f.key]) : ""} disabled={frozen}>
                <option value="">— مش موجود في الملف —</option>
                {v.header.map((h, i) => <option key={i} value={i}>{h || `(عمود ${i + 1} من غير اسم)`}</option>)}
              </select>
            </label>
          ))}
        </div>}
        {v.kind === "items" && <p className="muted small">كل باركود ليه وحدة (قطعة، كرتونة...). الوحدة اسم بس: مفيش تحويل بين الكرتونة والقطعة، ومفيش سعر ولا مخزون بيتغيّر بسببها. لو مفيش وحدة للباركود، بياخد وحدة الصنف.</p>}
        {!frozen && <div className="form-actions"><button type="submit">{v.kind ? (v.status === "checked" ? "احفظ وافحص تاني" : "احفظ وافحص الملف") : "استخدم النوع ده"}</button></div>}
      </form>
      )}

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
