// What the app frame needs for one member in one company: the systems they can
// open, the branches they may look at, their quick actions. Everything is
// derived from the member's permissions (server side); hiding a link is only a
// convenience, every page and action checks again.
import { cookies } from "next/headers";
import type { Access } from "@/server/kernel/access";
import type { Tx } from "@/server/kernel/db";
import type { Permission } from "@/server/kernel/permissions";
import { entryHref, SYSTEMS, visibleLinks, workspaceState, type SystemInfo, type WorkspaceState } from "@/modules/products/registry";

export const BRANCH_COOKIE = "lafta_branch";

export interface BranchOption { id: string; name: string }

/**
 * Branches this member may look at: every active branch when one of their
 * permissions is company-wide, otherwise the branches named in their grants.
 */
export async function visibleBranches(tx: Tx, access: Access): Promise<{ all: boolean; branches: BranchOption[] }> {
  const r = await tx.query<{ id: string; name: string }>("SELECT id, name FROM branches WHERE is_active ORDER BY created_at");
  let all = false;
  const ids = new Set<string>();
  for (const g of access.grants.values()) {
    if (g === "*") all = true;
    else for (const b of g) ids.add(b);
  }
  return { all, branches: all ? r.rows : r.rows.filter((b) => ids.has(b.id)) };
}

/**
 * The branch the member chose to look at (cookie), only if they may see it.
 * null means "all branches I may see".
 */
export async function chosenBranch(options: BranchOption[]): Promise<BranchOption | null> {
  const id = (await cookies()).get(BRANCH_COOKIE)?.value;
  return options.find((b) => b.id === id) ?? null;
}

export interface NavSystem { system: SystemInfo; state: WorkspaceState; entry: string; links: { labelAr: string; href: string }[] }

export function navSystems(access: Access): NavSystem[] {
  return SYSTEMS.map((s) => ({ system: s, state: workspaceState(s, access), entry: entryHref(s, access), links: visibleLinks(s, access).map(({ labelAr, href }) => ({ labelAr, href })) }));
}

/** `system` is the product the action belongs to (for ordering by activity), null for company-wide ones. */
export interface QuickAction { labelAr: string; href: string; permission: Permission; system: string | null }

const QUICK: QuickAction[] = [
  { labelAr: "بيع جديد", href: "/app/erp/pos", permission: "pos.sell", system: "erp" },
  { labelAr: "حجز جديد", href: "/app/bookings#new", permission: "booking.manage", system: "booking" },
  { labelAr: "عميل محتمل جديد", href: "/app/crm#new-lead", permission: "crm.manage", system: "crm" },
  { labelAr: "أمر شراء", href: "/app/erp/purchases#new", permission: "purchase.manage", system: "erp" },
  { labelAr: "مهمة جديدة", href: "/app/ops#new", permission: "ops.manage", system: "operations" },
  { labelAr: "سجّل حادثة", href: "/app/ops/incidents#new", permission: "ops.work", system: "operations" },
  { labelAr: "ارفع فاتورة مصروف", href: "/app/erp/expenses", permission: "expense.record", system: "erp" },
  // A quote is a side road for a shop (a price on paper before a sale), so it comes after the daily actions.
  { labelAr: "عرض سعر لعميل", href: "/app/erp/sales#new", permission: "sales.manage", system: "erp" },
  { labelAr: "قيد يدوي", href: "/app/erp/treasury", permission: "journal.create", system: "erp" },
  { labelAr: "ضيف حد للفريق", href: "/app/settings/team#invite", permission: "members.manage", system: null },
];

/** Quick actions this member may do, limited to products the company uses. */
export function quickActions(access: Access): QuickAction[] {
  return QUICK.filter((q) => access.grants.has(q.permission));
}

/** A short, plain description of what this member is, for the frame (not a security check). */
export function roleHint(access: Access): string {
  const has = (p: Permission) => access.grants.has(p);
  const wide = (p: Permission) => access.grants.get(p) === "*";
  if (has("org.manage")) return "مالك";
  if (wide("members.manage")) return "مدير";
  if (has("journal.approve")) return "محاسب";
  if (has("ops.manage") || has("pos.manage")) return "مدير فرع";
  if (has("pos.sell") || has("booking.manage")) return "كاشير واستقبال";
  return "عضو في الفريق";
}
