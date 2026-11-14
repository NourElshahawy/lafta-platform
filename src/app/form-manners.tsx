"use client";

// Two manners every form on the platform shares (independent tests of phase 1, 2026-11-14):
//
// 1. Number fields. A browser's number field does not take «٢٣», and while a number is
//    unfinished («12.» on the way to «12.50») it reports an EMPTY value: «١٢٫٥٠» typed key by
//    key became 50. (Switching the field to text only while typing does not hold: React puts a
//    field's `type` back after every change.) So amounts and quantities are TEXT fields marked
//    `data-number`, with a numeric keypad. What is typed is kept exactly as text, Arabic digits
//    and marks shown as Latin ones, unfinished states left alone. The field's own min, max and
//    step are applied here with the rules a number field has (numberProblem), so no amount or
//    quantity rule is looser or different, and nothing is rounded. The server checks again.
// 2. The browser's own «Please fill out this field» is in the browser's language. The same
//    checks now speak Arabic.
//
// Mounted once in the root layout.
import { useEffect } from "react";
import { editNumberText, finishNumberText, numberProblem, pastedNumber } from "./app/shell/digits";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const isField = (t: EventTarget | null): t is Field =>
  t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
const isNumber = (t: EventTarget | null): t is HTMLInputElement => t instanceof HTMLInputElement && t.dataset.number !== undefined;
const negative = (el: HTMLInputElement) => el.min === "" || Number(el.min) < 0;
const setValue = (el: HTMLInputElement, v: string) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, v);

/** What is wrong with a number field's text by its own min / max / step, in words; "" when nothing is. */
function numberMessage(el: HTMLInputElement): string {
  switch (numberProblem(el.value, { min: el.getAttribute("min"), max: el.getAttribute("max"), step: el.getAttribute("step") })) {
    case "bad": return "اكتب رقم صحيح.";
    case "under": return `أقل قيمة مسموحة ${el.getAttribute("min")}.`;
    case "over": return `أكبر قيمة مسموحة ${el.getAttribute("max")}.`;
    case "step": return el.getAttribute("step") && el.getAttribute("step") !== "1" ? "الرقم ده فيه كسور أكتر من المسموح هنا." : "هنا رقم صحيح من غير كسور.";
    default: return "";
  }
}

/** Keeps the field's validity in step with its text, so a form with a wrong number is not sent. */
function judge(el: HTMLInputElement): void {
  el.setCustomValidity(numberMessage(el));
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
    // ---- number fields
    let refused: HTMLInputElement | null = null;
    // Runs before React reads the field (capture, on the document), so a controlled field gets the cleaned text.
    const onInput = (e: Event) => {
      if (!isNumber(e.target)) return;
      const el = e.target;
      const next = editNumberText(el.value, el.selectionStart ?? el.value.length, { negative: negative(el) });
      if (next.value !== el.value) { setValue(el, next.value); try { el.setSelectionRange(next.caret, next.caret); } catch { /* not selectable */ } }
      judge(el);
    };
    // A paste must be one whole number; otherwise it is refused, never cut down to its digits.
    const onPaste = (e: ClipboardEvent) => {
      if (!isNumber(e.target)) return;
      const el = e.target;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      const whole = start === 0 && end === el.value.length;
      const num = pastedNumber(text, { negative: negative(el) });
      const merged = num === null ? null : whole ? num : el.value.slice(0, start) + num + el.value.slice(end);
      e.preventDefault();
      if (merged === null || !/^-?\d*\.?\d*$/.test(merged)) {
        el.setCustomValidity("اللي لصقته مش رقم. اكتب الرقم أو الصق رقم بس.");
        refused = el; el.reportValidity(); refused = null;
        // The field still holds what it held: judge that again once the note has been shown.
        setTimeout(() => judge(el), 2500);
        return;
      }
      setValue(el, merged);
      const caret = whole ? merged.length : start + num!.length;
      try { el.setSelectionRange(caret, caret); } catch { /* not selectable */ }
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    // Leaving the field: an unfinished «12.» is 12 and «.5» is 0.5 (the same amount, written whole).
    const onFocusOut = (e: FocusEvent) => {
      if (!isNumber(e.target)) return;
      const el = e.target;
      const v = finishNumberText(el.value);
      if (v !== el.value && numberProblem(el.value, {}) !== "bad") { setValue(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); }
      judge(el);
    };
    /** Before a form is sent: every number field in it is judged, the ones nobody touched too. */
    const judgeForm = (form: HTMLFormElement | null | undefined) => {
      if (!form) return;
      for (const el of Array.from(form.elements)) {
        if (isNumber(el)) judge(el);
        else if (isField(el) && el.dataset.arMsg) { el.setCustomValidity(""); delete el.dataset.arMsg; }
      }
    };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) judgeForm(e.target.form); };
    const onClick = (e: MouseEvent) => {
      const b = e.target instanceof Element ? e.target.closest("button, input[type=submit]") : null;
      judgeForm((b as HTMLButtonElement | null)?.form);
    };

    // ---- the browser's validation bubble, in Arabic. The custom text is cleared as soon as the
    // field changes, and before each new check, so a corrected field is never still «invalid».
    const onInvalid = (e: Event) => {
      if (!isField(e.target) || e.target === refused) return; // the note of a refused paste is shown as it is
      const el = e.target;
      el.setCustomValidity("");
      const text = !el.validity.valid ? message(el) : isNumber(el) ? numberMessage(el) : "";
      if (text) { el.setCustomValidity(text); if (!isNumber(el)) el.dataset.arMsg = "1"; }
    };
    const clear = (e: Event) => { if (isField(e.target) && !isNumber(e.target) && e.target.dataset.arMsg) { e.target.setCustomValidity(""); delete e.target.dataset.arMsg; } };

    const on = <K extends keyof DocumentEventMap>(type: K, fn: (e: DocumentEventMap[K]) => void) => { document.addEventListener(type, fn, true); return () => document.removeEventListener(type, fn, true); };
    const off = [
      on("input", onInput), on("paste", onPaste), on("focusout", onFocusOut), on("keydown", onKeyDown), on("click", onClick),
      on("invalid", onInvalid), on("input", clear), on("change", clear),
    ];
    return () => off.forEach((f) => f());
  }, []);
  return null;
}
