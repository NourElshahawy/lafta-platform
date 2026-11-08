import { withVisitor } from "@/server/kernel/db";
import { openPublicSite, publishedPage, siteData } from "@/modules/website/service";

export async function loadPublicPage(slug: string, path: string) {
  if (!/^[a-z0-9-]{3,40}$/.test(slug) || !/^([a-z0-9-]{1,40})?$/.test(path)) return null;
  return withVisitor(async (tx, enter) => {
    const pub = await openPublicSite(tx, enter, slug);
    if (!pub) return null;
    const page = await publishedPage(tx, path);
    if (!page) return null;
    return { ...pub, page, data: await siteData(tx) };
  });
}
