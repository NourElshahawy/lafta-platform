import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPublicPage } from "./load";
import { Sections, SiteShell } from "./site-view";

type P = { params: Promise<{ slug: string }>; searchParams: Promise<{ sent?: string; error?: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const d = await loadPublicPage((await params).slug, "");
  return d ? { title: d.site.name, description: d.site.seoDescription || undefined } : { title: "الموقع مش موجود" };
}

export default async function SiteHome({ params, searchParams }: P) {
  const { slug } = await params;
  const { sent, error } = await searchParams;
  const d = await loadPublicPage(slug, "");
  if (!d) notFound();
  return (
    <SiteShell site={d.site} nav={d.nav} base={`/w/${slug}`}>
      {error && <p className="flash error" role="alert">{error}</p>}
      <Sections sections={d.page.sections} site={d.site} data={d.data} slug={slug} sent={sent} />
    </SiteShell>
  );
}
