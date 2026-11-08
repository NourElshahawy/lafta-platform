import Link from "next/link";

export function StoreNav({ slug, published }: { slug?: string; published?: boolean }) {
  return (
    <nav className="subnav" aria-label="المتجر">
      <Link href="/app/store">الطلبات</Link>
      <Link href="/app/store/products">المنتجات</Link>
      <Link href="/app/store/settings">إعدادات المتجر</Link>
      {slug && published ? <a href={`/s/${slug}`} target="_blank" rel="noreferrer">افتح المتجر ↗</a> : null}
    </nav>
  );
}
