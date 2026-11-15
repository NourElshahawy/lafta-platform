// Database access. Every query that touches organization data runs inside
// withOrg(), which opens a transaction and sets app.org_id / app.user_id
// with set_config(..., true) so they vanish at commit or rollback. Row level
// security in Postgres uses those two values to hide every other
// organization's rows.
import { Pool, types, type PoolClient } from "pg";
import { asMember, resetLockOrder } from "./lock-order";
import { loadAccess, type Access } from "./access";
import { AppError, fromPgError, unauthorized } from "./errors";

// numeric columns (quantities such as 2.5 m, and sums of bigint money columns)
// come back as JS numbers. Quantities have at most 3 decimals and money sums
// stay far below 2^53, so the value is exact; money math itself is done in
// whole piasters (see money.ts and quantity.ts).
types.setTypeParser(types.builtins.NUMERIC, (v: string) => Number(v));

export type Tx = PoolClient;

export interface Ctx {
  orgId: string;
  userId: string;
  access: Access;
}

let pool: Pool | null = null;

export function getPool(): Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    pool = new Pool({ connectionString: url, max: Number(process.env.DB_POOL_MAX ?? 10) });
  }
  return pool;
}

/** For tests: point the module at a specific pool. */
export function setPool(p: Pool | null) {
  pool = p;
}

async function inTx<T>(
  settings: { orgId?: string; userId?: string },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    resetLockOrder(client); // a pooled connection starts each transaction holding nothing
    await client.query(
      "SELECT set_config('app.org_id', $1, true), set_config('app.user_id', $2, true)",
      [settings.orgId ?? "", settings.userId ?? ""],
    );
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw fromPgError(e) ?? e;
  } finally {
    client.release();
  }
}

/** Work that is not inside one organization: sign up, sign in, listing my organizations. */
export function withUser<T>(userId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return inTx({ userId: userId ?? undefined }, fn);
}

/**
 * Work inside one organization. The user must be an active member, otherwise
 * this throws before fn runs. The org id comes from the URL, and is trusted
 * only after the membership check.
 */
export function withOrg<T>(userId: string, orgId: string, fn: (tx: Tx, ctx: Ctx) => Promise<T>): Promise<T> {
  if (!isUuid(orgId)) return Promise.reject(unauthorized());
  return inTx({ orgId, userId }, async (tx) => {
    const access = await loadAccess(tx, userId);
    if (!access) throw new AppError(403, "not_member", "you are not an active member of this organization");
    return asMember(() => fn(tx, { orgId, userId, access }));
  });
}

/**
 * Creating a new organization: the org id is chosen here, set as the
 * current org, and the insert passes RLS because it matches.
 */
export function withNewOrg<T>(userId: string, orgId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return inTx({ orgId, userId }, fn);
}

/**
 * A visitor with no account (the online store). fn first resolves which
 * organization the request is for from public data (a published store
 * address), then calls enterOrg; from then on row level security limits
 * every query to that organization, exactly as for a member.
 */
export function withVisitor<T>(fn: (tx: Tx, enterOrg: (orgId: string) => Promise<void>) => Promise<T>): Promise<T> {
  return inTx({}, (tx) =>
    fn(tx, async (orgId) => {
      if (!isUuid(orgId)) throw unauthorized();
      await tx.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
    }),
  );
}

export function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
