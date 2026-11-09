"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { withVisitor } from "@/server/kernel/db";
import { openPublicSite, submitContact } from "@/modules/website/service";
import { limitPublicForm, RateLimitedError } from "@/server/kernel/rate-limit";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** The site's contact form. A filled hidden field means a bot: it is thanked and ignored. */
export async function contactAction(f: FormData) {
  const slug = /^[a-z0-9-]{3,40}$/.test(text(f, "slug")) ? text(f, "slug") : "x";
  let msg = "وصلتنا رسالتك، هنكلمك قريب.";
  if (!text(f, "website")) {
    try {
      await limitPublicForm(await headers(), `site:${slug}`);
      await withVisitor(async (tx, enter) => {
        if (!(await openPublicSite(tx, enter, slug))) return;
        await submitContact(tx, { name: text(f, "name"), phone: text(f, "phone") || undefined, email: text(f, "email") || undefined, message: text(f, "message") });
      });
    } catch (e) {
      msg = e instanceof RateLimitedError ? "اتبعت رسايل كتير في وقت قصير. استنى شوية وجرّب تاني." : e instanceof ZodError ? "اكتب اسمك ورقم موبايل أو إيميل ورسالتك." : "حصلت مشكلة، جرّب تاني.";
      redirect(`/w/${slug}?error=${encodeURIComponent(msg)}#contact`);
    }
  }
  redirect(`/w/${slug}?sent=${encodeURIComponent(msg)}#contact`);
}
