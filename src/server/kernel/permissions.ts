// The permission catalog and the system roles every new organization gets.
// Code checks permissions, never role names.

export const PERMISSIONS = [
  "org.manage",
  "members.manage",
  "branches.manage",
  "catalog.manage",
  "booking.view",
  "booking.manage",
  "payment.collect",
  "invoice.issue",
  "journal.view",
  "journal.create",
  "journal.approve",
  "dashboard.view",
  "audit.view",
  "crm.view",
  "crm.manage",
  "inventory.view",
  "inventory.manage",
  "purchase.manage",
  "purchase.approve",
  "sales.manage",
  "reports.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export interface SystemRole {
  key: string;
  nameAr: string;
  nameEn: string;
  permissions: readonly Permission[];
}

export const SYSTEM_ROLES: readonly SystemRole[] = [
  { key: "owner", nameAr: "المالك", nameEn: "Owner", permissions: PERMISSIONS },
  {
    key: "admin",
    nameAr: "مدير",
    nameEn: "Admin",
    permissions: [
      "members.manage", "branches.manage", "catalog.manage", "booking.view", "booking.manage",
      "payment.collect", "invoice.issue", "journal.view", "dashboard.view", "audit.view",
      "crm.view", "crm.manage", "inventory.view", "inventory.manage", "purchase.manage", "purchase.approve",
      "sales.manage", "reports.view",
    ],
  },
  {
    key: "branch_manager",
    nameAr: "مدير فرع",
    nameEn: "Branch manager",
    permissions: ["catalog.manage", "booking.view", "booking.manage", "payment.collect", "invoice.issue", "dashboard.view", "crm.view", "crm.manage",
      "inventory.view", "inventory.manage", "purchase.manage", "sales.manage"],
  },
  {
    key: "accountant",
    nameAr: "محاسب",
    nameEn: "Accountant",
    permissions: [
      "invoice.issue", "journal.view", "journal.create", "journal.approve", "dashboard.view",
      "inventory.view", "purchase.manage", "reports.view",
    ],
  },
  {
    key: "receptionist",
    nameAr: "استقبال",
    nameEn: "Receptionist",
    permissions: ["booking.view", "booking.manage", "payment.collect", "invoice.issue", "crm.view", "crm.manage"],
  },
  { key: "provider", nameAr: "مقدّم خدمة", nameEn: "Service provider", permissions: ["booking.view"] },
];

export function isPermission(p: string): p is Permission {
  return (PERMISSIONS as readonly string[]).includes(p);
}
