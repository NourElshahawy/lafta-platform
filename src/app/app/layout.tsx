// The app frame (design system of 2026-11-13, D-REORG-003; tokens PROPOSED, Q-DESIGN-02): a side
// menu with the logo, the company, the branch being looked at, the company dashboard and the
// systems this member can open (the ERP's sections are listed in the menu itself); a top bar with
// search, notifications, the main quick action and the person's menu. Everything shown comes from
// the member's permissions; pages and actions check again on the server.
import Link from "next/link";
import { CUSTOMER_READERS } from "@/modules/catalog/service";
import { LogoutButton } from "./logout-button";
import { withOrg } from "@/server/kernel/db";
import { unreadCount } from "@/modules/notifications/service";
import { planDashboard } from "@/modules/dashboard/adaptive";
import { getActivities } from "@/modules/orgs/service";
import { visibleLinks } from "@/modules/products/registry";
import { count, requireSession } from "./lib";
import { switchBranch, switchOrganization } from "./actions";
import { chosenBranch, navSystems, quickActions, roleHint, visibleBranches } from "./shell/context";
import { NavLink } from "./shell/nav-link";
import { AutoSubmitSelect } from "./shell/auto-submit-select";
import { CurrentPath } from "./shell/current-path";
import { Icon, iconFor } from "./shell/icons";
import { Brand } from "./shell/brand";
import { RailToggle } from "./shell/rail-toggle";
import { ThemeFollowDevice, ThemeToggle } from "./shell/theme-toggle";

export const dynamic = "force-dynamic";

