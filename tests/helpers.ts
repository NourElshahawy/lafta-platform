import { setVatStatus } from "@/modules/tax/status";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll } from "vitest";
import { setPool, withNewOrg, withOrg, withUser, type Ctx, type Tx } from "@/server/kernel/db";
import { createUser, type User } from "@/modules/identity/service";
import { addMember, createOrganization, newOrgId } from "@/modules/orgs/service";
import { createCustomer, createProvider, createService } from "@/modules/catalog/service";
import { activateBranch, assignBranch } from "@/modules/products/branches";
import { approveManualEntry, createManualEntry } from "@/modules/ledger/service";
import { orgToday } from "@/server/kernel/numbers";

import { testDbName } from "./test-db";

const host = process.env.PGHOST ?? "localhost";
const port = process.env.PGPORT ?? "5432";
// The same isolated database the global setup built (tests/test-db.ts), never a fixed name.
const TEST_DB = testDbName();
export const APP_URL = `postgres://lafta_app:lafta_app@${host}:${port}/${TEST_DB}`;
export const OWNER_URL = `postgres://lafta_owner:lafta_owner@${host}:${port}/${TEST_DB}`;

const appPool = new Pool({ connectionString: APP_URL, max: 5 });
setPool(appPool);
export const ownerPool = new Pool({ connectionString: OWNER_URL, max: 2 });

afterAll(async () => {
  await appPool.end();
  await ownerPool.end();
});

export const uniqueEmail = (tag = "u") => `${tag}-${randomUUID().slice(0, 8)}@example.com`;

export async function newUser(name = "Test User"): Promise<User> {
  return withUser(null, (tx) => createUser(tx, { email: uniqueEmail(), name, password: "correct-horse-1" }));
}

export interface TestOrg {
  orgId: string;
  branchId: string;
  owner: User;
}

export async function newOrg(name = "عيادة الاختبار", businessType: "clinic" | "salon" = "clinic"): Promise<TestOrg> {
  const owner = await newUser("Owner");
  const orgId = newOrgId();
  const { branchId } = await withNewOrg(owner.id, orgId, (tx) =>
    createOrganization(tx, owner.id, orgId, { name, businessType, branchName: "الفرع الرئيسي" }),
  );
  // The suite's arithmetic is a VAT-registered company's (tests/simple-shop.test.ts covers the other two states).
  // Most tests sell online from the first branch: link it to the store and show it to customers (D-ORG-007/008).
  await withOrg(owner.id, orgId, async (tx, ctx) => {
    await setVatStatus(tx, ctx, "registered");
    await assignBranch(tx, ctx, "store", branchId!);
    await activateBranch(tx, ctx, "store", branchId!);
  });
  return { orgId, branchId: branchId!, owner };
}

/** Runs fn as this user inside this organization, the same way a request does. */
export function as<T>(user: User, orgId: string, fn: (tx: Tx, ctx: Ctx) => Promise<T>): Promise<T> {
  return withOrg(user.id, orgId, fn);
}

/** Adds a member with a password-holding account and returns that user. */
export async function addTeamMember(org: TestOrg, roleKey: string, branchId: string | null = null): Promise<User> {
  const user = await newUser(roleKey);
  await as(org.owner, org.orgId, (tx, ctx) =>
    addMember(tx, ctx, { email: user.email, name: user.name, roleKey, branchId }),
  );
  return user;
}

/**
 * Starting money in the books (piasters), the way a company records it: an
 * accountant drafts the manual entry and the owner approves it. Payments out
 * of cash or bank are checked against these book balances.
 */
export async function openingBalance(org: TestOrg, amounts: { cash?: number; bank?: number }): Promise<void> {
  const acc = await addTeamMember(org, "accountant");
  const lines: { accountCode: string; debit?: number; credit?: number }[] = [];
  if (amounts.cash) lines.push({ accountCode: "1101", debit: amounts.cash });
  if (amounts.bank) lines.push({ accountCode: "1102", debit: amounts.bank });
  lines.push({ accountCode: "3101", credit: (amounts.cash ?? 0) + (amounts.bank ?? 0) });
  const id = await as(acc, org.orgId, async (tx, ctx) => createManualEntry(tx, ctx, { date: await orgToday(tx), memo: "رصيد افتتاحي", lines }));
  await as(org.owner, org.orgId, (tx, ctx) => approveManualEntry(tx, ctx, id));
}

/** A service (1,000 EGP + 14%), a provider in the main branch, and a customer. */
export async function seedCatalog(org: TestOrg) {
  return as(org.owner, org.orgId, async (tx, ctx) => {
    const serviceId = await createService(tx, ctx, { name: "كشف", durationMin: 30, price: 100000, taxBp: 1400 });
    const providerId = await createProvider(tx, ctx, { name: "د. سارة", branchId: org.branchId });
    const customerId = await createCustomer(tx, ctx, { name: "أحمد", phone: "01000000000" });
    return { serviceId, providerId, customerId };
  });
}

/** A fixed future instant, offset by whole hours, for booking tests that must not collide with "now". */
export function futureSlot(dayOffset: number, hour: number, minute = 0): string {
  const d = new Date(Date.UTC(2031, 0, 1 + dayOffset, hour, minute));
  return d.toISOString();
}

/**
 * Records, as the LAFTA platform operator would after the founder and an
 * accountant signed the return policy, the approval that lets this company
 * switch returns posting on (platform_policy_approvals). Tests that prove
 * posting call this first; nothing in the app can write it.
 */
export async function recordReturnPolicyApproval(orgId: string): Promise<void> {
  await ownerPool.query(
    `INSERT INTO platform_policy_approvals (policy_key, for_org, policy_version, founder_approval, accountant_approval, reference)
     VALUES ('returns.posting', $1, 'test', 'test founder', 'test accountant', 'test approval record')`,
    [orgId],
  );
}

/**
 * Writes rows AS HISTORY: what a database written before today's rules may hold. Only the table
 * owner can do this, the way a migration does: the user triggers of the named tables are switched
 * off for this one transaction and switched on again before it commits. Used by tests that check
 * how old rows are reported or refused; never by the application.
 */
export async function asHistory(orgId: string, tables: string[], fn: (c: import("pg").PoolClient) => Promise<void>): Promise<void> {
  const c = await ownerPool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
    for (const t of tables) await c.query(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
    await fn(c);
    for (const t of tables) await c.query(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
