// What a bank reference may contain: the rule the screens show and pre-check. The database holds
// the same rule and is the one that decides (app_transfer_ref_problem, migration 0043); a test
// checks the two agree. Plain constants: safe to import from a page.
//
// Accepted: Latin letters, digits (Latin, Arabic-Indic, Persian), the ordinary space and - / _ . : #
// with at least 3 letters or digits, at most 100 characters. Anything else is refused, never
// dropped: a hidden character (soft hyphen, zero-width, direction marks), an unusual space or a
// look-alike dash could make one transfer look like two (review of 9587a77, R5-01).

/** The characters of a reference that count as letters or digits (at least 3 are needed). */
const ALNUM = "A-Za-z0-9\\u0660-\\u0669\\u06F0-\\u06F9";

/**
 * For an <input pattern>: the browser compiles it with the `v` flag and matches the whole value.
 * The same rule as app_transfer_ref_problem: only the accepted characters, 1 to 100 of them, and at
 * least 3 letters or digits (review of e43cdb3: «A-1» and «---» passed here and failed there). The
 * text is judged exactly as typed, here, in the service and in the database: nothing is trimmed.
 */
export const TRANSFER_REF_PATTERN = `(?=(?:[^${ALNUM}]*[${ALNUM}]){3})[${ALNUM} \\/._:#\\-]{1,100}`;

export const TRANSFER_REF_HINT_AR = "زي ما هو في إيصال البنك: 3 حروف إنجليزي أو أرقام على الأقل، ومسموح بالمسافة والرموز - / _ . : # بس";
