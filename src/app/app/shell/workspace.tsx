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
  return (
    <section className="workspace" aria-labelledby="ws-title">
      <header className="ws-head">
        <h1 id="ws-title">{s.nameAr}</h1>
        <span className={`state ${d.state === "off" ? "disabled" : s.maturity === "working" ? "posted" : "approved"}`}>
          {d.state === "off" ? "غير مفعّل للشركة" : MATURITY_AR[s.maturity]}
        </span>
      </header>
      {d.state === "open" && d.links.length > 1 && (
        <nav className="ws-tabs" aria-label={`أقسام ${s.nameAr}`}>
          {d.links.map((l) => <NavLink key={l.href} href={l.href} className="ws-tab">{l.labelAr}</NavLink>)}
        </nav>
      )}
      {d.state === "off" ? (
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
        <>
          {s.gapsAr.length > 0 && (
            <details className="gaps">
              <summary>إيه اللي لسه مش متاح هنا ({s.gapsAr.length})</summary>
              <ul>{s.gapsAr.map((g) => <li key={g}>{g}</li>)}</ul>
            </details>
          )}
          {children}
        </>
      )}
    </section>
  );
}
