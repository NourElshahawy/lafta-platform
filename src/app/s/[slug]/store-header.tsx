import Link from "next/link";

export function StoreHeader({ slug, name, tagline, cartCount }: { slug: string; name: string; tagline?: string; cartCount?: number }) {
  return (
    <header className="store-head">
      <div>
        <Link href={`/s/${slug}`} className="store-name">{name}</Link>
        {tagline ? <p className="muted small">{tagline}</p> : null}
      </div>
      {cartCount !== undefined && (
        <Link href={`/s/${slug}/cart`} className="button">السلة{cartCount > 0 ? ` (${cartCount})` : ""}</Link>
      )}
    </header>
  );
}

export function StoreFooter() {
  return <footer className="store-foot muted small">المتجر شغال على <a href="/">لفتة</a></footer>;
}
