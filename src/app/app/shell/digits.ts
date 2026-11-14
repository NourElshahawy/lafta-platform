// Numbers as people type them. Shared by the browser helpers; the server has its own reader in
// lib.ts (latinNumber).
//
// One rule above the others: what was typed is never cut down to something else. Arabic and
// Persian digits and the Arabic decimal mark are SHOWN as their Latin twins (the same number,
// written in other signs); every other character stays where it was typed, and a text that is
// not a number is said to be wrong, never repaired.
export const HAS_ARABIC_NUMBER = /[٠-٩۰-۹٫٬]/;

/** Arabic (٠-٩) and Persian (۰-۹) digits and the Arabic decimal mark (٫) as Latin ones. Nothing is removed. */
export function toLatin(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".");
}

/**
 * The text of a number field as it is shown while typing: the same characters, one for one,
 * with Arabic and Persian digits and the Arabic decimal mark written in Latin. The length does
 * not change, so the cursor stays where it is. Letters, a minus, a second decimal mark, a
 * comma: all kept, for numberProblem to name.
 */
export const showNumberText = toLatin;

export type NumberProblem = "bad" | "minus" | "under" | "over" | "step" | null;
export interface NumberRule { min?: string | null; max?: string | null; step?: string | null }

const has = (x?: string | null): x is string => x !== undefined && x !== null && x !== "" && Number.isFinite(Number(x));
/** A field takes a negative number only when its own minimum is below zero (or it has none). */
export const allowsNegative = (rule: NumberRule) => !has(rule.min) || Number(rule.min) < 0;

/** A whole number as written: «12», «12.50», «.5», with a minus in front where one is written. */
const WHOLE = /^-?(\d+(\.\d+)?|\.\d+)$/;
/** Still being typed, and could become a number: «12.», «.», «-», «-12.». */
const UNFINISHED = /^-?(\d+\.|\.)?$/;

/**
 * What is wrong with the text of a number field, by the rules a browser's number field has
 * from its min, max and step (no step given means whole numbers, "any" means any decimals,
 * steps are counted from min or from 0). Nothing looser, nothing rounded.
 *
 *   empty            not judged here (that is `required`)
 *   «12.»            unfinished: fine while typing, and 12 when typing ends
 *   «.» or «-» alone unfinished while typing; not a number when typing ends
 *   «-2», min 0      "minus": said as such, never turned into 2
 *   «12abc», «12.3.4», «1,250»   "bad": said as such, never cut down to 12, 12.34 or 1.25
 *
 * `final` is true when typing has ended (the cursor left the field, or the form is being sent).
 */
export function numberProblem(text: string, rule: NumberRule, final = true): NumberProblem {
  const t = toLatin(text).trim();
  if (t === "") return null;
  if (t.startsWith("-") && !allowsNegative(rule) && (WHOLE.test(t) || UNFINISHED.test(t))) return "minus";
  if (!WHOLE.test(t)) {
    if (!UNFINISHED.test(t)) return "bad";
    const digits = /\d/.test(t);
    if (!digits) return final ? "bad" : null; // «.» or «-»: nothing yet
    return judge(t.replace(/\.$/, ""), rule);  // «12.» is 12
  }
  return judge(t, rule);
}

function judge(v: string, rule: NumberRule): NumberProblem {
  const n = Number(v);
  if (!Number.isFinite(n)) return "bad";
  if (has(rule.min) && n < Number(rule.min)) return "under";
  if (has(rule.max) && n > Number(rule.max)) return "over";
  if (rule.step === "any") return null;
  const step = has(rule.step) && Number(rule.step) > 0 ? rule.step : "1";
  const base = has(rule.min) ? rule.min : "0";
  // Whole-number arithmetic on the decimals as written, so 0.1 + 0.2 never decides the answer.
  const decimals = (x: string) => (x.split(".")[1] ?? "").length;
  const scale = 10 ** Math.max(decimals(v), decimals(step), decimals(base));
  const whole = (x: string) => Math.round(Number(x) * scale);
  return (whole(v) - whole(base)) % whole(step) === 0 ? null : "step";
}

/**
 * A pasted text that is one whole number written with grouping marks («1,250.50», «١٬٢٥٠٫٥»)
 * or spaces around it, as the plain number. Anything else returns null and is pasted as it is,
 * to be judged like typed text: a paste and a key press follow the same rules.
 */
export function pastedNumber(text: string): string | null {
  const s = toLatin(text.trim()).replace(/٬/g, ",");
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return s.replace(/,/g, "");
  return WHOLE.test(s) ? s : null;
}

/**
 * The text when typing ends, for a text that is a number: an unfinished «12.» is 12 and «.5»
 * is 0.5 (the same amount, written whole). A text that is not a number is returned untouched.
 */
export function finishNumberText(s: string): string {
  const t = toLatin(s).trim();
  if (t === "") return "";
  if (!WHOLE.test(t) && !(UNFINISHED.test(t) && /\d/.test(t))) return s;
  let v = t.replace(/\.$/, "");
  if (v.startsWith(".")) v = "0" + v;
  if (v.startsWith("-.")) v = "-0" + v.slice(1);
  return v;
}
