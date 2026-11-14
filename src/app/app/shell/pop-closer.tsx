"use client";

// Menus that open from a button (<details class="pop">: quick actions, the person's menu) close
// when a choice is made, on a click outside, on Escape, and when the page changes. A <details>
// does none of that by itself. Mounted once in the frame; display only.
import { useEffect } from "react";
import { usePathname } from "next/navigation";

const open = () => [...document.querySelectorAll<HTMLDetailsElement>("details.pop[open]")];

export function PopCloser() {
  const path = usePathname();
  useEffect(() => { open().forEach((d) => { d.open = false; }); }, [path]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      for (const d of open()) {
        const inside = !!t && d.contains(t);
        // Outside: close. Inside: close when a link or a button of the panel was chosen (not the summary itself).
        if (!inside || (t!.closest(".pop-panel a, .pop-panel button") && !t!.closest("summary"))) d.open = false;
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      for (const d of open()) { d.open = false; d.querySelector<HTMLElement>("summary")?.focus(); }
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("click", onClick); document.removeEventListener("keydown", onKey); };
  }, []);
  return null;
}
