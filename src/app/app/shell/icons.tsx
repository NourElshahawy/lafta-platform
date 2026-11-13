// LAFTA's line icons (design system, D-REORG-003): drawn for LAFTA, no icon library and no
// third-party artwork. 24×24, 1.8px stroke in the text colour. Always decorative: every control
// keeps its words, so icons are hidden from screen readers.
const PATHS = {
  home: ["M3.5 10.5 12 3.5l8.5 7", "M5.5 9.2V20h13V9.2", "M10 20v-5.5h4V20"],
  cart: ["M3 4h2.2l2.1 10.1a1.6 1.6 0 0 0 1.6 1.3h8.4a1.6 1.6 0 0 0 1.6-1.2L20.6 8H6.1", "circle:9.2,19.3,1.3", "circle:17,19.3,1.3"],
  box: ["M12 3.2 20 7.6v8.8L12 20.8 4 16.4V7.6z", "M4.3 7.8 12 12.2l7.7-4.4", "M12 12.2v8.4"],
  truck: ["M3 6.5h10.5v9.5H3z", "M13.5 9.5h4l3 3.4V16h-7", "circle:7,18,1.7", "circle:17,18,1.7"],
  coins: ["M5 7c0-1.4 3.1-2.5 7-2.5s7 1.1 7 2.5-3.1 2.5-7 2.5S5 8.4 5 7z", "M5 7v4.5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V7", "M5 11.5V16c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-4.5"],
  chart: ["M4 20h16", "M7.5 16.5v-4", "M12 16.5V8", "M16.5 16.5v-6.5"],
  settings: ["circle:12,12,3.2", "M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"],
  calendar: ["M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v12A1.5 1.5 0 0 1 19 20.5H5A1.5 1.5 0 0 1 3.5 19V7A1.5 1.5 0 0 1 5 5.5z", "M3.5 10h17", "M8 3.5v4", "M16 3.5v4"],
  users: ["circle:9,8.2,3.2", "M3.5 19.2c.7-3.1 2.9-4.9 5.5-4.9s4.8 1.8 5.5 4.9", "M15.6 5.3a3 3 0 0 1 0 5.6", "M17.3 14.5c1.7.6 2.8 2.2 3.2 4.7"],
  bell: ["M6.2 16.5V11a5.8 5.8 0 0 1 11.6 0v5.5l1.6 1.8H4.6z", "M10 20.6a2.1 2.1 0 0 0 4 0"],
  search: ["circle:11,11,6.4", "M20 20l-4.4-4.4"],
  plus: ["M12 5v14", "M5 12h14"],
  chevron: ["M6.5 9.5 12 15l5.5-5.5"],
  back: ["M19 12H5", "M11 6l-6 6 6 6"],
  logout: ["M14.5 4H18a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3.5", "M9.5 16 5.5 12l4-4", "M5.5 12H15"],
  user: ["circle:12,8.3,3.6", "M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6"],
  receipt: ["M6 3.5h12v17l-3-2-3 2-3-2-3 2z", "M9 8.5h6", "M9 12h6", "M9 15.5h3"],
  wallet: ["M5 6h13.5A1.5 1.5 0 0 1 20 7.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A2 2 0 0 1 3.5 18V7.5A1.5 1.5 0 0 1 5 6z", "M16 13h2.2", "M3.5 9.5H20"],
  check: ["circle:12,12,8.6", "M8.2 12.4l2.6 2.6 5-5.2"],
  alert: ["M12 4.2 20.8 19H3.2z", "M12 10v4", "M12 16.6v.4"],
  store: ["M4.2 9.3 5.6 4.5h12.8l1.4 4.8", "M4.2 9.3a2.6 2.6 0 0 0 5.2 0 2.6 2.6 0 0 0 5.2 0 2.6 2.6 0 0 0 5.2 0", "M5.4 11.6V20h13.2v-8.4", "M10 20v-4.4h4V20"],
  grid: ["M4.5 4.5h6v6h-6z", "M13.5 4.5h6v6h-6z", "M4.5 13.5h6v6h-6z", "M13.5 13.5h6v6h-6z"],
  file: ["M7 3.5h7l4.5 4.5v12.5H7z", "M14 3.5V8h4.5", "M9.5 13h6", "M9.5 16.5h4"],
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  close: ["M6 6l12 12", "M18 6 6 18"],
  clock: ["circle:12,12,8.6", "M12 7.5V12l3 2"],
  layers: ["M12 4 20.5 8.5 12 13 3.5 8.5z", "M3.5 12.5 12 17l8.5-4.5", "M3.5 16.5 12 21l8.5-4.5"],
  return: ["M9 7H5V3", "M5.4 7A8 8 0 1 1 4 12"],
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={`icon${className ? ` ${className}` : ""}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name].map((d, i) => {
        if (d.startsWith("circle:")) {
          const [cx, cy, r] = d.slice(7).split(",").map(Number);
          return <circle key={i} cx={cx} cy={cy} r={r} />;
        }
        return <path key={i} d={d} />;
      })}
    </svg>
  );
}

/** LAFTA's mark: a lime rounded square with a charcoal tag. Drawn for LAFTA. */
export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true" focusable="false">
      <rect width="34" height="34" rx="10" fill="#D4F04A" />
      <path d="M10.5 9.5h13a2.5 2.5 0 0 1 2.5 2.5v8.5a2.5 2.5 0 0 1-2.5 2.5H17l-4.5 3.5V23h-2a2.5 2.5 0 0 1-2.5-2.5V12a2.5 2.5 0 0 1 2.5-2.5z" fill="#1C1C1A" />
      <rect x="13.5" y="13.5" width="7" height="5" rx="1.6" fill="#D4F04A" />
    </svg>
  );
}

/** Which icon a page or a quick action gets, by its address. */
export function iconFor(href: string): IconName {
  if (href === "/app") return "home";
  if (href.startsWith("/app/bookings") || href.startsWith("/app/setup")) return "calendar";
  if (href.startsWith("/app/erp/pos") || href.startsWith("/app/erp/sales")) return "cart";
  if (href.startsWith("/app/erp/returns")) return "return";
  if (href.startsWith("/app/erp/items") || href.startsWith("/app/erp/stock") || href.startsWith("/app/erp/manufacturing")) return "box";
  if (href.startsWith("/app/erp/purchases")) return "truck";
  if (href.startsWith("/app/erp/expenses")) return "wallet";
  if (href.startsWith("/app/erp/treasury") || href.startsWith("/app/erp/payroll") || href.startsWith("/app/erp/assets")) return "coins";
  if (href.startsWith("/app/erp/reports")) return "chart";
  if (href.startsWith("/app/erp")) return "layers";
  if (href.startsWith("/app/customers")) return "users";
  if (href.startsWith("/app/notifications")) return "bell";
  if (href.startsWith("/app/settings/team")) return "users";
  if (href.startsWith("/app/settings/systems")) return "grid";
  if (href.startsWith("/app/settings")) return "settings";
  return "file";
}
