// The catalog of LAFTA systems a company's owner sees (D-SYSTEMS-CATALOG-001): every
// system, with a state that comes from the code, never from a wish:
//   working  the main daily cycle works end to end (registry maturity "working")
//   partial  a first version; what is missing is listed (registry maturity "partial")
//   always   part of every company; it cannot be switched off (no activation key)
//   locked   needs a service that costs money and is not approved (D-COST-001)
//   planned  decided or described, not built
// "Shown" never means on, permitted, included in a plan, or complete. Choosing is the
// owner's (org.manage); a company's activity only marks what fits, it switches nothing.
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { requirePermission } from "@/server/kernel/access";
import { paidServiceApproved, type PaidService } from "@/server/kernel/cost-policy";
import { fitOf } from "@/modules/dashboard/adaptive";
import { disabledProducts, isOffered, PRODUCT_KEYS, setProductEnabled, type ProductKey } from "./activation";
import { offerKeyOf, SYSTEMS } from "./registry";

export type CatalogState = "working" | "partial" | "always" | "locked" | "planned" | "deferred";

export interface CatalogEntry {
  key: string;
  /** The activation key when the owner can switch it; null when it cannot be chosen. */
  product: ProductKey | null;
  nameAr: string;
  summaryAr: string;
  state: CatalogState;
  /** What is known to be missing, or why it cannot be chosen. */
  notesAr: string[];
  enabled: boolean;
  fits: boolean;
}

// Services that cost money: shown so the owner knows they exist, never selectable here.
const PAID: { key: string; service: PaidService; nameAr: string; summaryAr: string }[] = [
  { key: "paid-payments", service: "payments", nameAr: "الدفع الإلكتروني", summaryAr: "تحصيل بالكارت أو المحفظة من العملاء" },
  { key: "paid-whatsapp", service: "whatsapp", nameAr: "رسايل واتساب", summaryAr: "تأكيدات وتذكيرات للعملاء على واتساب" },
  { key: "paid-email", service: "email", nameAr: "البريد الحقيقي", summaryAr: "إرسال الدعوات والإشعارات بالإيميل" },
  { key: "paid-ai", service: "ai", nameAr: "قراءة الفواتير بالذكاء الاصطناعي", summaryAr: "قراءة أدق للفواتير، وملخصات مكتوبة" },
];

// Decided or described, and not built. Kept short and factual.
const PLANNED: { key: string; nameAr: string; summaryAr: string; noteAr: string }[] = [
  { key: "planned-roles", nameAr: "أدوار مخصصة", summaryAr: "أدوار تعملها الشركة بنفسها", noteAr: "معتمدة كقرار ولسه ماتبنتش. دلوقتي فيه ٦ أدوار جاهزة واستثناءات لكل شخص." },
  { key: "planned-eta", nameAr: "الفاتورة الإلكترونية", summaryAr: "ربط الفواتير بمصلحة الضرائب", noteAr: "مش مبنية. الإيصالات والفواتير الحالية مستندات داخلية." },
  { key: "planned-offline", nameAr: "الكاشير من غير إنترنت", summaryAr: "بيع والنت فاصل", noteAr: "مش مبني. الكاشير محتاج اتصال." },
];

/** The whole catalog for one company: what is on, what fits its activities, and the truthful state of each. */
export function buildCatalog(input: { activities: { primary: string; secondary: string[] }; off: ReadonlySet<string>; env?: NodeJS.ProcessEnv }): CatalogEntry[] {
  const systems: CatalogEntry[] = SYSTEMS.map((s) => {
    const k = offerKeyOf(s);
    if (k && !isOffered(k, input.env)) {
      // Deferred on the platform (founder direction of 2026-11-13): shown so the owner knows it exists, never selectable.
      return {
        key: s.key, product: null, nameAr: s.nameAr, summaryAr: s.summaryAr, state: "deferred" as const, enabled: false, fits: false,
        notesAr: [
          "مؤجّل على منصة لفتة دلوقتي: المنصة شغّالة بالحجوزات والمخازن والحسابات (ERP). بياناته محفوظة، ومش متاح لأي شركة لحد ما يرجع.",
          // Only the analytics workspace is deferred; expenses and invoice reading moved into the ERP.
          ...(s.key === "ai" ? ["المصروفات وقراءة الفواتير مش مؤجّلين: بقوا جوه المخازن والحسابات (ERP)."] : []),
        ],
      };
    }
    return {
      key: s.key,
      product: s.product && (PRODUCT_KEYS as readonly string[]).includes(s.product) ? s.product : null,
      nameAr: s.nameAr,
      summaryAr: s.summaryAr,
      state: s.product ? s.maturity : "always",
      notesAr: s.gapsAr,
      enabled: !s.product || !input.off.has(s.product),
      fits: fitOf(input.activities, s.key) > 0,
    };
  });
  const paid: CatalogEntry[] = PAID.map((p) => {
    const approved = paidServiceApproved(p.service, input.env);
    return {
      key: p.key, product: null, nameAr: p.nameAr, summaryAr: p.summaryAr, state: "locked", enabled: false, fits: false,
      notesAr: [approved
        ? "الخدمة معتمدة على السيرفر ده، وتتظبط من «الربط مع الخدمات» في الإعدادات."
        : "خدمة مدفوعة ومقفولة لحد ما لفتة توافق على تكلفتها. مفيش أي اتصال بيها دلوقتي."],
    };
  });
  const planned: CatalogEntry[] = PLANNED.map((p) => ({
    key: p.key, product: null, nameAr: p.nameAr, summaryAr: p.summaryAr, state: "planned", enabled: false, fits: false, notesAr: [p.noteAr],
  }));
  return [...systems, ...paid, ...planned];
}

/** Whether the owner has made a choice of systems for this company (any recorded switch). */
export async function systemsChosen(tx: Tx): Promise<boolean> {
  const r = await tx.query<{ chosen: boolean }>("SELECT EXISTS (SELECT 1 FROM product_directory WHERE org_id = app_current_org()) AS chosen");
  return r.rows[0]!.chosen;
}

export const selectionSchema = z.object({ products: z.array(z.enum(PRODUCT_KEYS)).max(PRODUCT_KEYS.length) });

/**
 * Records the owner's choice: the listed products on, the others off. Every product gets a
 * row, so the choice itself is on record (who, when) and is audited product by product.
 * Switching off keeps the product's data; nothing paid or unfinished is switched on by this
 * unless the owner ticked it.
 */
export async function saveSystemsSelection(tx: Tx, ctx: Ctx, input: z.input<typeof selectionSchema>): Promise<{ on: number; off: number }> {
  requirePermission(ctx.access, "org.manage");
  const chosen = new Set(selectionSchema.parse(input).products);
  const off = await disabledProducts(tx);
  const had = await systemsChosen(tx);
  const offered = PRODUCT_KEYS.filter((p) => isOffered(p));
  for (const product of offered) { // a deferred product keeps its row (if any) as it is: it is closed anyway
    const enabled = chosen.has(product);
    // Skip a product whose recorded state is already what was chosen.
    if (had && enabled === !off.has(product)) {
      const row = await tx.query("SELECT 1 FROM product_directory WHERE org_id = app_current_org() AND product = $1", [product]);
      if (row.rowCount) continue;
    }
    await setProductEnabled(tx, ctx, { product, enabled });
  }
  const on = offered.filter((p) => chosen.has(p)).length;
  return { on, off: offered.length - on };
}
