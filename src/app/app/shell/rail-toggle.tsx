"use client";

// Collapse or expand the side menu on wide screens (icons only when collapsed). A display preference
// in this browser only (src/app/theme.tsx sets it before the page paints). Phones use the drawer.
import { useEffect, useState } from "react";
import { RAIL_KEY } from "../../theme";

export function RailToggle() {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { setCollapsed(document.documentElement.getAttribute("data-rail") === "collapsed"); }, []);
  const toggle = () => {
    const next = !collapsed;
    if (next) document.documentElement.setAttribute("data-rail", "collapsed");
    else document.documentElement.removeAttribute("data-rail");
    try { localStorage.setItem(RAIL_KEY, next ? "collapsed" : "expanded"); } catch { /* private window */ }
    setCollapsed(next);
  };
  return (
    <button type="button" className="rail-toggle" aria-pressed={collapsed} aria-label={collapsed ? "كبّر القائمة" : "صغّر القائمة"} title={collapsed ? "كبّر القائمة" : "صغّر القائمة"} onClick={toggle}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <rect x="3.5" y="4" width="17" height="16" rx="3" /><path d="M14.5 4v16" />{/* RTL: the menu sits on the right, so collapsing points right and expanding points left. */}
        {collapsed ? <path d="M10 10l-2 2 2 2" /> : <path d="M8 10l2 2-2 2" />}
      </svg>
    </button>
  );
}
