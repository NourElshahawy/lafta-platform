import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPublicPage } from "../load";
import { Sections, SiteShell } from "../site-view";

type P = { params: Promise<{ slug: string; path: string }>; searchParams: Promise<{ sent?: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { slug, path } = await params;
  const d = await loadPublicPage(slug, path);
  return d ? { title: `${d.page.title} | ${d.site.name}`, description: d.site.seoDescription || undefined } : { title: "الصفحة مش موجودة" };
}

export default async function SitePage({ params, searchParams }: P) {
  const { slug, path } = await params;
  const { sent } = await searchParams;
  const d = await loadPublicPage(slug, path);
  if (!d) notFound();
  return (
    <SiteShell site={d.site} nav={d.nav} base={`/w/${slug}`}>
      <Sections sections={d.page.sections} site={d.site} data={d.data} slug={slug} sent={sent} />
    </SiteShell>
  );
}
