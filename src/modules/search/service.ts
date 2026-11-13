// Company search for the top bar. Each kind of record is searched only when
// the member may read it, and branch records only in the branches they may
// see (or the one branch they chose). Products that are off for the company
// have their permissions taken away in loadAccess, so they drop out here too.
// RLS keeps every query inside the current company.
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchesFor } from "@/server/kernel/access";
import type { Permission } from "@/server/kernel/permissions";
import { INVOICE_READ_PERMISSIONS } from "@/modules/billing/service";
import { invalid } from "@/server/kernel/errors";
import { canSeeStoreOrders } from "@/modules/store/service";
import { CUSTOMER_READERS } from "@/modules/catalog/service";

export type SearchKind = "customer" | "lead" | "item" | "invoice" | "sales_order" | "purchase_order" | "supplier" | "task" | "store_order";

export interface SearchHit { kind: SearchKind; id: string; title: string; detail: string; href: string }

const PER_KIND = 8;

/** Branches the member may read for any of these permissions: null = all, [] = none. */
function branchScope(ctx: Ctx, perms: readonly Permission[], only: string | null): string[] | null {
  let all = false;
  const ids = new Set<string>();
  for (const p of perms) {
    const s = branchesFor(ctx.access, p);
    if (s === "*") all = true;
    else s.forEach((b) => ids.add(b));
  }
  if (only) return all || ids.has(only) ? [only] : [];
  return all ? null : [...ids];
}

const has = (ctx: Ctx, p: Permission) => ctx.access.grants.has(p);

export const searchSchema = z.object({ q: z.string().trim().min(2).max(80), branchId: z.uuid().nullable().optional() });

export async function search(tx: Tx, ctx: Ctx, input: z.input<typeof searchSchema>): Promise<SearchHit[]> {
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) throw invalid("search text must be 2 to 80 characters");
  const { q, branchId = null } = parsed.data;
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const hits: SearchHit[] = [];
  const run = async <R extends Record<string, unknown>>(sql: string, params: unknown[], map: (r: R) => SearchHit) => {
    const r = await tx.query<R>(sql, params);
    hits.push(...r.rows.map(map));
  };

  // Customers are company records shared by Booking, the ERP and CRM: whoever may read the list
  // (CUSTOMER_READERS, the same rule as listCustomers) finds them. The customer's page is in CRM when
  // CRM is open for this member, otherwise the shared customers page (CRM can be off or deferred).
  if (CUSTOMER_READERS.some((p) => has(ctx, p))) {
    const crm = has(ctx, "crm.view");
    await run<{ id: string; name: string; phone: string | null }>(
      `SELECT id, name, phone FROM customers WHERE name ILIKE $1 OR phone ILIKE $1 OR email ILIKE $1 ORDER BY name LIMIT ${PER_KIND}`,
      [like], (r) => ({
        kind: "customer", id: r.id, title: r.name, detail: r.phone ?? "",
        href: crm ? `/app/crm/customers/${r.id}` : `/app/customers?q=${encodeURIComponent(r.phone ?? r.name)}`,
      }),
    );
  }
  if (has(ctx, "crm.view")) {
    await run<{ id: string; name: string; status: string }>(
      `SELECT id, name, status FROM crm_leads WHERE name ILIKE $1 OR phone ILIKE $1 OR email ILIKE $1 ORDER BY created_at DESC LIMIT ${PER_KIND}`,
      [like], (r) => ({ kind: "lead", id: r.id, title: r.name, detail: r.status, href: "/app/crm" }),
    );
  }
  if (has(ctx, "inventory.view")) {
    await run<{ id: string; name: string; sku: string | null }>(
      `SELECT id, name, sku FROM items WHERE name ILIKE $1 OR sku ILIKE $1 ORDER BY name LIMIT ${PER_KIND}`,
      [like], (r) => ({ kind: "item", id: r.id, title: r.name, detail: r.sku ?? "", href: `/app/erp/items/${r.id}` }),
    );
  }
  if (has(ctx, "purchase.manage")) {
    await run<{ id: string; name: string; phone: string | null }>(
      `SELECT id, name, phone FROM suppliers WHERE name ILIKE $1 OR phone ILIKE $1 ORDER BY name LIMIT ${PER_KIND}`,
      [like], (r) => ({ kind: "supplier", id: r.id, title: r.name, detail: r.phone ?? "", href: "/app/erp/purchases" }),
    );
  }
  if (has(ctx, "store.view") && (await canSeeStoreOrders(tx, ctx))) {
    await run<{ id: string; number: string; customer_name: string; status: string }>(
      `SELECT id, number, customer_name, status FROM store_orders WHERE number ILIKE $1 OR customer_name ILIKE $1 OR phone ILIKE $1
        ORDER BY created_at DESC LIMIT ${PER_KIND}`,
      [like], (r) => ({ kind: "store_order", id: r.id, title: r.number, detail: `${r.customer_name} · ${r.status}`, href: "/app/store" }),
    );
  }

  // Branch records: only in branches the member may read.
  const scoped = async (perms: readonly Permission[], sql: string, map: (r: Record<string, string>) => SearchHit) => {
    const s = branchScope(ctx, perms.filter((p) => has(ctx, p)), branchId);
    if (s !== null && s.length === 0) return;
    await run<Record<string, string>>(sql, [like, s], map);
  };
  await scoped(INVOICE_READ_PERMISSIONS,
    `SELECT i.id, i.number, c.name AS customer, i.status FROM invoices i JOIN customers c ON c.id = i.customer_id
      WHERE (i.number ILIKE $1 OR c.name ILIKE $1) AND ($2::uuid[] IS NULL OR i.branch_id = ANY($2))
      ORDER BY i.created_at DESC LIMIT ${PER_KIND}`,
    (r) => ({ kind: "invoice", id: r.id!, title: r.number!, detail: `${r.customer} · ${r.status}`, href: `/app/erp/invoices/${r.id}` }));
  await scoped(["sales.manage"],
    `SELECT s.id, s.number, c.name AS customer, s.status FROM sales_orders s JOIN customers c ON c.id = s.customer_id
      WHERE (s.number ILIKE $1 OR c.name ILIKE $1) AND ($2::uuid[] IS NULL OR s.branch_id = ANY($2))
      ORDER BY s.created_at DESC LIMIT ${PER_KIND}`,
    (r) => ({ kind: "sales_order", id: r.id!, title: r.number!, detail: `${r.customer} · ${r.status}`, href: "/app/erp/sales" }));
  await scoped(["purchase.manage"],
    `SELECT p.id, p.number, s.name AS supplier, p.status FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id
      WHERE (p.number ILIKE $1 OR s.name ILIKE $1) AND ($2::uuid[] IS NULL OR p.branch_id = ANY($2))
      ORDER BY p.created_at DESC LIMIT ${PER_KIND}`,
    (r) => ({ kind: "purchase_order", id: r.id!, title: r.number!, detail: `${r.supplier} · ${r.status}`, href: "/app/erp/purchases" }));
  await scoped(["ops.view"],
    `SELECT t.id, t.title, b.name AS branch, t.status FROM ops_tasks t JOIN branches b ON b.id = t.branch_id
      WHERE t.title ILIKE $1 AND ($2::uuid[] IS NULL OR t.branch_id = ANY($2))
      ORDER BY t.created_at DESC LIMIT ${PER_KIND}`,
    (r) => ({ kind: "task", id: r.id!, title: r.title!, detail: `${r.branch} · ${r.status}`, href: `/app/ops/tasks/${r.id}` }));
  return hits;
}
