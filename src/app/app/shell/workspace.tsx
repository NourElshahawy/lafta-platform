// The frame of one product workspace: its name, how complete it is, its pages (only those the
// member may open), and the clear state when the product is off for the company, deferred on the
// platform, or the member has no access. The services refuse on their own too; this only explains.
//
// Design system of 2026-11-13 (D-REORG-003): a system with sections (the ERP) lists its sections in
// the side menu; the page shows which section it is in and that section's pages as pills, which
// wrap and never scroll sideways (D-UX-BACKOFFICE-001).
import Link from "next/link";
import { withOrg } from "@/server/kernel/db";
import { entryHref, MATURITY_AR, systemByKey, visibleLinks, workspaceState } from "@/modules/products/registry";
import { requireSession } from "../lib";
import { Icon } from "./icons";
import { WorkspaceFrame, type FrameLink } from "./workspace-frame";

export async function Workspace({ systemKey, children }: { systemKey: string; children: React.ReactNode }) {
  const s = systemByKey(systemKey)!;
  const { user, org } = await requireSession();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const open = new Set(visibleLinks(s, ctx.access).map((l) => l.href));
    return {
      state: workspaceState(s, ctx.access),
      // Every page of the system with whether this member may open it; which one is shown is read in the browser (workspace-frame.tsx).
      links: s.links.map((l): FrameLink => ({ href: l.href, labelAr: l.labelAr, groupAr: l.groupAr ?? null, open: open.has(l.href) })),
      entry: entryHref(s, ctx.access),
      manageOrg: ctx.access.grants.has("org.manage"),
    };
  });
  const stateBadge = (
    <span className={`state ${d.state === "off" || d.state === "deferred" ? "disabled" : s.maturity === "working" ? "posted" : "approved"}`}>
      {d.state === "deferred" ? "مؤجّل" : d.state === "off" ? "غير مفعّل للشركة" : MATURITY_AR[s.maturity]}
    </span>
  );
  if (d.state === "open") {
    return (
      <section className="workspace" aria-labelledby="ws-title">
        <WorkspaceFrame name={s.nameAr} entry={d.entry} links={d.links} badge={stateBadge}>{children}</WorkspaceFrame>
      </section>
    );
  }
  return (
    <section className="workspace" aria-labelledby="ws-title">
      <header className="ws-head">
        <h1 id="ws-title">{s.nameAr}</h1>
        {stateBadge}
      </header>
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
      ) : (
        <div className="card empty-state">
          <span className="tile-icon"><Icon name="alert" /></span>
          <p><strong>مالكش صلاحية على {s.nameAr}.</strong> لو محتاج تشتغل فيه، اطلب من مدير الشركة يديك الدور المناسب.</p>
          <Link className="button secondary" href="/app"><Icon name="home" />ارجع للوحة الشركة</Link>
        </div>
      )}
    </section>
  );
}
