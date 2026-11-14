// Arabic (٠-٩) and Persian (۰-۹) digits and the Arabic decimal mark (٫) as Latin ones. Shared by
// the browser helpers; the server has its own copy in lib.ts (latinNumber).
export const HAS_ARABIC_NUMBER = /[٠-٩۰-۹٫٬]/;

export function toLatin(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٬/g, "")
    .replace(/٫/g, ".");
}
