// The frame of one product workspace: its name, how complete it is, its tabs
// (only those the member may open), and the clear state when the product is
// off for the company or the member has no access. The services refuse on
// their own too; this only explains.
import Link from "next/link";
import { headers } from "next/headers";
import { withOrg } from "@/server/kernel/db";
import { entryHref, linkForPath, MATURITY_AR, systemByKey, visibleLinks, workspaceState } from "@/modules/products/registry";
import { requireSession } from "../lib";
import { NavLink } from "./nav-link";

function SectionList({ groups, label, root, className }: { groups: { title: string | null; links: { labelAr: string; href: string }[] }[]; label: string; root: string; className?: string }) {
  return (
    <nav className={className} aria-label={label}>
      {groups.map((g) => (
        <div key={g.title ?? "top"} className="ws-group">
          {g.title && <p className="ws-group-title">{g.title}</p>}
          {g.links.map((l) => <NavLink key={l.href} href={l.href} match={l.href === root ? undefined : l.href} className="ws-link">{l.labelAr}</NavLink>)}
        </div>
      ))}
    </nav>
  );
}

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
  // The links the member may open, under their headings, in the registry's order.
  const groups: { title: string | null; links: typeof d.links }[] = [];
  for (const l of d.links) {
    const title = l.groupAr ?? null;
    const g = groups.find((x) => x.title === title);
    if (g) g.links.push(l); else groups.push({ title, links: [l] });
  }
  const grouped = d.links.some((l) => l.groupAr) && d.links.length > 1;
  return (
    <section className="workspace" aria-labelledby="ws-title">
      <header className="ws-head">
        <h1 id="ws-title">{s.nameAr}</h1>
        <span className={`state ${d.state === "off" || d.state === "deferred" ? "disabled" : s.maturity === "working" ? "posted" : "approved"}`}>
          {d.state === "deferred" ? "مؤجّل" : d.state === "off" ? "غير مفعّل للشركة" : MATURITY_AR[s.maturity]}
        </span>
      </header>
      {d.state === "open" && d.links.length > 1 && !grouped && (
        <nav className="ws-tabs" aria-label={`أقسام ${s.nameAr}`}>
          {d.links.map((l) => <NavLink key={l.href} href={l.href} className="ws-tab">{l.labelAr}</NavLink>)}
        </nav>
      )}
      {/* A workspace with many sections (ERP): the same links under headings. Wide screens show
          them as a side list; narrow ones as one "sections" menu that opens in place. Never a
          sideways-scrolling row (D-UX-BACKOFFICE-001). */}
      {d.state === "open" && grouped && (
        <details className="ws-menu">
          <summary>أقسام {s.nameAr}{here ? <>: <strong>{here.labelAr}</strong></> : null}</summary>
          <SectionList groups={groups} label={`أقسام ${s.nameAr}`} root={s.href} />
        </details>
      )}
      {d.state === "deferred" ? (
        <div className="card empty-state">
          <p><strong>{s.nameAr} مؤجّل على منصة لفتة دلوقتي.</strong> المنصة شغّالة حاليًا بنظامين: الحجوزات والمخازن والحسابات (ERP). بيانات {s.nameAr} محفوظة زي ما هي، ومحدش يقدر يفتحه (ولا من الروابط ولا من الـAPI) لحد ما يرجع.</p>
          {s.key === "ai" && <p>المصروفات وقراءة الفواتير مش مؤجّلين: <Link href="/app/erp/expenses">بقوا جوه المخازن والحسابات (ERP)</Link>.</p>}
          <Link className="button secondary" href="/app">ارجع للوحة الشركة</Link>
        </div>
      ) : d.state === "off" ? (
        <div className="card empty-state">
          <p><strong>{s.nameAr} مش مفعّل للشركة دي.</strong> بياناته محفوظة زي ما هي، بس محدش يقدر يفتحه أو يشتغل عليه (ولا من الروابط ولا من الـAPI) لحد ما يتفعّل تاني.</p>
          {d.manageOrg ? <Link className="button" href="/app/settings/systems">فعّله من الإعدادات</Link> : <p className="muted">اطلب من مالك الشركة يفعّله.</p>}
        </div>
      ) : d.state === "no_access" ? (
        <div className="card empty-state">
          <p><strong>مالكش صلاحية على {s.nameAr}.</strong> لو محتاج تشتغل فيه، اطلب من مدير الشركة يديك الدور المناسب.</p>
          <Link className="button secondary" href="/app">ارجع للوحة الشركة</Link>
        </div>
      ) : d.pageClosed ? (
        <div className="card empty-state">
          <p><strong>صفحة «{here!.labelAr}» محتاجة صلاحية مش عندك.</strong> باقي {s.nameAr} مفتوح ليك من الأقسام اللي فوق.</p>
          <Link className="button secondary" href={d.entry}>افتح {s.nameAr}</Link>
        </div>
      ) : (
        <div className={grouped ? "ws-body grouped" : "ws-body"}>
          {grouped && <SectionList groups={groups} label={`أقسام ${s.nameAr}`} root={s.href} className="ws-side" />}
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
