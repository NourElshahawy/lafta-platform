"use server";

// Form action for the marketplace listing screen.
import { redirect } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { saveListing } from "@/modules/marketplace/service";
import { errorMessage, requireSession } from "../lib";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function saveListingAction(f: FormData) {
  const { user, org } = await requireSession();
  const listed = f.get("isListed") === "on";
  let target = `/app/marketplace?ok=${encodeURIComponent(listed ? "اتحفظ ونشاطك ظاهر في دليل لفتة." : "اتحفظ. نشاطك مش ظاهر في الدليل لسه.")}`;
  try {
    await withOrg(user.id, org.id, (tx, ctx) => saveListing(tx, ctx, {
      name: text(f, "name"), slug: text(f, "slug"), category: text(f, "category") as never, city: text(f, "city"), area: text(f, "area"),
      tagline: text(f, "tagline"), description: text(f, "description"), phone: text(f, "phone"), whatsapp: text(f, "whatsapp"), isListed: listed,
    }));
  } catch (e) {
    target = `/app/marketplace?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}
