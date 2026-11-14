// Numbers as people type them. Shared by the browser helpers; the server has its own reader in
// lib.ts (latinNumber).
//
// Arabic (٠-٩) and Persian (۰-۹) digits, the Arabic decimal mark (٫) and the Arabic thousands
// mark (٬) become Latin ones.
export const HAS_ARABIC_NUMBER = /[٠-٩۰-۹٫٬]/;

export function toLatin(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٬/g, "")
    .replace(/٫/g, ".");
}

/**
 * The text of a number field WHILE it is being typed: digits, at most one decimal point, and a
 * leading minus when the field allows one. Unfinished states are kept as they are («12.» on the
 * way to «12.50», «.» on the way to «.5»): nothing is turned into a number here, so nothing can
 * be lost between two key presses. Characters that cannot be part of a number are not taken.
 * A comma typed as the decimal mark counts as one.
 *
 * `caret` is where the cursor is in `raw`; the result says where it belongs in the cleaned text.
 */
export function editNumberText(raw: string, caret: number, opts: { negative?: boolean } = {}): { value: string; caret: number } {
  const clean = (s: string, seenPoint: boolean, atStart: boolean) => {
    let out = "";
    let point = seenPoint;
    for (const ch of toLatin(s)) {
      if (ch >= "0" && ch <= "9") out += ch;
      else if ((ch === "." || ch === ",") && !point) { out += "."; point = true; }
      else if (ch === "-" && opts.negative && atStart && out === "") out += "-";
    }
    return { out, point };
  };
  const head = clean(raw.slice(0, caret), false, true);
  const tail = clean(raw.slice(caret), head.point, head.out === "");
  return { value: head.out + tail.out, caret: head.out.length };
}

/**
 * Whether a pasted text is one whole number (Arabic or Latin digits, one decimal mark, grouping
 * marks allowed). A paste that is not is refused as a whole: never cut down to the part of it
 * that happens to be digits.
 */
export function pastedNumber(text: string, opts: { negative?: boolean } = {}): string | null {
  let s = toLatin(text.trim()).replace(/\s/g, "");
  // «1,250.50»: the commas group thousands. «12,5» alone: the comma is the decimal mark.
  s = s.includes(".") ? s.replace(/,/g, "") : s.replace(",", ".");
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  if (s.startsWith("-") && !opts.negative) return null;
  return s;
}

/** The text when typing ends: an unfinished «12.» is 12, a lone «.» or «-» is nothing. */
export function finishNumberText(s: string): string {
  let v = s.replace(/\.$/, "");
  if (v === "-" || v === "") return "";
  if (v.startsWith(".")) v = "0" + v;
  if (v.startsWith("-.")) v = "-0" + v.slice(1);
  return v;
}

export type NumberProblem = "bad" | "under" | "over" | "step" | null;

/**
 * The checks a browser's number field makes from its min, max and step, for a number kept as
 * text. Same rules, nothing looser: no step given means whole numbers, "any" means any decimals,
 * and steps are counted from min (or from 0). An empty field is not judged here (that is `required`).
 */
export function numberProblem(text: string, rule: { min?: string | null; max?: string | null; step?: string | null }): NumberProblem {
  const v = finishNumberText(text);
  if (v === "") return text.trim() === "" ? null : "bad";
  if (!/^-?\d+(\.\d+)?$/.test(v)) return "bad";
  const n = Number(v);
  if (!Number.isFinite(n)) return "bad";
  const has = (x?: string | null): x is string => x !== undefined && x !== null && x !== "" && Number.isFinite(Number(x));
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
