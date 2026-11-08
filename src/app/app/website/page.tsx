import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { getSite, listPages, siteSummary } from "@/modules/website/service";
import { Flash } from "../flash";
import { count, requireSession } from "../lib";
import { createPageAction, saveSiteAction } from "./actions";

const ACCENT_NAMES: Record<string, string> = { lime: "أخضر ليموني", teal: "تركواز", blue: "أزرق", rose: "وردي", amber: "عسلي" };

export default async function WebsitePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { user, org } = await requireSession();
  const flash = await searchParams;
  const d = await withOrg(user.id, org.id, async (tx, ctx) => ({
    site: await getSite(tx, ctx), pages: await listPages(tx, ctx), summary: await siteSummary(tx, ctx),
    manage: ctx.access.grants.has("site.manage"),
  }));
  const s = d.site;
  return (
    <>
      <Flash {...flash} />
      <h2>الموقع</h2>
      {s && (
        <div className="stats">
          <div className="card stat main"><div className="value">{s.isPublished ? "منشور" : "مش منشور"}</div><div className="label">{s.isPublished ? <a href={`/w/${s.slug}`} target="_blank" rel="noreferrer">افتح الموقع ↗</a> : "الزوار مش شايفينه"}</div></div>
          <div className="card stat"><div className="value">{count(d.summary.pages)}</div><div className="label">صفحة منشورة{d.summary.unpublishedChanges ? ` · ${count(d.summary.unpublishedChanges)} فيها تعديلات مش منشورة` : ""}</div></div>
          <div className="card stat"><div className="value">{count(d.summary.leads30d)}</div><div className="label">رسالة من الموقع آخر 30 يوم (في CRM)</div></div>
        </div>
      )}
      {s && (
        <>
          <h3>الصفحات</h3>
          <table className="table">
            <thead><tr><th>الصفحة</th><th>العنوان</th><th>الحالة</th><th></th></tr></thead>
            <tbody>
              {d.pages.map((p) => (
                <tr key={p.id}>
                  <td><Link href={`/app/website/pages/${p.id}`}>{p.title}</Link></td>
                  <td dir="ltr">/{p.path}</td>
                  <td>{p.published === null ? <span className="badge">مش منشورة</span> : p.changed ? <span className="badge">فيها تعديلات مش منشورة</span> : <span className="badge completed">منشورة · نسخة {p.publishedVersion}</span>}</td>
                  <td><Link href={`/app/website/pages/${p.id}`}>عدّل</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
          {d.manage && (
            <form action={createPageAction} className="card inline-form">
              <label>صفحة جديدة<input name="title" required placeholder="مثال: مين إحنا" /></label>
              <label>العنوان (إنجليزي)<input name="path" required pattern="[a-z0-9][a-z0-9\-]{0,38}[a-z0-9]?" placeholder="about" dir="ltr" /></label>
              <button type="submit">اعمل الصفحة</button>
            </form>
          )}
        </>
      )}
      {d.manage ? (
        <>
          <h3>{s ? "إعدادات الموقع" : "اعمل موقعك"}</h3>
          {!s && <p className="muted">هنعملك صفحة رئيسية فيها عنوان وخدماتك وطريقة التواصل، وانت تعدّلها براحتك قبل ما تنشرها.</p>}
          <form action={saveSiteAction} className="card" style={{ maxWidth: 560 }}>
            <label>اسم الموقع<input name="name" required defaultValue={s?.name ?? org.name} /></label>
            <label>عنوان الموقع (حروف إنجليزي صغيرة وأرقام وشرطة)<input name="slug" required pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]" defaultValue={s?.slug ?? ""} dir="ltr" placeholder="dr-sara-clinic" /></label>
            <label>اللون<select name="accent" defaultValue={s?.accent ?? "lime"}>{Object.entries(ACCENT_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>التليفون<input name="phone" defaultValue={s?.phone ?? ""} /></label>
            <label>واتساب<input name="whatsapp" defaultValue={s?.whatsapp ?? ""} placeholder="01xxxxxxxxx" dir="ltr" /></label>
            <label>العنوان<input name="address" defaultValue={s?.address ?? ""} /></label>
            <label>المواعيد<input name="hours" defaultValue={s?.hours ?? ""} placeholder="مثال: كل يوم من 10 الصبح لـ 10 بالليل ما عدا الجمعة" /></label>
            <label>وصف قصير لجوجل<input name="seoDescription" maxLength={300} defaultValue={s?.seoDescription ?? ""} /></label>
            {s && <label className="row"><input type="checkbox" name="isPublished" defaultChecked={s.isPublished} /> الموقع منشور</label>}
            <button type="submit">{s ? "احفظ" : "اعمل الموقع"}</button>
          </form>
          <p className="muted small">ربط دومين خاص (زي www.example.com) محتاج إعداد DNS، وده هيتعمل مع التكاملات. لحد ده الموقع بيبقى على /w/{s?.slug ?? "your-site"}.</p>
        </>
      ) : !s && <p className="muted">لسه مفيش موقع.</p>}
    </>
  );
}
