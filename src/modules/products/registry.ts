// The LAFTA systems an organization works with (decision D-UX-001: one
// company dashboard, and a separate area for each product). The dashboard
// shows a card for each; a system is "live" once its module ships.
import type { Permission } from "@/server/kernel/permissions";

export interface SystemInfo {
  key: string;
  nameAr: string;
  summaryAr: string;
  href: string;
  status: "live" | "building";
  /** Permission needed to open it. */
  permission: Permission | null;
}

export const SYSTEMS: readonly SystemInfo[] = [
  {
    key: "booking",
    nameAr: "إدارة الحجوزات",
    summaryAr: "الخدمات ومقدّمو الخدمة والحجوزات والفواتير والتحصيل",
    href: "/app/bookings",
    status: "live",
    permission: "booking.view",
  },
  {
    key: "crm",
    nameAr: "CRM والعملاء",
    summaryAr: "العملاء المحتملين وفرص البيع والمتابعات وتذاكر الدعم",
    href: "/app/crm",
    status: "live",
    permission: "crm.view",
  },
  {
    key: "erp",
    nameAr: "ERP والمخازن والحسابات",
    summaryAr: "الأصناف والمخازن والمشتريات والمبيعات والتقارير المالية",
    href: "/app/erp",
    status: "live",
    permission: "inventory.view",
  },
  {
    key: "operations",
    nameAr: "التشغيل",
    summaryAr: "المهام اليومية والمتكررة والتفتيش والحوادث وصيانة المعدات",
    href: "/app/ops",
    status: "live",
    permission: "ops.view",
  },
  {
    key: "store",
    nameAr: "المتجر الإلكتروني",
    summaryAr: "منتجات وسلة وطلبات أونلاين بتحجز من المخزن وتتقيّد في الحسابات",
    href: "/app/store",
    status: "live",
    permission: "store.view",
  },
  {
    key: "website",
    nameAr: "Website Builder",
    summaryAr: "موقع بصفحات وأقسام ونشر بنسخ، فورم تواصل بيروح CRM، وبوابة للعميل",
    href: "/app/website",
    status: "live",
    permission: "site.view",
  },
  {
    key: "marketplace",
    nameAr: "Marketplace",
    summaryAr: "نشاطك في دليل لفتة بالمجال والمدينة، والأسئلة بتوصلك كعملاء محتملين",
    href: "/app/marketplace",
    status: "live",
    permission: "market.manage",
  },
  {
    key: "ai",
    nameAr: "AI والتحليلات",
    summaryAr: "تحليلات كل الأنظمة وملخص بالذكاء الاصطناعي، وقراءة الفواتير والإيصالات كمصروفات",
    href: "/app/analytics",
    status: "live",
    permission: "reports.view",
  },
];
