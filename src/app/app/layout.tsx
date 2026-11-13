// The app frame (Track 2 prototype, not a final design): a side rail with the
// company, the branch being looked at, the company dashboard, the product
// workspaces this member can open, and settings; a top bar with search, quick
// actions and notifications. Everything shown comes from the member's
// permissions; pages and actions check again on the server.
import Link from "next/link";
import { CUSTOMER_READERS } from "@/modules/catalog/service";
import { LogoutButton } from "./logout-button";
import { withOrg } from "@/server/kernel/db";
import { unreadCount } from "@/modules/notifications/service";
import { planDashboard } from "@/modules/dashboard/adaptive";
import { getActivities } from "@/modules/orgs/service";
import { count, requireSession } from "./lib";
import { switchBranch, switchOrganization } from "./actions";
import { chosenBranch, navSystems, quickActions, roleHint, visibleBranches } from "./shell/context";
import { NavLink } from "./shell/nav-link";
import { AutoSubmitSelect } from "./shell/auto-submit-select";
import { CurrentPath } from "./shell/current-path";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, org, orgs } = await requireSession();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const vb = await visibleBranches(tx, ctx.access);
    const systems = navSystems(ctx.access);
    // Same order as the dashboard: products that fit the company's activities first (D-UX-ADAPT-001; order only, never access).
    const plan = planDashboard({
      activities: await getActivities(tx), systems: systems.map((s) => ({ key: s.system.key, state: s.state })),
      grants: { has: (p) => ctx.access.grants.has(p) }, setup: {}, actions: quickActions(ctx.access),
      figures: ctx.access.grants.has("dashboard.view"), owner: ctx.access.grants.has("org.manage"), bookingsToday: null,
    });
    const rank = new Map(plan.systems.map((s, i) => [s.key, i]));
    return {
      unread: await unreadCount(tx, ctx),
      systems: [...systems].sort((a, b) => (rank.get(a.system.key) ?? 99) - (rank.get(b.system.key) ?? 99)),
      quick: [...plan.primaryActions, ...plan.moreActions],
      role: roleHint(ctx.access),
      branches: vb,
      branch: await chosenBranch(vb.branches),
      manageOrg: ctx.access.grants.has("org.manage"),
      customers: CUSTOMER_READERS.some((p) => ctx.access.grants.has(p)),
      dashboard: ctx.access.grants.has("dashboard.view"),
    };
  });
  const open = d.systems.filter((s) => s.state === "open");
  const off = d.systems.filter((s) => s.state === "off");
  return (
    <div className="app">
      <input type="checkbox" id="nav-toggle" className="nav-toggle" aria-hidden="true" tabIndex={-1} />
      <aside className="rail" aria-label="التنقل">
        <div className="rail-head">
          <div className="rail-top">
            <Link href="/app" className="wordmark" aria-label="لفتة، لوحة الشركة">لفتة</Link>
            <label htmlFor="nav-toggle" className="menu-close" role="button" tabIndex={0} aria-label="اقفل القائمة">اقفل ✕</label>
          </div>
          {orgs.length > 1 ? (
            <form action={switchOrganization} className="rail-form">
              <label className="rail-label" htmlFor="org-switch">الشركة</label>
              <AutoSubmitSelect id="org-switch" name="orgId" defaultValue={org.id}>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </AutoSubmitSelect>
              <noscript><button type="submit" className="secondary">افتح</button></noscript>
            </form>
          ) : (
            <p className="rail-org">{org.name}</p>
          )}
          {d.branches.branches.length > 0 && (
            <form action={switchBranch} className="rail-form">
              <CurrentPath name="back" />
              <label className="rail-label" htmlFor="branch-switch">بتشوف</label>
              <AutoSubmitSelect id="branch-switch" name="branchId" defaultValue={d.branch?.id ?? ""}>
                <option value="">{d.branches.all ? "كل الفروع" : d.branches.branches.length > 1 ? "كل فروعي" : d.branches.branches[0]!.name}</option>
                {(d.branches.all || d.branches.branches.length > 1) && d.branches.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </AutoSubmitSelect>
              <noscript><button type="submit" className="secondary">اعرض</button></noscript>
            </form>
          )}
        </div>

        <nav className="rail-nav">
          <NavLink href="/app" className="rail-link">{d.dashboard ? "لوحة الشركة" : "الرئيسية"}</NavLink>
          {d.customers && <NavLink href="/app/customers" className="rail-link">العملاء</NavLink>}
          <NavLink href="/app/notifications" className="rail-link">
            الإشعارات{d.unread > 0 && <span className="count" aria-label={`${d.unread} جديدة`}>{count(Math.min(d.unread, 99))}</span>}
          </NavLink>

          {open.length > 0 && <p className="rail-group">أنظمة الشركة</p>}
          {open.map(({ system: s, entry }) => (
            <NavLink key={s.key} href={entry} match={s.href} className="rail-link">{s.nameAr}</NavLink>
          ))}
          <p className="rail-group">الإعدادات</p>
          {d.manageOrg && (
            <NavLink href="/app/settings/systems" className="rail-link">
              استكشف الأنظمة{off.length > 0 && <span className="count" aria-label={`${off.length} مش مفعّلة`}>{count(off.length)}</span>}
            </NavLink>
          )}
          <NavLink href="/app/settings" match="/app/settings" except={d.manageOrg ? "/app/settings/systems" : undefined} className="rail-link">الشركة والفريق</NavLink>
        </nav>

        <div className="rail-foot">
          <p className="small"><Link href="/app/settings/account" className="rail-user"><strong>{user.name}</strong></Link><br /><span className="muted">{d.role}</span></p>
          <LogoutButton />
        </div>
      </aside>
      <label htmlFor="nav-toggle" className="scrim" aria-hidden="true" />

      <div className="work">
        <header className="bar">
          <label htmlFor="nav-toggle" className="menu-btn" role="button" tabIndex={0}>القائمة</label>
          <form action="/app/search" method="get" className="search" role="search">
            <label htmlFor="q" className="sr-only">دوّر في الشركة</label>
            <input id="q" name="q" type="search" placeholder="دوّر: عميل، صنف، فاتورة، طلب…" minLength={2} maxLength={80} />
          </form>
          {d.quick.length > 0 && (
            <details className="quick">
              <summary>إجراء سريع</summary>
              <ul>{d.quick.map((q) => <li key={q.href}><Link href={q.href}>{q.labelAr}</Link></li>)}</ul>
            </details>
          )}
          <Link href="/app/notifications" className="bell" aria-label={d.unread ? `الإشعارات، ${d.unread} جديدة` : "الإشعارات"}>
            🔔{d.unread > 0 && <span className="dot">{count(Math.min(d.unread, 99))}</span>}
          </Link>
        </header>
        {d.branch && <p className="context-strip">بتشوف <strong>{d.branch.name}</strong> بس. <Link href="/app" className="small">(غيّره من القائمة)</Link></p>}
        <main className="page">{children}</main>
      </div>
    </div>
  );
}
