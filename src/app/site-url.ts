/**
 * The public LAFTA site, when one is configured in LAFTA_SITE_URL. It is only
 * ever used as a link on the sign-up and sign-in pages; the server never calls it.
 */
export function siteUrl(): string | null {
  const raw = process.env.LAFTA_SITE_URL?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString().replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}
