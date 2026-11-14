import Link from "next/link";
import { notFound } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { getPage, getSite, pageVersions, SECTION_TYPES } from "@/modules/website/service";
import { Flash } from "../../../flash";
import { requireSession } from "../../../lib";
import { deletePageAction, draftAction, pageInfoAction, publishAction, restoreAction } from "../../actions";
import { SECTION_NAMES, SectionForm } from "../../section-form";

export default async function PageEditor({ params, searchParams }: { params: Promise<{ pageId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { pageId } = await params;
  const flash = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(pageId)) notFound();
  const { user, org } = await requireSession();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const site = await getSite(tx, ctx);
    if (!site) return null;
    const page = await getPage(tx, ctx, pageId).catch(() => null);
    if (!page) return null;
    return { site, page, versions: await pageVersions(tx, ctx, pageId), manage: ctx.access.grants.has("site.manage") };
  });
  if (!d) notFound();
  const { page, site } = d;
  const ro = !d.manage;
  const live = page.published !== null ? `/w/${site.slug}${page.path ? `/${page.path}` : ""}` : null;
  return (
    <>
      <Flash {...flash} />
      <p className="small"><Link href="/app/website">الموقع</Link></p>
      <h2>{page.title} <span className="muted small" dir="ltr">/{page.path}</span></h2>
      <div className="inline-form" style={{ marginTop: 0 }}>
        <Link className="button" href={`/app/website/preview/${page.id}`} target="_blank">معاينة المسودة ↗</Link>
        {live && site.isPublished && <a href={live} target="_blank" rel="noreferrer">الصفحة المنشورة ↗</a>}
        {!ro && (
          <form action={publishAction}><input type="hidden" name="pageId" value={page.id} />
            <button type="submit" disabled={!page.changed}>{page.changed ? "انشر التعديلات" : "مفيش تعديلات جديدة"}</button>
          </form>
        )}
      </div>
      {page.changed && <p className="muted small">فيه تعديلات في المسودة لسه مااتنشرتش.</p>}

      <h3>أجزاء الصفحة</h3>
      {page.draft.length === 0 && <p className="muted">الصفحة فاضية. ضيف جزء.</p>}
      {page.draft.map((s, i) => <SectionForm key={s.id} pageId={page.id} s={s} first={i === 0} last={i === page.draft.length - 1} disabled={ro} />)}
      {!ro && (
        <form action={draftAction} className="inline-form">
          <input type="hidden" name="pageId" value={page.id} /><input type="hidden" name="op" value="add" />
          <label>ضيف جزء<select name="sectionType">{SECTION_TYPES.map((t) => <option key={t} value={t}>{SECTION_NAMES[t]}</option>)}</select></label>
          <button className="secondary">ضيف</button>
        </form>
      )}

      {!ro && (
        <>
          <h3>بيانات الصفحة</h3>
          <form action={pageInfoAction} className="card inline-form">
            <input type="hidden" name="pageId" value={page.id} />
            <label>اسم الصفحة<input name="title" required defaultValue={page.title} /></label>
            <label>الترتيب في القائمة<input name="position" type="text" data-number="" inputMode="decimal" min={0} defaultValue={page.position} /></label>
            <label className="row"><input type="checkbox" name="showInNav" defaultChecked={page.showInNav} /> تظهر في القائمة</label>
            <button className="secondary">احفظ</button>
          </form>
          {page.path !== "" && (
            <form action={deletePageAction} className="inline-form"><input type="hidden" name="pageId" value={page.id} /><button className="secondary">امسح الصفحة</button></form>
          )}
        </>
      )}

      <h3>النسخ المنشورة</h3>
      {d.versions.length === 0 ? <p className="muted">لسه مااتنشرتش.</p> : (
        <table className="table">
          <thead><tr><th>النسخة</th><th>اتنشرت</th><th>بواسطة</th><th></th></tr></thead>
          <tbody>
            {d.versions.map((v) => (
              <tr key={v.version}>
                <td>{v.version}{v.version === page.publishedVersion && <span className="badge completed">الحالية</span>}</td>
                <td>{new Date(v.publishedAt).toLocaleString("ar-EG")}</td><td>{v.by ?? "—"}</td>
                <td>{!ro && v.version !== page.publishedVersion && (
                  <form action={restoreAction}><input type="hidden" name="pageId" value={page.id} /><input type="hidden" name="version" value={v.version} />
                    <button className="secondary">ارجع للنسخة دي</button></form>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
