"use client";

// Two manners every form on the platform shares (independent test of phase 1, 2026-11-14):
//
// 1. Numbers typed with an Arabic keyboard. A browser's number field drops «٢٣» without a word,
//    and the form then sent an empty amount. Here the digits are turned into 23 as they are
//    typed or pasted, so the person sees the number they meant and the server receives it.
// 2. The browser's own «Please fill out this field» is in the browser's language. The same
//    checks now speak Arabic.
//
// Mounted once in the root layout. It changes no rule: required, min, max and step stay the
// form's own.
import { useEffect } from "react";
import { HAS_ARABIC_NUMBER, toLatin } from "./app/shell/digits";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const isField = (t: EventTarget | null): t is Field =>
  t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;

/** A field that holds a number: type=number, or a text field marked as numeric/decimal (not a phone). */
const isNumeric = (t: EventTarget | null): t is HTMLInputElement =>
  t instanceof HTMLInputElement && (t.type === "number" || (t.type === "text" && (t.inputMode === "decimal" || t.inputMode === "numeric")));

function insert(el: HTMLInputElement, text: string): void {
  const before = el.value;
  let done = false;
  try { done = document.execCommand("insertText", false, text); } catch { done = false; }
  if (done && el.value !== before) return;
  // The browser refused the edit command: put the digits at the end, and tell React.
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  set?.call(el, before + text);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function message(el: Field): string {
  const v = el.validity;
  if (v.valueMissing) {
    if (el instanceof HTMLSelectElement) return "اختار من القايمة.";
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) return "لازم تختار ده علشان تكمّل.";
    return "الخانة دي مطلوبة. اكتب فيها.";
  }
  if (v.badInput) return "اكتب رقم صحيح.";
  if (v.typeMismatch) return el instanceof HTMLInputElement && el.type === "email" ? "اكتب الإيميل بالشكل الصحيح، مثال: name@example.com" : "الصيغة مش صحيحة.";
  if (v.rangeUnderflow) return `أقل قيمة مسموحة ${(el as HTMLInputElement).min}.`;
  if (v.rangeOverflow) return `أكبر قيمة مسموحة ${(el as HTMLInputElement).max}.`;
  if (v.stepMismatch) return "الرقم ده فيه كسور أكتر من المسموح هنا.";
  if (v.tooShort) return `اكتب ${(el as HTMLInputElement).minLength} حروف على الأقل.`;
  if (v.tooLong) return `أقصى عدد حروف ${(el as HTMLInputElement).maxLength}.`;
  if (v.patternMismatch) return el.title || "الصيغة مش صحيحة.";
  return "";
}

export function FormManners() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (!isNumeric(e.target) || e.key.length !== 1 || !HAS_ARABIC_NUMBER.test(e.key)) return;
      e.preventDefault();
      insert(e.target, toLatin(e.key));
    };
    const onBeforeInput = (e: InputEvent) => {
      if (!isNumeric(e.target)) return;
      const data = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
      if (!data || !HAS_ARABIC_NUMBER.test(data)) return;
      e.preventDefault();
      insert(e.target, toLatin(data));
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!isNumeric(e.target)) return;
      const data = e.clipboardData?.getData("text/plain") ?? "";
      if (!data || !HAS_ARABIC_NUMBER.test(data)) return;
      e.preventDefault();
      insert(e.target, toLatin(data).trim());
    };
    // The browser's validation bubble, in Arabic. The custom text is cleared as soon as the
    // field changes, and before each new check, so a corrected field is never still «invalid».
    const onInvalid = (e: Event) => {
      if (!isField(e.target)) return;
      const el = e.target;
      el.setCustomValidity("");
      if (el.validity.valid) return;
      const text = message(el);
      if (text) { el.setCustomValidity(text); el.dataset.arMsg = "1"; }
    };
    const clear = (e: Event) => { if (isField(e.target) && e.target.dataset.arMsg) { e.target.setCustomValidity(""); delete e.target.dataset.arMsg; } };
    const onClick = (e: MouseEvent) => {
      const b = e.target instanceof Element ? e.target.closest("button, input[type=submit]") : null;
      const form = (b as HTMLButtonElement | null)?.form;
      if (!form) return;
      for (const el of Array.from(form.elements)) if (isField(el) && el.dataset.arMsg) { el.setCustomValidity(""); delete el.dataset.arMsg; }
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("beforeinput", onBeforeInput, true);
    document.addEventListener("paste", onPaste, true);
    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("input", clear, true);
    document.addEventListener("change", clear, true);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("beforeinput", onBeforeInput, true);
      document.removeEventListener("paste", onPaste, true);
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("input", clear, true);
      document.removeEventListener("change", clear, true);
      document.removeEventListener("click", onClick, true);
    };
  }, []);
  return null;
}
