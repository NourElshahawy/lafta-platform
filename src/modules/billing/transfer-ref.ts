// What a bank reference may contain: the rule the screens show and pre-check. The database holds
// the same rule and is the one that decides (app_transfer_ref_problem, migration 0043); a test
// checks the two agree. Plain constants: safe to import from a page.
//
// Accepted: Latin letters, digits (Latin, Arabic-Indic, Persian), the ordinary space and - / _ . : #
// with at least 3 letters or digits, at most 100 characters. Anything else is refused, never
// dropped: a hidden character (soft hyphen, zero-width, direction marks), an unusual space or a
// look-alike dash could make one transfer look like two (review of 9587a77, R5-01).

/** For an <input pattern>: the browser compiles it with the `v` flag and matches the whole value. */
export const TRANSFER_REF_PATTERN = "[A-Za-z0-9\\u0660-\\u0669\\u06F0-\\u06F9 \\/._:#\\-]{3,100}";

export const TRANSFER_REF_HINT_AR = "زي ما هو في إيصال البنك: حروف إنجليزي وأرقام، ومسموح بالمسافة والرموز - / _ . : # بس";

/** A written reference as it is kept: ordinary spaces at its ends are not part of it; nothing else is removed. */
export const transferRefAsWritten = (ref: string | null | undefined): string => (ref ?? "").replace(/^ +| +$/g, "");
