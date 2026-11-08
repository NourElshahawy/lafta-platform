import { notFound } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { getPage, getSite, listPages, siteData } from "@/modules/website/service";
import { requireSession } from "../../../lib";
import { Sections, SiteShell } from "../../../../w/[slug]/site-view";

export const metadata = { robots: { index: false } };

export default async function Preview({ params }: { params: Promise<{ pageId: string }> }) {
  const { pageId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(pageId)) notFound();
  const { user, org } = await requireSession();
  const d = await withOrg(user.id, org.id, async (tx, ctx) => {
    const site = await getSite(tx, ctx);
    const page = await getPage(tx, ctx, pageId).catch(() => null);
    if (!site || !page) return null;
    const nav = (await listPages(tx, ctx)).filter((p) => p.showInNav).map((p) => ({ path: p.path, title: p.title }));
    return { site, page, nav, data: await siteData(tx) };
  });
  if (!d) notFound();
  return (
    <SiteShell site={d.site} nav={d.nav} base={`/w/${d.site.slug}`} preview>
      <Sections sections={d.page.draft} site={d.site} data={d.data} slug={d.site.slug} interactive={false} />
    </SiteShell>
  );
}
