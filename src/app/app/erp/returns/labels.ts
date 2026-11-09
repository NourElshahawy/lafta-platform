export const RETURN_STATUS_AR: Record<string, string> = {
  draft: "مسودة", pending_review: "مستني المراجعة", approved: "معتمد (لسه ماترحّلش)", posted: "اترحّل", rejected: "مرفوض", cancelled: "ملغي",
};
export const RETURN_KIND_AR: Record<string, string> = { pos_sale: "مرتجع من الكاشير", sales_order: "مرتجع من فاتورة", supplier: "مرتجع لمورد" };
export const CONDITION_AR: Record<string, string> = { sellable: "سليم ويتباع تاني", inspect: "محتاج فحص", damaged: "تالف" };
