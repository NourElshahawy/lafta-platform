// Renders a site page from its sections. Everything is plain text; links were
// checked when the section was saved. Used by the public site and the preview.
import type { Section, SiteData, SiteView } from "@/modules/website/service";
import { money } from "@/app/app/lib";
import { contactAction } from "./actions";

export const ACCENTS: Record<string, string> = { lime: "#d4f04a", teal: "#8fdccc", blue: "#a9c8ff", rose: "#f6b8c8", amber: "#f5cd70" };

function href(slug: string, link: string): string {
  if (link.startsWith("/")) return `/w/${slug}${link === "/" ? "" : link}`;
  return link;
}

export function SiteShell({ site, nav, base, children, preview }: {
  site: SiteView; nav: { path: string; title: string }[]; base: string; children: React.ReactNode; preview?: boolean;
}) {
  const wa = site.whatsapp ? `https://wa.me/${site.whatsapp.replace(/^\+/, "").replace(/^0/, "20")}` : null;
  return (
    <div className="site" style={{ ["--accent" as string]: ACCENTS[site.accent] ?? ACCENTS.lime }}>
      {preview && <p className="flash ok">معاينة: الزوار مش شايفين التعديلات دي غير لما تنشر.</p>}
      <header className="site-head">
        <a href={base} className="site-name">{site.name}</a>
        {nav.length > 1 && (
          <nav aria-label="صفحات الموقع">
            {nav.map((p) => <a key={p.path} href={p.path ? `${base}/${p.path}` : base}>{p.title}</a>)}
          </nav>
        )}
      </header>
      <main className="site-main">{children}</main>
      <footer className="site-foot">
        <div>{site.name}{site.address ? ` · ${site.address}` : ""}</div>
        <div>
          {site.phone && <a href={`tel:${site.phone.replace(/[^\d+]/g, "")}`}>{site.phone}</a>}
          {wa && <> · <a href={wa} rel="noreferrer">واتساب</a></>}
        </div>
        <div className="muted small">الموقع معمول على <a href="/">لفتة</a></div>
      </footer>
    </div>
  );
}

export function Sections({ sections, site, data, slug, sent, interactive = true }: {
  sections: Section[]; site: SiteView; data: SiteData; slug: string; sent?: string; interactive?: boolean;
}) {
  return (
    <>
      {sections.map((s) => {
        switch (s.type) {
          case "hero":
            return (
              <section key={s.id} className="s-hero">
                <h1>{s.title}</h1>
                {s.subtitle && <p>{s.subtitle}</p>}
                {s.buttonText && s.buttonLink && <a className="button" href={href(slug, s.buttonLink)}>{s.buttonText}</a>}
              </section>
            );
          case "text":
            return (
              <section key={s.id} className="s-text">
                {s.heading && <h2>{s.heading}</h2>}
                {s.body.split(/\n{2,}/).map((para, i) => <p key={i}>{para}</p>)}
              </section>
            );
          case "services":
            return data.services.length === 0 ? null : (
              <section key={s.id} className="s-list">
                {s.heading && <h2>{s.heading}</h2>}
                <ul>
                  {data.services.map((sv) => (
                    <li key={sv.id} className="card"><strong>{sv.name}</strong><span className="muted small">{sv.durationMin} دقيقة</span><span>{money(sv.priceWithTax)}</span></li>
                  ))}
                </ul>
              </section>
            );
          case "products":
            return data.products.length === 0 || !data.storeSlug ? null : (
              <section key={s.id} className="s-list">
                {s.heading && <h2>{s.heading}</h2>}
                <ul>
                  {data.products.slice(0, s.limit).map((p) => (
                    <li key={p.itemId} className="card">
                      {p.imageUrl && <img src={p.imageUrl} alt={p.name} loading="lazy" />}
                      <strong>{p.name}</strong><span>{money(p.priceWithTax)}</span>
                    </li>
                  ))}
                </ul>
                <a className="button" href={`/s/${data.storeSlug}`}>اطلب من المتجر</a>
              </section>
            );
          case "faq":
            return s.items.length === 0 ? null : (
              <section key={s.id} className="s-faq">
                {s.heading && <h2>{s.heading}</h2>}
                {s.items.map((q, i) => <details key={i}><summary>{q.q}</summary><p>{q.a}</p></details>)}
              </section>
            );
          case "contact":
            return (
              <section key={s.id} id="contact" className="s-contact">
                {s.heading && <h2>{s.heading}</h2>}
                <ul className="contact-lines">
                  {site.phone && <li>تليفون: <a href={`tel:${site.phone.replace(/[^\d+]/g, "")}`}>{site.phone}</a></li>}
                  {site.address && <li>العنوان: {site.address}</li>}
                  {site.hours && <li>المواعيد: {site.hours}</li>}
                </ul>
                {s.showForm && (sent ? <p className="flash ok" role="status">{sent}</p> : (
                  <form action={interactive ? contactAction : undefined} className="card">
                    <input type="hidden" name="slug" value={slug} />
                    <div className="hp" aria-hidden><label>اتركه فاضي<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
                    <label>الاسم<input name="name" required minLength={2} /></label>
                    <label>الموبايل<input name="phone" inputMode="tel" /></label>
                    <label>الإيميل (اختياري)<input name="email" type="email" /></label>
                    <label>رسالتك<textarea name="message" required rows={3} /></label>
                    <button type="submit" disabled={!interactive}>ابعت</button>
                  </form>
                ))}
              </section>
            );
        }
      })}
    </>
  );
}
