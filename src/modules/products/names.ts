// The names of the LAFTA systems, without the registry's permission types, so a
// public page (sign up) can show them without loading the server's access rules.
// tests/onboarding.test.ts checks these stay equal to the registry's names.
export const SYSTEM_NAMES_AR: Record<string, string> = {
  booking: "الحجوزات",
  crm: "العملاء (CRM)",
  erp: "المخازن والحسابات (ERP)",
  operations: "التشغيل",
  store: "المتجر الإلكتروني",
  website: "الموقع وبوابة العميل",
  marketplace: "دليل لفتة",
  ai: "التحليلات وقراءة الفواتير",
};
