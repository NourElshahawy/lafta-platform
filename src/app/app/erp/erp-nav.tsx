import Link from "next/link";

export function ErpNav() {
  return (
    <nav className="subnav" aria-label="ERP">
      <Link href="/app/erp">نظرة عامة</Link>
      <Link href="/app/erp/items">الأصناف</Link>
      <Link href="/app/erp/stock">المخزون</Link>
      <Link href="/app/erp/purchases">المشتريات</Link>
      <Link href="/app/erp/sales">المبيعات</Link>
      <Link href="/app/erp/pos">الكاشير</Link>
      <Link href="/app/erp/returns">المرتجعات</Link>
      <Link href="/app/erp/manufacturing">التصنيع</Link>
      <Link href="/app/erp/payroll">المرتبات</Link>
      <Link href="/app/erp/assets">الأصول</Link>
      <Link href="/app/erp/treasury">الخزنة والبنك</Link>
      <Link href="/app/erp/reports">التقارير المالية</Link>
    </nav>
  );
}

export const PO_STATUS_AR: Record<string, string> = {
  draft: "مسودة", approved: "معتمد", partially_received: "استلام جزئي", received: "اتستلم", cancelled: "ملغي",
};
export const SO_STATUS_AR: Record<string, string> = {
  quote: "عرض سعر", confirmed: "مؤكد (البضاعة محجوزة)", delivered: "اتسلّم", invoiced: "اتعمله فاتورة", cancelled: "ملغي",
};