/** A system's sections for the menu: the links the member may open, under their headings. */
type Section = { title: string; href: string; paths: string[] };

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
    const sections: Record<string, Section[]> = {};
    for (const s of systems) {
      if (s.state !== "open") continue;
      const list: Section[] = [];
      for (const l of visibleLinks(s.system, ctx.access)) {
        if (!l.groupAr) continue;
        const g = list.find((x) => x.title === l.groupAr);
        if (g) g.paths.push(l.href); else list.push({ title: l.groupAr, href: l.href, paths: [l.href] });
      }
      if (list.length) sections[s.system.key] = list;
    }
    return {
      unread: await unreadCount(tx, ctx),
      systems: [...systems].sort((a, b) => (rank.get(a.system.key) ?? 99) - (rank.get(b.system.key) ?? 99)),
      sections,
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
  const [main, ...more] = d.quick;
  return (
    <div className="app">
      <input type="checkbox" id="nav-toggle" className="nav-toggle" aria-hidden="true" tabIndex={-1} />
      <aside className="rail" aria-label="التنقل">
        <div className="rail-head">
          <div className="rail-top">
            <Link href="/app" className="brand" aria-label="لفتة، لوحة الشركة"><Brand /></Link>
            <RailToggle />
            <label htmlFor="nav-toggle" className="menu-close" role="button" tabIndex={0} aria-label="اقفل القائمة"><Icon name="close" /></label>
          </div>
          <div className="org-card" title={org.name}>
            <span className="tile-icon"><Icon name="store" /></span>
            <div className="org-card-text">
              <span className="org-card-name">{org.name}</span>
              <span className="org-card-sub">{d.role}</span>
            </div>
            {orgs.length > 1 && (
              <>
                <Icon name="chevron" className="org-chev" />
                <form action={switchOrganization} className="org-switch">
                  <label className="sr-only" htmlFor="org-switch">غيّر الشركة</label>
                  <AutoSubmitSelect id="org-switch" name="orgId" defaultValue={org.id}>
                    {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </AutoSubmitSelect>
                  <noscript><button type="submit" className="secondary">افتح</button></noscript>
                </form>
              </>
            )}
          </div>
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
          <NavLink href="/app" className="rail-link" title={d.dashboard ? "لوحة الشركة" : "الرئيسية"}><Icon name="home" /><span className="label">{d.dashboard ? "لوحة الشركة" : "الرئيسية"}</span></NavLink>
          {open.map(({ system: s, entry, links }) => (
            <div key={s.key} className="rail-system">
              {/* A system with sections (the ERP): its overview (when the member may open it), then each
                  section, in the menu itself. Without sections: one link to the system. */}
              {!d.sections[s.key] ? (
                <NavLink href={entry} match={s.href} className="rail-link" title={s.nameAr}><Icon name={iconFor(s.href)} /><span className="label">{s.nameAr}</span></NavLink>
              ) : links.some((l) => l.href === s.href) ? (
                <NavLink href={s.href} className="rail-link" title={s.nameAr}><Icon name="layers" /><span className="label">{s.nameAr}</span></NavLink>
              ) : (
                <p className="rail-group">{s.nameAr}</p>
              )}
              {d.sections[s.key]?.map((g) => (
                <NavLink key={g.title} href={g.href} paths={g.paths} className="rail-link sub" title={g.title}><Icon name={iconFor(g.href)} /><span className="label">{g.title}</span></NavLink>
              ))}
            </div>
          ))}
          {d.customers && <NavLink href="/app/customers" className="rail-link" title="العملاء"><Icon name="users" /><span className="label">العملاء</span></NavLink>}
        </nav>

        {/* Settings and the account stay at the foot; only the list above scrolls when it is long. */}
        <div className="rail-foot">
          {d.manageOrg && (
            <NavLink href="/app/settings/systems" className="rail-link" title="استكشف الأنظمة">
              <Icon name="grid" /><span className="label">استكشف الأنظمة</span>{off.length > 0 && <span className="count" aria-label={`${off.length} مش مفعّلة`}>{count(off.length)}</span>}
            </NavLink>
          )}
          <NavLink href="/app/settings" match="/app/settings" except={d.manageOrg ? ["/app/settings/systems", "/app/settings/account"] : ["/app/settings/account"]} className="rail-link" title="الشركة والفريق"><Icon name="settings" /><span className="label">الشركة والفريق</span></NavLink>
          <NavLink href="/app/settings/account" className="rail-link rail-account" title={user.name}>
            <span className="avatar"><Icon name="user" size={18} /></span>
            <span className="label"><strong>{user.name}</strong><small>{d.role}</small></span>
          </NavLink>
        </div>
      </aside>
      <label htmlFor="nav-toggle" className="scrim" aria-hidden="true" />

      <div className="work">
        <header className="bar">
          <label htmlFor="nav-toggle" className="menu-btn" role="button" tabIndex={0} aria-label="القائمة"><Icon name="menu" /></label>
          <form action="/app/search" method="get" className="search" role="search">
            <label htmlFor="q" className="sr-only">دوّر في الشركة</label>
            <Icon name="search" />
            <input id="q" name="q" type="search" placeholder="دوّر: عميل، صنف، فاتورة، طلب…" minLength={2} maxLength={80} />
          </form>
          <div className="bar-actions">
            <ThemeToggle />
            <Link href="/app/notifications" className="icon-btn bell" aria-label={d.unread ? `الإشعارات، ${d.unread} جديدة` : "الإشعارات"}>
              <Icon name="bell" />{d.unread > 0 && <span className="dot">{count(Math.min(d.unread, 99))}</span>}
            </Link>
            {main && (
              <div className="split quick">
                <Link className="button" href={main.href} aria-label={main.labelAr}><Icon name="plus" /><span className="label-long">{main.labelAr}</span></Link>
                {more.length > 0 && (
                  <details className="pop">
                    <summary aria-label="إجراءات سريعة تانية"><Icon name="chevron" /></summary>
                    <ul className="pop-panel">{more.map((q) => <li key={q.href}><Link href={q.href}><Icon name={iconFor(q.href)} />{q.labelAr}</Link></li>)}</ul>
                  </details>
                )}
              </div>
            )}
            <details className="pop">
              <summary className="user-chip" aria-label={`حسابك: ${user.name}`}>
                <span className="avatar"><Icon name="user" /></span>
                <span className="user-name">{user.name}</span>
                <Icon name="chevron" className="chev" />
              </summary>
              <div className="pop-panel">
                <p className="pop-head"><strong>{user.name}</strong>{d.role}</p>
                <Link href="/app/settings/account"><Icon name="user" />حسابك وكلمة السر</Link>
                <Link href="/app/notifications"><Icon name="bell" />الإشعارات{d.unread > 0 && <span className="count">{count(Math.min(d.unread, 99))}</span>}</Link>
                <ThemeFollowDevice />
                <LogoutButton />
              </div>
            </details>
          </div>
        </header>
        {d.branch && <p className="context-strip">بتشوف <strong>{d.branch.name}</strong> بس. <Link href="/app" className="small">(غيّره من القائمة)</Link></p>}
        <main className="page">{children}</main>
      </div>
    </div>
  );
}
