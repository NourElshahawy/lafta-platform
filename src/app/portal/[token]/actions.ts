"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { withVisitor } from "@/server/kernel/db";
import { AppError } from "@/server/kernel/errors";
import { openPortal, openPortalTicket } from "@/modules/portal/service";
import { limitPublicForm, RateLimitedError } from "@/server/kernel/rate-limit";

export async function portalTicketAction(f: FormData) {
  const token = String(f.get("token") ?? "");
  const safe = /^[A-Za-z0-9_-]{43}$/.test(token) ? token : "x";
  let q = "ok=" + encodeURIComponent("وصل طلبك، وهنرد عليك قريب.");
  try {
    await limitPublicForm(await headers(), `portal:${safe}`);
    await withVisitor(async (tx, enter) => {
      const s = await openPortal(tx, enter, safe);
      if (!s) throw new AppError(404, "not_found", "link");
      await openPortalTicket(tx, s, { subject: String(f.get("subject") ?? ""), body: String(f.get("body") ?? "") });
    });
  } catch (e) {
    const m = e instanceof RateLimitedError ? "اتبعت طلبات كتير في وقت قصير. استنى شوية وجرّب تاني." : e instanceof ZodError ? "اكتب عنوان للطلب." : e instanceof AppError && e.code === "too_many" ? "عندك طلبات مفتوحة كتير، استنى الرد عليها." : "حصلت مشكلة، جرّب تاني.";
    q = "error=" + encodeURIComponent(m);
  }
  redirect(`/portal/${safe}?${q}`);
}
