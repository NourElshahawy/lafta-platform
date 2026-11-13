
/** The workspace tabs replaced the list; only the link to the live store stays. */
export function StoreNav({ slug, published }: { slug?: string; published?: boolean }) {
  return slug && published ? <p className="small"><a href={`/s/${slug}`} target="_blank" rel="noreferrer">افتح المتجر كزائر ↗</a></p> : null;
}
