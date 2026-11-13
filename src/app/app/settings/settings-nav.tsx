// The settings pages' head: the sections as tabs (the same names, links and permissions as before:
// each page still says in place what a member may not see), then the page's title and a short line.
// Design polish of 2026-11-13: tabs instead of a row of underlined links; the current one in lime.
import { NavLink } from "../shell/nav-link";
import { TabStrip } from "../shell/tab-strip";
import { Icon, type IconName } from "../shell/icons";

const TABS: { href: string; label: string; icon: IconName; match?: string }[] = [
  { href: "/app/settings", label: "الإعدادات", icon: "settings" },
  { href: "/app/settings/company", label: "بيانات الشركة", icon: "store" },
  { href: "/app/settings/team", label: "الفريق والصلاحيات", icon: "users", match: "/app/settings/team" },
  { href: "/app/settings/systems", label: "أنظمة الشركة", icon: "grid" },
  { href: "/app/settings/products", label: "الفروع في المنتجات", icon: "layers" },
  { href: "/app/settings/integrations", label: "الربط مع خدمات تانية", icon: "file" },
  { href: "/app/settings/plan", label: "باقة لفتة", icon: "receipt" },
  { href: "/app/notifications", label: "الإشعارات", icon: "bell" },
  { href: "/app/settings/account", label: "حسابي وكلمة السر", icon: "user" },
];

export function SettingsNav({ title, lead, children }: { title?: string; lead?: React.ReactNode; /** Actions at the end of the title row. */ children?: React.ReactNode }) {
  return (
    <>
      <TabStrip label="الإعدادات" className="settings-tabs">
        {TABS.map((t) => (
          <NavLink key={t.href} href={t.href} match={t.match} className="tab">
            <Icon name={t.icon} size={17} />
            <span>{t.label}</span>
          </NavLink>
        ))}
      </TabStrip>
      {title && (
        <header className="page-head">
          <div className="page-head-text">
            <h1>{title}</h1>
            {lead && <p className="page-lead">{lead}</p>}
          </div>
          {children && <div className="page-head-actions">{children}</div>}
        </header>
      )}
    </>
  );
}
