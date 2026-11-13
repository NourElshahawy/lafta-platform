// The frame of one product workspace: its name, how complete it is, its pages (only those the
// member may open), and the clear state when the product is off for the company, deferred on the
// platform, or the member has no access. The services refuse on their own too; this only explains.
//
// Design system of 2026-11-13 (D-REORG-003): a system with sections (the ERP) lists its sections in
// the side menu; the page shows which section it is in and that section's pages as pills, which
// wrap and never scroll sideways (D-UX-BACKOFFICE-001).
import Link from "next/link";
import { headers } from "next/headers";
import { withOrg } from "@/server/kernel/db";
import { entryHref, linkForPath, MATURITY_AR, systemByKey, visibleLinks, workspaceState } from "@/modules/products/registry";
import { requireSession } from "../lib";
import { NavLink } from "./nav-link";
import { Icon, iconFor } from "./icons";

export async function Workspace({ systemKey, children }: { systemKey: string; children: React.ReactNode }) {
  const s = systemByKey(systemKey)!;
  const { user, org } = await requireSession();
  const path = (await headers()).get("x-lafta-path") ?? s.href;
  const here = linkForPath(s, path);
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const links = visibleLinks(s, ctx.access);
    return {
      state: workspaceState(s, ctx.access),
      links,
      entry: entryHref(s, ctx.access),
      // This page of the workspace is not one the member may open.
      pageClosed: !!here && !links.includes(here),
      manageOrg: ctx.access.grants.has("org.manage"),
    };
  });
  const grouped = d.links.some((l) => l.groupAr) && d.links.length > 1;
  // The section this page belongs to, and that section's pages the member may open.
  const section = grouped && here?.groupAr ? here.groupAr : null;
  const sectionLinks = section ? d.links.filter((l) => l.groupAr === section) : [];
  const stateBadge = (
    <span className={`state ${d.state === "off" || d.state === "deferred" ? "disabled" : s.maturity === "working" ? "posted" : "approved"}`}>
      {d.state === "deferred" ? "مؤجّل" : d.state === "off" ? "غير مفعّل للشركة" : MATURITY_AR[s.maturity]}
    </span>
  );
  return (
    <section className="workspace" aria-labelledby="ws-title">
      {section && d.state === "open" ? (
        <>
          <p className="ws-eyebrow"><Link href={d.entry}>{s.nameAr}</Link> <Icon name="back" size={14} /> {section}</p>
          <header className="ws-head">
            <h1 id="ws-title">{section}</h1>
            {stateBadge}
          </header>
          {sectionLinks.length > 1 && (
            <nav className="ws-pills" aria-label={`صفحات ${section}`}>
              {sectionLinks.map((l) => <NavLink key={l.href} href={l.href} match={l.href} className="ws-pill"><Icon name={iconFor(l.href)} size={18} />{l.labelAr}</NavLink>)}
            </nav>
          )}
        </>
      ) : (
        <>
          <header className="ws-head">
            <h1 id="ws-title">{s.nameAr}</h1>
            {stateBadge}
          </header>
          {d.state === "open" && d.links.length > 1 && !grouped && (
            <nav className="ws-tabs" aria-label={`أقسام ${s.nameAr}`}>
              {d.links.map((l) => <NavLink key={l.href} href={l.href} className="ws-tab">{l.labelAr}</NavLink>)}
            </nav>
          )}
        </>
      )}
      {d.state === "deferred" ? (
        <div className="card empty-state">
          <span className="tile-icon"><Icon name="clock" /></span>
          <p><strong>{s.nameAr} مؤجّل على منصة لفتة دلوقتي.</strong> المنصة شغّالة حاليًا بنظامين: الحجوزات والمخازن والحسابات (ERP). بيانات {s.nameAr} محفوظة زي ما هي، ومحدش يقدر يفتحه (ولا من الروابط ولا من الـAPI) لحد ما يرجع.</p>
          {s.key === "ai" && <p>المصروفات وقراءة الفواتير مش مؤجّلين: <Link href="/app/erp/expenses">بقوا جوه المخازن والحسابات (ERP)</Link>.</p>}
          <Link className="button secondary" href="/app"><Icon name="home" />ارجع للوحة الشركة</Link>
        </div>
      ) : d.state === "off" ? (
        <div className="card empty-state">
          <span className="tile-icon"><Icon name="clock" /></span>
          <p><strong>{s.nameAr} مش مفعّل للشركة دي.</strong> بياناته محفوظة زي ما هي، بس محدش يقدر يفتحه أو يشتغل عليه (ولا من الروابط ولا من الـAPI) لحد ما يتفعّل تاني.</p>
          {d.manageOrg ? <Link className="button primary" href="/app/settings/systems">فعّله من الإعدادات</Link> : <p className="muted">اطلب من مالك الشركة يفعّله.</p>}
        </div>
      ) : d.state === "no_access" ? (
        <div className="card empty-state">
          <span className="tile-icon"><Icon name="alert" /></span>
          <p><strong>مالكش صلاحية على {s.nameAr}.</strong> لو محتاج تشتغل فيه، اطلب من مدير الشركة يديك الدور المناسب.</p>
          <Link className="button secondary" href="/app"><Icon name="home" />ارجع للوحة الشركة</Link>
        </div>
      ) : d.pageClosed ? (
        <div className="card empty-state">
          <span className="tile-icon"><Icon name="alert" /></span>
          <p><strong>صفحة «{here!.labelAr}» محتاجة صلاحية مش عندك.</strong> باقي {s.nameAr} مفتوح ليك من القائمة.</p>
          <Link className="button secondary" href={d.entry}>افتح {s.nameAr}</Link>
        </div>
      ) : (
        <div className={grouped ? "ws-body grouped" : "ws-body"}>
          <div className="ws-main">
            {s.gapsAr.length > 0 && (
              <details className="gaps">
                <summary>إيه اللي لسه مش متاح هنا ({s.gapsAr.length})</summary>
                <ul>{s.gapsAr.map((g) => <li key={g}>{g}</li>)}</ul>
              </details>
            )}
            {children}
          </div>
        </div>
      )}
    </section>
  );
}
