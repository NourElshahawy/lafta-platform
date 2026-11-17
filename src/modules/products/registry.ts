// The LAFTA systems an organization works with (decision D-UX-001: one
// company dashboard, and a separate workspace for each product).
//
// `maturity` says honestly how far each system is built (audit item P1-14:
// "live" for everything was misleading). It is engineering's reading of the
// code and tests, not a commercial launch status:
//   working  — the main daily cycle works end to end and is tested
//   partial  — a first path works; known parts are missing (see `gapsAr`)
// Whether a company uses a product (on/off) is separate: products/activation.ts.
import type { Permission } from "@/server/kernel/permissions";
import { isOffered, type ProductKey } from "./activation";

export type Maturity = "working" | "partial";

export interface SystemInfo {
  key: string;
  /** The activation key, or null for a system that cannot be switched off. */
  product: ProductKey | null;
  nameAr: string;
  summaryAr: string;
  href: string;
  maturity: Maturity;
  /** What is known to be missing (shown in the workspace). */
  gapsAr: string[];
  /** Permission needed to open it. */
  permission: Permission | null;
  /** Workspace links: label, href, permission, and the heading it sits under when the workspace is grouped. */
  links: { labelAr: string; href: string; permission: Permission | readonly Permission[] | null; groupAr?: string }[];
}

export const MATURITY_AR: Record<Maturity, string> = { working: "شغال", partial: "نسخة أولى، فيها أجزاء ناقصة" };

export const SYSTEMS: readonly SystemInfo[] = [
  {
    key: "booking", product: "booking",
    nameAr: "الحجوزات",
    summaryAr: "الخدمات ومقدّمو الخدمة والحجوزات والفواتير والتحصيل",
    href: "/app/bookings", maturity: "partial", permission: "booking.view",
    gapsAr: ["حجز موارد (أوض، أجهزة) وحجوزات جماعية مش متاحة لسه", "التذكير بالواتساب متوقف لحد اعتماد الخدمة المدفوعة"],
    links: [
      { labelAr: "الحجوزات", href: "/app/bookings", permission: "booking.view" },
      { labelAr: "الخدمات والعملاء", href: "/app/setup", permission: "catalog.manage" },
    ],
  },
  {
    key: "crm", product: "crm",
    nameAr: "العملاء (CRM)",
    summaryAr: "العملاء المحتملين وفرص البيع والمتابعات وتذاكر الدعم",
    href: "/app/crm", maturity: "working", permission: "crm.view", gapsAr: [],
    links: [
      { labelAr: "العملاء المحتملين والفرص", href: "/app/crm", permission: "crm.view" },
      { labelAr: "العملاء", href: "/app/crm/customers", permission: "crm.view" },
      { labelAr: "تذاكر الدعم", href: "/app/crm/tickets", permission: "crm.view" },
    ],
  },
  {
    key: "erp", product: "erp",
    nameAr: "المخازن والحسابات (ERP)",
    summaryAr: "الأصناف والمخازن والمشتريات والمبيعات والكاشير والتقارير المالية",
    href: "/app/erp", maturity: "working", permission: "inventory.view",
    gapsAr: ["ترحيل المرتجعات متوقف لحد اعتماد السياسة", "الفاتورة الإلكترونية (ETA) مش متاحة", "تسوية البنك الكاملة مش متاحة"],
    links: [
      // The order is the order a person meets them in: sell, stock, buy, money, reports.
      // The headings only group the same pages and permissions (D-UX-BACKOFFICE-001); they add nothing.
      { labelAr: "نظرة عامة", href: "/app/erp", permission: "inventory.view" },
      { labelAr: "الكاشير", href: "/app/erp/pos", permission: "pos.sell", groupAr: "البيع والكاشير" },
      { labelAr: "المبيعات", href: "/app/erp/sales", permission: "sales.manage", groupAr: "البيع والكاشير" },
      { labelAr: "التحصيل من العملاء", href: "/app/erp/collections", permission: "payment.collect", groupAr: "البيع والكاشير" },
      { labelAr: "موافقات المدير", href: "/app/erp/approvals", permission: "pos.manage", groupAr: "البيع والكاشير" },
      { labelAr: "المرتجعات", href: "/app/erp/returns", permission: ["pos.sell", "sales.manage", "purchase.manage", "return.approve"], groupAr: "البيع والكاشير" },
      { labelAr: "الأصناف", href: "/app/erp/items", permission: "inventory.view", groupAr: "الأصناف والمخزون" },
      { labelAr: "المخزون", href: "/app/erp/stock", permission: "inventory.view", groupAr: "الأصناف والمخزون" },
      { labelAr: "التصنيع", href: "/app/erp/manufacturing", permission: "manufacturing.manage", groupAr: "الأصناف والمخزون" },
      // Whoever may add items, suppliers or customers (the same rights as their own screens; CUSTOMER_WRITERS).
      { labelAr: "استيراد من ملف", href: "/app/erp/import", permission: ["inventory.manage", "purchase.manage", "booking.manage", "crm.manage", "pos.sell", "sales.manage"], groupAr: "الأصناف والمخزون" },
      { labelAr: "المشتريات", href: "/app/erp/purchases", permission: "purchase.manage", groupAr: "المشتريات والموردون" },
      { labelAr: "الخزنة والبنك", href: "/app/erp/treasury", permission: "journal.view", groupAr: "الحسابات والخزنة" },
      { labelAr: "المرتبات", href: "/app/erp/payroll", permission: "payroll.manage", groupAr: "الحسابات والخزنة" },
      { labelAr: "الأصول", href: "/app/erp/assets", permission: "assets.manage", groupAr: "الحسابات والخزنة" },
      { labelAr: "المصروفات وقراءة الفواتير", href: "/app/erp/expenses", permission: "expense.record", groupAr: "الحسابات والخزنة" },
      { labelAr: "التقارير المالية", href: "/app/erp/reports", permission: "reports.view", groupAr: "التقارير" },
    ],
  },
  {
    key: "operations", product: "operations",
    nameAr: "التشغيل",
    summaryAr: "المهام اليومية والمتكررة والتفتيش والحوادث وصيانة المعدات",
    href: "/app/ops", maturity: "partial", permission: "ops.view",
    gapsAr: ["جدولة الورديات وموافقات سير العمل مش متاحة"],
    links: [
      { labelAr: "المهام", href: "/app/ops", permission: "ops.view" },
      { labelAr: "التفتيش", href: "/app/ops/inspections", permission: "ops.view" },
      { labelAr: "الحوادث", href: "/app/ops/incidents", permission: "ops.view" },
      { labelAr: "الصيانة", href: "/app/ops/maintenance", permission: "ops.view" },
      { labelAr: "تقارير التشغيل", href: "/app/ops/reports", permission: "ops.manage" },
    ],
  },
  {
    key: "store", product: "store",
    nameAr: "المتجر الإلكتروني",
    summaryAr: "منتجات وسلة وطلبات أونلاين بتحجز من المخزن وتتقيّد في الحسابات",
    href: "/app/store", maturity: "partial", permission: "store.view",
    gapsAr: ["الدفع بالكارت مش متاح (خدمة مدفوعة، محتاجة موافقة)", "مرتجعات المتجر بعد التوصيل مش مربوطة"],
    links: [
      { labelAr: "الطلبات", href: "/app/store", permission: "store.view" },
      { labelAr: "منتجات المتجر", href: "/app/store/products", permission: "store.view" },
      { labelAr: "إعدادات المتجر", href: "/app/store/settings", permission: "store.manage" },
    ],
  },
  {
    key: "website", product: "website",
    nameAr: "الموقع وبوابة العميل",
    summaryAr: "موقع بصفحات وأقسام ونشر بنسخ، فورم تواصل بيروح CRM، وبوابة للعميل",
    href: "/app/website", maturity: "partial", permission: "site.view",
    gapsAr: ["محرر بصري حر ودومين خاص ورفع صور مش متاحين"],
    links: [{ labelAr: "الموقع", href: "/app/website", permission: "site.view" }],
  },
  {
    key: "marketplace", product: "marketplace",
    nameAr: "دليل لفتة",
    summaryAr: "نشاطك في دليل لفتة بالمجال والمدينة، والأسئلة بتوصلك كعملاء محتملين",
    href: "/app/marketplace", maturity: "partial", permission: "market.manage",
    gapsAr: ["دليل وطلبات تواصل بس؛ مفيش بيع وشراء ولا عمولات (التوسيع قرار مفتوح)"],
    links: [{ labelAr: "صفحتك في الدليل", href: "/app/marketplace", permission: "market.manage" }],
  },
  {
    key: "ai", product: null,
    nameAr: "التحليلات وقراءة الفواتير",
    summaryAr: "تحليلات كل الأنظمة، وقراءة الفواتير والإيصالات محليًا كمصروفات",
    href: "/app/analytics", maturity: "partial", permission: "reports.view",
    gapsAr: ["دقة قراءة الأرقام العربية ضعيفة؛ الشخص بيراجع دايمًا"],
    links: [
      { labelAr: "التحليلات", href: "/app/analytics", permission: "reports.view" },
      { labelAr: "قراءة الفواتير", href: "/app/erp/expenses", permission: "expense.record" },
    ],
  },
];

