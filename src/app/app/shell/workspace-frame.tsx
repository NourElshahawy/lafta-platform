"use client";

// The part of a workspace that depends on the page being shown: its section's title, the pills of
// that section's pages, and the word when this page needs a permission the member lacks. It reads
// the address in the browser: the workspace sits in a layout, and a layout is not drawn again when
// the person moves between its pages, so a title computed on the server stayed on the first page's
// section (the treasury under «المشتريات والموردون», founder review of 2026-11-14).
// Display only: what is listed was filtered by permission on the server; pages check again.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NavLink } from "./nav-link";
import { Icon, iconFor } from "./icons";

export interface FrameLink { href: string; labelAr: string; groupAr: string | null; /** The member may open it. */ open: boolean }

export function WorkspaceFrame({ name, entry, links, badge, children }: {
  name: string; entry: string; links: FrameLink[]; badge: React.ReactNode; children: React.ReactNode;
}) {
  const path = usePathname();
  const here = [...links].filter((l) => path === l.href || path.startsWith(l.href + "/")).sort((a, b) => b.href.length - a.href.length)[0];
  const open = links.filter((l) => l.open);
  const grouped = open.some((l) => l.groupAr) && open.length > 1;
  const section = grouped && here?.groupAr ? here.groupAr : null;
  const sectionLinks = section ? open.filter((l) => l.groupAr === section) : [];
  const closed = !!here && !here.open;
  return (
    <>
      {section ? (
        <>
          <p className="ws-eyebrow"><Link href={entry}>{name}</Link> <Icon name="back" size={14} /> {section}</p>
          <header className="ws-head">
            <h1 id="ws-title">{section}</h1>
            {badge}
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
            <h1 id="ws-title">{name}</h1>
            {badge}
          </header>
          {open.length > 1 && !grouped && (
            <nav className="ws-tabs" aria-label={`أقسام ${name}`}>
              {open.map((l) => <NavLink key={l.href} href={l.href} className="ws-tab">{l.labelAr}</NavLink>)}
            </nav>
          )}
        </>
      )}
      {closed ? (
        <div className="card empty-state">
          <span className="tile-icon"><Icon name="alert" /></span>
          <p><strong>صفحة «{here!.labelAr}» محتاجة صلاحية مش عندك.</strong> باقي {name} مفتوح ليك من القائمة.</p>
          <Link className="button secondary" href={entry}>افتح {name}</Link>
        </div>
      ) : (
        <div className={grouped ? "ws-body grouped" : "ws-body"}>
          <div className="ws-main">{children}</div>
        </div>
      )}
    </>
  );
}
