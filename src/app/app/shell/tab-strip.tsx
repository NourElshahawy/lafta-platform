"use client";

// A row of tabs (pills). On wide screens they wrap; on a phone they stay on one line and the row
// scrolls sideways inside itself (never the page), with the current tab brought into view.
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

export function TabStrip({ label, className = "", children }: { label: string; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const path = usePathname();
  useEffect(() => {
    const nav = ref.current;
    if (!nav || nav.scrollWidth <= nav.clientWidth + 1) return;
    const here = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (!here) return;
    // Centre the current tab inside the row. Only the row moves; the page keeps its place.
    const n = nav.getBoundingClientRect();
    const h = here.getBoundingClientRect();
    nav.scrollBy({ left: h.left + h.width / 2 - (n.left + n.width / 2) });
  }, [path]);
  return (
    <nav ref={ref} className={`tab-row ${className}`.trim()} aria-label={label}>
      {children}
    </nav>
  );
}
