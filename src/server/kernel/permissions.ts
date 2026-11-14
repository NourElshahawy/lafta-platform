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
  "pos.sell",
  "pos.manage",
  /**
   * Sell on credit at the cashier: the customer owes the sale (ERP phase 2, P2-PERM-01). It is
   * separate from payment.collect: selling on credit does not allow taking money, the first
   * payment of that same sale included, and collecting does not allow creating a debt.
   */
  "sale.credit",
  /** Sell at a price other than the item's own (cashier or quote). */
  "price.override",
  /** Give a discount at the cashier. */
  "discount.give",
  /** Change an item's own sale price (kept in the item's price history). */
  "price.manage",
  /** Approve, reject and post a return (posting also needs the company's return policy switched on). */
  "return.approve",
  /** Pay the refund of a posted return. */
  "return.refund",
  /**
   * Reverse a collection receipt that was recorded wrongly (a linked reversal; the receipt stays).
   * A right of its own: collecting (payment.collect) does not give it. Owner only by default (PROPOSED).
   */
  "receipt.reverse",
  /**
   * Correct or cancel an issued invoice when no goods come back (a linked credit note; the invoice
   * stays). Not a return. Owner only by default (PROPOSED).
   */
  "invoice.adjust",
  /** Pay from cash or bank beyond its book balance (with a reason; it goes to review). Owner only by default. */
  "payment.overdraw",
  "payroll.manage",
  "payroll.approve",
  "manufacturing.manage",
  "assets.manage",
  "ops.view",
  "ops.work",
  "ops.manage",
  "store.view",
  "store.manage",
  "site.view",
  "site.manage",
  "market.manage",
  "expense.record",
  "integrations.manage",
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
      "sales.manage", "reports.view", "pos.sell", "pos.manage", "sale.credit", "price.override", "discount.give", "price.manage", "return.approve", "return.refund", "payroll.manage", "manufacturing.manage", "assets.manage",
      "ops.view", "ops.work", "ops.manage", "store.view", "store.manage", "site.view", "site.manage",
      "market.manage", "expense.record", "integrations.manage",
    ],
  },
  {
    key: "branch_manager",
    nameAr: "مدير فرع",
    nameEn: "Branch manager",
    permissions: ["catalog.manage", "booking.view", "booking.manage", "payment.collect", "invoice.issue", "dashboard.view", "crm.view", "crm.manage",
      "inventory.view", "inventory.manage", "purchase.manage", "sales.manage", "pos.sell", "pos.manage", "manufacturing.manage",
      "ops.view", "ops.work", "ops.manage", "store.view", "store.manage", "site.view", "expense.record"],
  },
  {
    key: "accountant",
    nameAr: "محاسب",
    nameEn: "Accountant",
    permissions: [
      "invoice.issue", "journal.view", "journal.create", "journal.approve", "dashboard.view",
      "inventory.view", "purchase.manage", "reports.view", "payroll.manage", "assets.manage", "store.view", "expense.record",
    ],
  },
  {
    key: "receptionist",
    nameAr: "استقبال",
    nameEn: "Receptionist",
    permissions: ["booking.view", "booking.manage", "payment.collect", "invoice.issue", "crm.view", "crm.manage", "pos.sell", "ops.view", "ops.work"],
  },
  { key: "provider", nameAr: "مقدّم خدمة", nameEn: "Service provider", permissions: ["booking.view", "ops.view", "ops.work"] },
];

export function isPermission(p: string): p is Permission {
  return (PERMISSIONS as readonly string[]).includes(p);
}
