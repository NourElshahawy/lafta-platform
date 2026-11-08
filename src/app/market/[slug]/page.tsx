import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { withVisitor } from "@/server/kernel/db";
import { publicListing } from "@/modules/marketplace/service";
import { inquiryAction } from "../actions";
import { MarketFooter, MarketHeader } from "../market-header";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ slug: string }> };

const load = (slug: string) => withVisitor((tx) => publicListing(tx, slug));

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const l = await load((await params).slug);
  return l ? { title: `${l.name} | دليل لفتة`, description: l.tagline || `${l.categoryAr} في ${l.city}` } : { title: "مش موجود" };
}

export default async function ListingPage({ params, searchParams }: P & { searchParams: Promise<{ sent?: string; error?: string }> }) {
  const { slug } = await params;
  const { sent, error } = await searchParams;
  const l = await load(slug);
  if (!l) notFound();
  const wa = l.whatsapp.replace("+", "");
  return (
    <main className="store market">
      <MarketHeader />
      <article className="card listing-page">
        <span className="badge">{l.categoryAr}</span>
        <h1>{l.name}</h1>
        {l.tagline ? <p>{l.tagline}</p> : null}
        <p className="muted">{[l.area, l.city].filter(Boolean).join("، ")}</p>
        {l.description ? <p className="pre">{l.description}</p> : null}
        <div className="row listing-actions">
          {l.phone ? <a className="button" href={`tel:${l.phone}`}>اتصل <bdi dir="ltr">{l.phone}</bdi></a> : null}
          {wa ? <a className="button secondary" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">واتساب</a> : null}
          {l.siteSlug ? <a className="button secondary" href={`/w/${l.siteSlug}`}>الموقع</a> : null}
          {l.storeSlug ? <a className="button secondary" href={`/s/${l.storeSlug}`}>اطلب أونلاين</a> : null}
        </div>
      </article>

      <section id="ask" className="card" style={{ marginTop: 16 }}>
        <h2>اسألهم</h2>
        {sent ? <p className="flash ok" role="status">وصلت رسالتك لـ {l.name}، هيكلموك قريب.</p> : null}
        {error ? <p className="flash error" role="alert">{error}</p> : null}
        <form action={inquiryAction} className="stack">
          <input type="hidden" name="slug" value={l.slug} />
          <label>اسمك<input name="name" required minLength={2} maxLength={120} autoComplete="name" /></label>
          <label>رقم موبايلك<input name="phone" required inputMode="tel" autoComplete="tel" dir="ltr" /></label>
          <label>عايز تسأل عن إيه؟<textarea name="message" required minLength={2} maxLength={2000} rows={3} /></label>
          <div className="hp" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
          <button type="submit">ابعت</button>
        </form>
        <p className="muted small">رقمك بيوصل للنشاط ده بس عشان يرد عليك.</p>
      </section>
      <MarketFooter />
    </main>
  );
}
