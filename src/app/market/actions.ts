"use server";

import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { withVisitor } from "@/server/kernel/db";
import { sendInquiry } from "@/modules/marketplace/service";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** A visitor's question to a listed business. A filled hidden field means a bot: it is thanked and ignored. */
export async function inquiryAction(f: FormData) {
  const slug = /^[a-z0-9-]{3,40}$/.test(text(f, "slug")) ? text(f, "slug") : "x";
  let target = `/market/${slug}?sent=1#ask`;
  if (!text(f, "website")) {
    try {
      const r = await withVisitor((tx, enter) => sendInquiry(tx, enter, slug, { name: text(f, "name"), phone: text(f, "phone"), message: text(f, "message") }));
      if (!r.sent) target = "/market";
    } catch (e) {
      const msg = e instanceof ZodError ? "اكتب اسمك ورقم موبايل صحيح ورسالتك." : "حصلت مشكلة، جرّب تاني.";
      target = `/market/${slug}?error=${encodeURIComponent(msg)}#ask`;
    }
  }
  redirect(target);
}