export function systemByKey(key: string): SystemInfo | undefined {
  return SYSTEMS.find((s) => s.key === key);
}

type Grants = { grants: Map<string, unknown>; disabledProducts: Set<string> };

const hasAny = (a: Grants, p: Permission | readonly Permission[] | null) =>
  p === null ? true : (Array.isArray(p) ? p : [p]).some((x) => a.grants.has(x));

/** The workspace links this member may open (any branch counts; each page checks the branch again). */
export function visibleLinks(s: SystemInfo, access: Grants) {
  return s.links.filter((l) => hasAny(access, l.permission));
}

/**
 * The workspace link a path belongs to (the longest link it starts with), so
 * a page the member may not open shows a clear state instead of an error.
 */
export function linkForPath(s: SystemInfo, path: string) {
  return [...s.links]
    .filter((l) => path === l.href || path.startsWith(l.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

/** Where the member lands when opening the system: its first page they may open. */
export function entryHref(s: SystemInfo, access: Grants): string {
  return visibleLinks(s, access).find((l) => l.permission !== null)?.href ?? s.href;
}

export type WorkspaceState = "open" | "off" | "no_access" | "deferred";

/** The key a system is offered under (products/activation.ts OFFER_KEYS), or null for a system that is always there. */
export const offerKeyOf = (s: SystemInfo): string | null => s.product ?? (s.key === "ai" ? "analytics" : null);

/**
 * Whether the member can work in this system: "off" when the company switched
 * the product off, "no_access" when none of its pages is allowed to them.
 */
export function workspaceState(s: SystemInfo, access: Grants): WorkspaceState {
  const k = offerKeyOf(s);
  if (k && !isOffered(k)) return "deferred"; // not offered on the platform now (activation.ts)
  if (s.product && access.disabledProducts.has(s.product)) return "off";
  return visibleLinks(s, access).some((l) => l.permission !== null) ? "open" : "no_access";
}
