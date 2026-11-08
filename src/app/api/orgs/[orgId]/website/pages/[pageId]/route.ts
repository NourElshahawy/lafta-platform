import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { deletePage, editDraft, getPage, pageVersions, publishPage, restoreVersion, SECTION_TYPES, updatePageInfo } from "@/modules/website/service";

type P = { orgId: string; pageId: string };

export const GET = orgRoute<P>(async ({ tx, ctx, params }) => ({ page: await getPage(tx, ctx, params.pageId), versions: await pageVersions(tx, ctx, params.pageId) }));

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add_section"), type: z.enum(SECTION_TYPES as [string, ...string[]]) }),
  z.object({ action: z.literal("update_section"), section: z.unknown() }),
  z.object({ action: z.literal("move_section"), sectionId: z.string(), by: z.union([z.literal(-1), z.literal(1)]) }),
  z.object({ action: z.literal("remove_section"), sectionId: z.string() }),
  z.object({ action: z.literal("info"), title: z.string(), showInNav: z.boolean(), position: z.number() }),
  z.object({ action: z.literal("publish") }),
  z.object({ action: z.literal("restore"), version: z.number().int().positive() }),
  z.object({ action: z.literal("delete") }),
]);

/** Draft edits, publishing, restoring a version, or deleting the page. */
export const POST = orgRoute<P>(async ({ tx, ctx, params, body }) => {
  const a = action.parse(body);
  const id = params.pageId;
  switch (a.action) {
    case "add_section": await editDraft(tx, ctx, id, { op: "add", type: a.type as never }); break;
    case "update_section": await editDraft(tx, ctx, id, { op: "update", section: a.section }); break;
    case "move_section": await editDraft(tx, ctx, id, { op: "move", sectionId: a.sectionId, by: a.by }); break;
    case "remove_section": await editDraft(tx, ctx, id, { op: "remove", sectionId: a.sectionId }); break;
    case "info": await updatePageInfo(tx, ctx, id, a); break;
    case "publish": return { version: await publishPage(tx, ctx, id) };
    case "restore": return { version: await restoreVersion(tx, ctx, id, a.version) };
    case "delete": await deletePage(tx, ctx, id); break;
  }
  return { ok: true };
});
