import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isOffered } from "@/modules/products/activation";
import { withVisitor } from "@/server/kernel/db";
import { CATEGORIES, listedCities, searchListings } from "@/modules/marketplace/service";
import { MarketFooter, MarketHeader } from "./market-header";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "دليل لفتة", description: "دوّر على عيادات وصالونات ومحلات وخدمات قريبة منك في مصر." };

type Search = { q?: string; category?: string; city?: string };

export default async function MarketPage({ searchParams }: { searchParams: Promise<Search> }) {
  if (!isOffered("marketplace")) notFound(); // deferred on the platform (products/activation.ts)
  const sp = await searchParams;
  const q = String(sp.q ?? "").slice(0, 80);
  const city = String(sp.city ?? "").slice(0, 60);
  const category = sp.category && sp.category in CATEGORIES ? sp.category : "";
  const d = await withVisitor(async (tx) => ({
    results: await searchListings(tx, { q, city, category: (category || undefined) as never }),
    cities: await listedCities(tx),
  }));
  return (
    <main className="store market">
      <MarketHeader />
      <form className="card market-search" role="search" action="/market">
        <label>بتدوّر على إيه؟<input name="q" defaultValue={q} placeholder="مثال: تقويم أسنان، قص شعر، جيم" /></label>
        <label>المجال
          <select name="category" defaultValue={category}>
            <option value="">كل المجالات</option>
            {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>المدينة
          <select name="city" defaultValue={city}>
            <option value="">كل المدن</option>
            {d.cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <button type="submit">دوّر</button>
      </form>
      {d.results.length === 0 ? (
        <p className="muted">مفيش نتايج. جرّب كلمة تانية أو شيل المدينة.</p>
      ) : (
        <ul className="listings">
          {d.results.map((l) => (
            <li key={l.slug} className="card listing">
              <span className="badge">{l.categoryAr}</span>
              <h2><Link href={`/market/${l.slug}`}>{l.name}</Link></h2>
              {l.tagline ? <p className="small">{l.tagline}</p> : null}
              <p className="muted small">{[l.area, l.city].filter(Boolean).join("، ")}</p>
            </li>
          ))}
        </ul>
      )}
      <MarketFooter />
    </main>
  );
}
