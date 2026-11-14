"use client";

// Two manners every form on the platform shares (independent tests of phase 1, 2026-11-14):
//
// 1. Number fields. A browser's number field does not take «٢٣», and while a number is
//    unfinished («12.» on the way to «12.50») it reports an EMPTY value: «١٢٫٥٠» typed key by
//    key became 50. (Switching the field to text only while typing does not hold: React puts a
//    field's `type` back after every change.) So amounts and quantities are TEXT fields marked
//    `data-number`, with a numeric keypad.
//
//    What is typed or pasted stays in the field exactly as it is. Only Arabic and Persian
//    digits and the Arabic decimal mark are shown as their Latin twins. Nothing is removed:
//    a minus where none is allowed, a letter, a second decimal mark or a comma is NOT dropped
//    to leave a number behind («-2» must never become a discount of 2). It is named at once in
//    Arabic, the field is marked, and the form cannot be sent until the text is a number the
//    field accepts. The field's own min, max and step are applied with the rules a number
//    field has (numberProblem): no amount or quantity rule is looser, and nothing is rounded.
//    The server checks again.
// 2. The browser's own «Please fill out this field» is in the browser's language. The same
//    checks now speak Arabic.
//
// Mounted once in the root layout.
import { useEffect } from "react";
import { finishNumberText, numberProblem, pastedNumber, showNumberText, type NumberRule } from "./app/shell/digits";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const isField = (t: EventTarget | null): t is Field =>
  t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
const isNumber = (t: EventTarget | null): t is HTMLInputElement => t instanceof HTMLInputElement && t.dataset.number !== undefined;
const ruleOf = (el: HTMLInputElement): NumberRule => ({ min: el.getAttribute("min"), max: el.getAttribute("max"), step: el.getAttribute("step") });
const setValue = (el: HTMLInputElement, v: string) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, v);

/** What is wrong with a number field's text, in words; "" when nothing is. */
function numberMessage(el: HTMLInputElement, final: boolean): string {
  switch (numberProblem(el.value, ruleOf(el), final)) {
    case "minus": return "الخانة دي مابتقبلش رقم بالسالب. امسح علامة «-» واكتب الرقم.";
    case "bad": return "ده مش رقم صحيح. اكتب أرقام بس، وعلامة عشرية واحدة للكسور (مثال: 12.50)، من غير حروف أو فواصل.";
    case "under": return `أقل قيمة مسموحة ${el.getAttribute("min")}.`;
    case "over": return `أكبر قيمة مسموحة ${el.getAttribute("max")}.`;
    case "step": return el.getAttribute("step") && el.getAttribute("step") !== "1" ? "الرقم ده فيه كسور أكتر من المسموح هنا." : "هنا رقم صحيح من غير كسور.";
    default: return "";
  }
}

/** Keeps the field's validity in step with its text, so a form with a wrong number is not sent. Returns the message. */
function judge(el: HTMLInputElement, final: boolean): string {
  const text = numberMessage(el, final);
  el.setCustomValidity(text);
  if (text) el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid");
  return text;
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
    /** The field whose own note is being shown right now (the `invalid` handler leaves it as it is). */
    let showing: HTMLInputElement | null = null;
    const show = (el: HTMLInputElement) => { showing = el; try { el.reportValidity(); } finally { showing = null; } };

    // Runs before React reads the field (capture, on the document), so a controlled field gets the same text.
    const onInput = (e: Event) => {
      if (!isNumber(e.target)) return;
      const el = e.target;
      const shown = showNumberText(el.value); // one character for one: the cursor does not move
      if (shown !== el.value) {
        const a = el.selectionStart, b = el.selectionEnd;
        setValue(el, shown);
        try { if (a !== null && b !== null) el.setSelectionRange(a, b); } catch { /* not selectable */ }
      }
      // Wrong text is named while the person is still looking at it. An unfinished «12.» is not wrong.
      if (judge(el, false)) show(el);
    };
    // A paste follows the rules of typing: it goes in as it is and is judged. Only a whole number
    // written with grouping marks («1,250.50») is written plainly first.
    const onPaste = (e: ClipboardEvent) => {
      if (!isNumber(e.target)) return;
      const el = e.target;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (text === "") return;
      e.preventDefault();
      const piece = pastedNumber(text) ?? showNumberText(text.trim());
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      setValue(el, el.value.slice(0, start) + piece + el.value.slice(end));
      try { el.setSelectionRange(start + piece.length, start + piece.length); } catch { /* not selectable */ }
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    // Leaving the field: a number left unfinished («12.», «.5») is written whole. Wrong text stays as typed, marked.
    const onFocusOut = (e: FocusEvent) => {
      if (!isNumber(e.target)) return;
      const el = e.target;
      const v = finishNumberText(el.value);
      if (v !== el.value) { setValue(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); }
      judge(el, true);
    };
    /** Before a form is sent: every number field in it is judged as finished, the ones nobody touched too. */
    const judgeForm = (form: HTMLFormElement | null | undefined) => {
      if (!form) return;
      for (const el of Array.from(form.elements)) {
        if (isNumber(el)) judge(el, true);
        else if (isField(el) && el.dataset.arMsg) { el.setCustomValidity(""); delete el.dataset.arMsg; }
      }
    };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) judgeForm(e.target.form); };
    const onClick = (e: MouseEvent) => {
      const b = e.target instanceof Element ? e.target.closest("button, input[type=submit]") : null;
      judgeForm((b as HTMLButtonElement | null)?.form);
    };
    // A form sent by code (requestSubmit) or by a control outside it is judged too; a wrong number stops it here.
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target instanceof HTMLFormElement ? e.target : null;
      if (!form || form.noValidate) return;
      const wrong = Array.from(form.elements).filter(isNumber).find((el) => judge(el, true) !== "");
      if (wrong) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); show(wrong); }
    };

    // ---- the browser's validation bubble, in Arabic. The custom text is cleared as soon as the
    // field changes, and before each new check, so a corrected field is never still «invalid».
    const onInvalid = (e: Event) => {
      if (!isField(e.target) || e.target === showing) return;
      const el = e.target;
      if (isNumber(el)) {
        // Its number note is already set by judge(); an empty required one gets the «required» note.
        const text = judge(el, true) || (el.validity.valueMissing ? message(el) : "");
        if (text) el.setCustomValidity(text);
        return;
      }
      el.setCustomValidity("");
      if (el.validity.valid) return;
      const text = message(el);
      if (text) { el.setCustomValidity(text); el.dataset.arMsg = "1"; }
    };
    const clear = (e: Event) => { if (isField(e.target) && !isNumber(e.target) && e.target.dataset.arMsg) { e.target.setCustomValidity(""); delete e.target.dataset.arMsg; } };

    const on = <K extends keyof DocumentEventMap>(type: K, fn: (e: DocumentEventMap[K]) => void) => { document.addEventListener(type, fn, true); return () => document.removeEventListener(type, fn, true); };
    const off = [
      on("input", onInput), on("paste", onPaste), on("focusout", onFocusOut), on("keydown", onKeyDown), on("click", onClick), on("submit", onSubmit),
      on("invalid", onInvalid), on("input", clear), on("change", clear),
    ];
    return () => off.forEach((f) => f());
  }, []);
  return null;
}
