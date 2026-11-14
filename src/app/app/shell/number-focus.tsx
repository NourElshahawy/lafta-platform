"use client";

// Number fields: entering one selects what is in it, so typing replaces it. A field that starts
// with 0 (or 1) used to keep that digit in front of what was typed («025», founder review of
// 2026-11-14). A real 0 stays a value like any other: it is only replaced when the person types.
// The mouse wheel no longer changes a focused number by accident. Mounted once in the frame.
import { useEffect } from "react";

export function NumberFocus() {
  useEffect(() => {
    // Number fields are text fields marked data-number (see form-manners.tsx).
    const isNumber = (t: EventTarget | null): t is HTMLInputElement => t instanceof HTMLInputElement && (t.type === "number" || t.dataset.number !== undefined);
    const onFocus = (e: FocusEvent) => { if (isNumber(e.target)) { const el = e.target; requestAnimationFrame(() => { try { el.select(); } catch { /* not selectable */ } }); } };
    const onWheel = (e: WheelEvent) => { if (isNumber(e.target) && document.activeElement === e.target) e.target.blur(); };
    document.addEventListener("focusin", onFocus);
    document.addEventListener("wheel", onWheel, { passive: true });
    return () => { document.removeEventListener("focusin", onFocus); document.removeEventListener("wheel", onWheel); };
  }, []);
  return null;
}
