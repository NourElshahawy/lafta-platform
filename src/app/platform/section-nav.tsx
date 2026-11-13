"use client";

// The console's side menu: links to the parts of its one page. The part in view is marked, like a
// page in the company app's menu. On a phone, choosing a part closes the drawer. Display only.
import { useEffect, useState } from "react";
import { Icon, type IconName } from "../app/shell/icons";

export function SectionNav({ sections }: { sections: { id: string; label: string; icon: IconName }[] }) {
  const [here, setHere] = useState(sections[0]?.id ?? "");
  useEffect(() => {
    const els = sections.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const first = sections.find((s) => seen.get(s.id));
      if (first) setHere(first.id);
    }, { rootMargin: "-80px 0px -55% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [sections]);
  const close = () => {
    const t = document.getElementById("nav-toggle") as HTMLInputElement | null;
    if (t) t.checked = false;
  };
  return (
    <nav className="rail-nav" aria-label="أجزاء اللوحة">
      {sections.map((s) => (
        <a key={s.id} href={`#${s.id}`} className={`rail-link${here === s.id ? " here" : ""}`} aria-current={here === s.id ? "location" : undefined} title={s.label} onClick={() => { setHere(s.id); close(); }}>
          <Icon name={s.icon} /><span className="label">{s.label}</span>
        </a>
      ))}
    </nav>
  );
}
