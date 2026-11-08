"use server";

import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { withVisitor } from "@/server/kernel/db";
import { openPublicSite, submitContact } from "@/modules/website/service";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** The site's contact form. A filled hidden field means a bot: it is thanked and ignored. */
export async function contactAction(f: FormData) {
  const slug = /^[a-z0-9-]{3,40}$/.test(text(f, "slug")) ? text(f, "slug") : "x";
  let msg = "وصلتنا رسالتك، هنكلمك قريب.";
  if (!text(f, "website")) {
    try {
      await withVisitor(async (tx, enter) => {
        if (!(await openPublicSite(tx, enter, slug))) return;
        await submitContact(tx, { name: text(f, "name"), phone: text(f, "phone") || undefined, email: text(f, "email") || undefined, message: text(f, "message") });
      });
    } catch (e) {
      msg = e instanceof ZodError ? "اكتب اسمك ورقم موبايل أو إيميل ورسالتك." : "حصلت مشكلة، جرّب تاني.";
      redirect(`/w/${slug}?error=${encodeURIComponent(msg)}#contact`);
    }
  }
  redirect(`/w/${slug}?sent=${encodeURIComponent(msg)}#contact`);
}
