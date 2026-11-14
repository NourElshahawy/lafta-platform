import type { Permission } from "@/server/kernel/permissions";

export const PERMISSION_AR: Record<Permission, string> = {
  "org.manage": "إدارة الشركة", "members.manage": "إدارة الفريق والصلاحيات", "branches.manage": "إدارة الفروع",
  "catalog.manage": "الخدمات والأسعار", "booking.view": "عرض الحجوزات", "booking.manage": "عمل وتعديل الحجوزات",
  "payment.collect": "تحصيل الفلوس من العملاء", "invoice.issue": "إصدار الفواتير", "journal.view": "عرض القيود",
  "journal.create": "كتابة قيود", "journal.approve": "اعتماد القيود", "dashboard.view": "لوحة الشركة",
  "audit.view": "سجل التغييرات", "crm.view": "عرض العملاء المحتملين", "crm.manage": "إدارة العملاء المحتملين",
  "inventory.view": "عرض المخزون", "inventory.manage": "إدارة المخزون", "purchase.manage": "المشتريات",
  "purchase.approve": "اعتماد المشتريات", "sales.manage": "المبيعات", "reports.view": "التقارير", "pos.sell": "البيع على الكاشير", "sale.credit": "البيع بالآجل (على حساب العميل)", "receipt.reverse": "عكس إيصال تحصيل اتسجّل غلط", "invoice.adjust": "إلغاء أو تصحيح فاتورة صادرة من غير مرتجع",
  "pos.manage": "إدارة الكاشير", "price.override": "البيع بسعر غير سعر الصنف", "discount.give": "إعطاء خصم في الكاشير", "price.manage": "تغيير سعر بيع الصنف", "return.approve": "اعتماد المرتجعات", "return.refund": "صرف مبالغ المرتجعات", "payment.overdraw": "الصرف بأكتر من رصيد الخزنة أو البنك", "payroll.manage": "المرتبات", "payroll.approve": "اعتماد المرتبات",
  "manufacturing.manage": "التصنيع", "assets.manage": "الأصول", "ops.view": "عرض التشغيل", "ops.work": "تنفيذ مهام التشغيل",
  "ops.manage": "إدارة التشغيل", "store.view": "عرض المتجر", "store.manage": "إدارة المتجر", "site.view": "عرض الموقع",
  "site.manage": "إدارة الموقع", "market.manage": "دليل لفتة", "expense.record": "تسجيل المصروفات",
  "integrations.manage": "الربط مع خدمات تانية",
};

export const ROLE_AR: Record<string, string> = {
  owner: "المالك", admin: "مدير", branch_manager: "مدير فرع", accountant: "محاسب", receptionist: "استقبال", provider: "مقدّم خدمة",
};
