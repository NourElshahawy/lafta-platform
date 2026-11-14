// What a clinic or salon sells (services), who delivers it (providers), and
// who buys it (customers).
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { requireAnyOf, requireInAnyBranch, requirePermission } from "@/server/kernel/access";
import type { Permission } from "@/server/kernel/permissions";
import { audit } from "@/server/kernel/audit";
import { toMinor } from "@/server/kernel/money";
import { AppError, invalid, notFound } from "@/server/kernel/errors";

export const serviceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  durationMin: z.number().int().min(5).max(1440),
  /** piasters: 100000 = 1,000 EGP */
  price: z.number().int().nonnegative(),
  /** basis points: 1400 = 14%. Omit to use the organization default. */
  taxBp: z.number().int().min(0).max(10000).optional(),
});

export async function createService(tx: Tx, ctx: Ctx, input: z.input<typeof serviceSchema>): Promise<string> {
  requirePermission(ctx.access, "catalog.manage");
  const d = serviceSchema.parse(input);
  const r = await tx.query<{ id: string }>(
    `INSERT INTO services (org_id, name, duration_min, price, tax_bp)
     VALUES ($1, $2, $3, $4, coalesce($5, (SELECT default_tax_bp FROM organizations WHERE id = $1)))
     RETURNING id`,
    [ctx.orgId, d.name, d.durationMin, d.price, d.taxBp ?? null],
  );
  const id = r.rows[0]!.id;
  await audit(tx, ctx, "service.create", "service", id, { name: d.name, price: d.price });
  return id;
}

export async function listServices(tx: Tx) {
  const r = await tx.query<{ id: string; name: string; duration_min: number; price: string; tax_bp: number }>(
    "SELECT id, name, duration_min, price, tax_bp FROM services WHERE is_active ORDER BY name",
  );
  return r.rows.map((s) => ({ id: s.id, name: s.name, durationMin: s.duration_min, price: toMinor(s.price), taxBp: s.tax_bp }));
}

export const providerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  branchId: z.uuid(),
  membershipId: z.uuid().nullable().default(null),
});

export async function createProvider(tx: Tx, ctx: Ctx, input: z.input<typeof providerSchema>): Promise<string> {
  const d = providerSchema.parse(input);
  requirePermission(ctx.access, "catalog.manage", d.branchId);
  const r = await tx.query<{ id: string }>(
    "INSERT INTO providers (org_id, branch_id, membership_id, name) VALUES ($1, $2, $3, $4) RETURNING id",
    [ctx.orgId, d.branchId, d.membershipId, d.name],
  );
  const id = r.rows[0]!.id;
  await audit(tx, ctx, "provider.create", "provider", id, { name: d.name, branchId: d.branchId });
  return id;
}

export async function listProviders(tx: Tx, branchId?: string) {
  const r = await tx.query<{ id: string; name: string; branch_id: string }>(
    "SELECT id, name, branch_id FROM providers WHERE is_active AND ($1::uuid IS NULL OR branch_id = $1) ORDER BY name",
    [branchId ?? null],
  );
  return r.rows.map((p) => ({ id: p.id, name: p.name, branchId: p.branch_id }));
}

export const customerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(30).nullable().default(null),
  email: z.email().nullable().default(null),
});

/**
 * Who may record a customer (a name and, if given, a phone): the people who deal with one
 * at the counter. A customer is a company record shared by every product; recording one
 * creates no CRM lead and needs neither the CRM nor the booking product (D-POS-NOCRM-001).
 */
export const CUSTOMER_WRITERS: readonly Permission[] = ["booking.manage", "crm.manage", "pos.sell", "sales.manage"];

export async function createCustomer(tx: Tx, ctx: Ctx, input: z.input<typeof customerSchema>): Promise<string> {
  requireAnyOf(ctx.access, CUSTOMER_WRITERS);
  const d = customerSchema.parse(input);
  const r = await tx.query<{ id: string }>(
    "INSERT INTO customers (org_id, name, phone, email) VALUES ($1, $2, $3, $4) RETURNING id",
    [ctx.orgId, d.name, d.phone, d.email],
  );
  const id = r.rows[0]!.id;
  await audit(tx, ctx, "customer.create", "customer", id);
  return id;
}

/** Work that needs to pick or look up a customer. Anyone else gets no customer names or phones. */
export const CUSTOMER_READERS: readonly Permission[] = [
  "booking.view", "booking.manage", "crm.view", "crm.manage", "pos.sell", "sales.manage", "invoice.issue", "payment.collect", "store.manage",
];

export async function listCustomers(tx: Tx, ctx: Ctx) {
  requireAnyOf(ctx.access, CUSTOMER_READERS);
  const r = await tx.query<{ id: string; name: string; phone: string | null; discount_bp: number }>(
    "SELECT id, name, phone, discount_bp FROM customers ORDER BY created_at DESC LIMIT 200",
  );
  return r.rows.map((c) => ({ id: c.id, name: c.name, phone: c.phone, /** The customer's fixed discount, in basis points (0: none). */ discountBp: c.discount_bp }));
}

/**
 * A customer's fixed discount (ERP phase 2, slice F): a standing rate off every line of their
 * cashier sales, before tax. It is a price decision, so it needs price.manage (owner and admin
 * by default), company-wide because a customer is the company's, and it is audited with the
 * old and the new rate. It changes later sales only: a sale keeps the rate it was made with.
 */
export async function setCustomerDiscount(tx: Tx, ctx: Ctx, customerId: string, discountBp: number): Promise<void> {
  if (ctx.access.grants.get("price.manage") !== "*") throw new AppError(403, "forbidden", "missing permission price.manage");
  if (!z.uuid().safeParse(customerId).success) throw notFound("customer");
  if (!Number.isInteger(discountBp) || discountBp < 0 || discountBp > 10000) throw invalid("the discount is a rate from 0 to 100 percent");
  const c = await tx.query<{ discount_bp: number }>("SELECT discount_bp FROM customers WHERE id = $1 FOR UPDATE", [customerId]);
  if (!c.rows[0]) throw notFound("customer");
  await tx.query("UPDATE customers SET discount_bp = $2 WHERE id = $1", [customerId, discountBp]);
  await audit(tx, ctx, "customer.discount", "customer", customerId, { from: c.rows[0].discount_bp, to: discountBp });
}
