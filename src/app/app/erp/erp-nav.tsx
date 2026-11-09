
/** The workspace tabs (shell/workspace.tsx) replaced this list; kept so pages need no change. */
export function ErpNav() {
  return null;
}

export const PO_STATUS_AR: Record<string, string> = {
  draft: "مسودة", approved: "معتمد", partially_received: "استلام جزئي", received: "اتستلم", cancelled: "ملغي",
};
export const SO_STATUS_AR: Record<string, string> = {
  quote: "عرض سعر", confirmed: "مؤكد (البضاعة محجوزة)", delivered: "اتسلّم", invoiced: "اتعمله فاتورة", cancelled: "ملغي",
};
