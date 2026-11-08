"use server";

// Form actions for the website builder.
import { redirect } from "next/navigation";
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import {
  createPage, deletePage, editDraft, publishPage, restoreVersion, saveSite, updatePageInfo, type DraftChange, type SectionType,
} from "@/modules/website/service";
import { errorMessage, requireSession } from "../lib";

async function run(back: string, ok: string | ((r: never) => string), fn: (tx: Tx, ctx: Ctx) => Promise<unknown>, next?: (r: never) => string): Promise<never> {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const r = await withOrg(user.id, org.id, fn);
    target = `${next ? next(r as never) : back}?ok=${encodeURIComponent(typeof ok === "function" ? ok(r as never) : ok)}`;
  } catch (e) {
    target = `${back}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const on = (f: FormData, k: string) => f.get(k) === "on";

export async function saveSiteAction(f: FormData) {
  await run("/app/website", on(f, "isPublished") ? "اتحفظ والموقع منشور." : "اتحفظ.", (tx, ctx) => saveSite(tx, ctx, {
    name: text(f, "name"), slug: text(f, "slug"), accent: text(f, "accent") as never, phone: text(f, "phone"), whatsapp: text(f, "whatsapp"),
    address: text(f, "address"), hours: text(f, "hours"), seoDescription: text(f, "seoDescription"), isPublished: on(f, "isPublished"),
  }));
}

export async function createPageAction(f: FormData) {
  await run("/app/website", "اتعملت الصفحة. عدّلها وانشرها.", (tx, ctx) => createPage(tx, ctx, { title: text(f, "title"), path: text(f, "path") }),
    (id: string) => `/app/website/pages/${id}`);
}

export async function pageInfoAction(f: FormData) {
  const id = text(f, "pageId");
  await run(`/app/website/pages/${id}`, "اتحفظ.", (tx, ctx) =>
    updatePageInfo(tx, ctx, id, { title: text(f, "title"), showInNav: on(f, "showInNav"), position: Math.round(Number(text(f, "position")) || 0) }));
}

export async function deletePageAction(f: FormData) {
  await run(`/app/website/pages/${text(f, "pageId")}`, "اتمسحت الصفحة.", (tx, ctx) => deletePage(tx, ctx, text(f, "pageId")), () => "/app/website");
}

function sectionFromForm(f: FormData): unknown {
  const type = text(f, "type");
  const base = { id: text(f, "sectionId"), type };
  switch (type) {
    case "hero": return { ...base, title: text(f, "title"), subtitle: text(f, "subtitle"), buttonText: text(f, "buttonText"), buttonLink: text(f, "buttonLink") };
    case "text": return { ...base, heading: text(f, "heading"), body: String(f.get("body") ?? "").trim() };
    case "services": return { ...base, heading: text(f, "heading") };
    case "products": return { ...base, heading: text(f, "heading"), limit: Math.round(Number(text(f, "limit")) || 8) };
    case "contact": return { ...base, heading: text(f, "heading"), showForm: on(f, "showForm") };
    case "faq": return {
      ...base, heading: text(f, "heading"),
      items: String(f.get("items") ?? "").split("\n").map((l) => l.split("|")).filter((p) => p.length >= 2 && p[0]!.trim() && p.slice(1).join("|").trim())
        .map((p) => ({ q: p[0]!.trim(), a: p.slice(1).join("|").trim() })),
    };
    default: return base;
  }
}

export async function draftAction(f: FormData) {
  const id = text(f, "pageId");
  const op = text(f, "op");
  let change: DraftChange;
  if (op === "add") change = { op, type: text(f, "sectionType") as SectionType };
  else if (op === "update") change = { op, section: sectionFromForm(f) };
  else if (op === "up" || op === "down") change = { op: "move", sectionId: text(f, "sectionId"), by: op === "up" ? -1 : 1 };
  else change = { op: "remove", sectionId: text(f, "sectionId") };
  await run(`/app/website/pages/${id}`, "اتحفظ في المسودة. الزوار مش هيشوفوه غير لما تنشر.", (tx, ctx) => editDraft(tx, ctx, id, change));
}

export async function publishAction(f: FormData) {
  const id = text(f, "pageId");
  await run(`/app/website/pages/${id}`, (v: number) => `اتنشرت (نسخة ${v}).`, (tx, ctx) => publishPage(tx, ctx, id));
}

export async function restoreAction(f: FormData) {
  const id = text(f, "pageId");
  await run(`/app/website/pages/${id}`, (v: number) => `رجعنا للنسخة القديمة واتنشرت كنسخة ${v}.`, (tx, ctx) => restoreVersion(tx, ctx, id, Number(text(f, "version"))));
}
