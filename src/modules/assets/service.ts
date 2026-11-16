// Fixed assets with straight-line monthly depreciation. Buying an asset
// posts Dr fixed assets / Cr cash or bank. Running depreciation for a month
// posts Dr depreciation expense / Cr accumulated depreciation for each
// active asset, once per asset and month (a unique row refuses a second
// run). A closed accounting period refuses the posting, and a disposed or
// fully depreciated asset is skipped.
import { authorize } from "@/server/kernel/authorize";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { branchFilter, requireInAnyBranch, requirePermission } from "@/server/kernel/access";
import { once } from "@/server/kernel/idempotency";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { toMinor } from "@/server/kernel/money";
import { orgToday } from "@/server/kernel/numbers";
import { ACCOUNT, postSystemEntry, type LineInput } from "@/modules/ledger/service";
import { guardPayout, overdrawReason } from "@/modules/treasury/service";

export const assetSchema = z.object({
  name: z.string().trim().min(1).max(160),
  branchId: z.uuid(),
  cost: z.number().int().positive(),
  salvage: z.number().int().nonnegative().default(0),
  lifeMonths: z.number().int().positive().max(600),
  startDate: z.iso.date(),
  paidFrom: z.enum(["cash", "bank"]),
  overdrawReason,
  /** The same key again returns the first asset instead of buying a second one. */
  idempotencyKey: z.string().min(8).max(100).optional(),
});

export async function createAsset(tx: Tx, ctx: Ctx, input: z.input<typeof assetSchema>): Promise<string> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const d = assetSchema.parse(input);
  requirePermission(ctx.access, "assets.manage", d.branchId);
  const { idempotencyKey, overdrawReason: _reason, ...what } = d;
  return once(tx, ctx, "fixed_asset", idempotencyKey, what, () => createAssetOnce(tx, ctx, d));
}

async function createAssetOnce(tx: Tx, ctx: Ctx, d: z.output<typeof assetSchema>): Promise<string> {
  if (d.salvage >= d.cost) throw invalid("the salvage value must be less than the cost");
  const r = await tx.query<{ id: string }>(
    `INSERT INTO fixed_assets (org_id, branch_id, name, cost, salvage, life_months, start_date, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ctx.orgId, d.branchId, d.name, d.cost, d.salvage, d.lifeMonths, d.startDate, ctx.userId],
  );
  const id = r.rows[0]!.id;
  await guardPayout(tx, ctx, { method: d.paidFrom, amount: d.cost, branchId: d.branchId, sourceType: "fixed_asset", sourceId: id, overdrawReason: d.overdrawReason });
  const entryId = await postSystemEntry(tx, ctx, {
    date: d.startDate, branchId: d.branchId, memo: `شراء أصل: ${d.name}`, sourceType: "fixed_asset", sourceId: id,
    lines: [
      { accountCode: ACCOUNT.fixedAssets, debit: d.cost },
      { accountCode: d.paidFrom === "cash" ? ACCOUNT.cash : ACCOUNT.bank, credit: d.cost },
    ],
  });
  await tx.query("UPDATE fixed_assets SET journal_entry_id = $2 WHERE id = $1", [id, entryId]);
  await audit(tx, ctx, "asset.create", "fixed_asset", id, { name: d.name, cost: d.cost });
  return id;
}

/** The amount for one month: equal parts, the last month takes what is left. */
export function monthlyDepreciation(a: { cost: number; salvage: number; lifeMonths: number; depreciated: number }): number {
  const base = a.cost - a.salvage;
  const left = base - a.depreciated;
  return Math.max(0, Math.min(left, Math.round(base / a.lifeMonths)));
}

const lastDay = (period: string) => {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10);
};

export async function runDepreciation(tx: Tx, ctx: Ctx, period: string): Promise<{ assets: number; total: number }> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "assets.manage");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw invalid("period must look like 2026-11");
  if (period > (await orgToday(tx)).slice(0, 7)) throw invalid("a future month cannot be depreciated");
  const end = lastDay(period);
  const r = await tx.query<{ id: string; branch_id: string; name: string; cost: string; salvage: string; life_months: number; depreciated: string }>(
    `SELECT a.id, a.branch_id, a.name, a.cost, a.salvage, a.life_months, a.depreciated
       FROM fixed_assets a
      WHERE a.status = 'active' AND a.start_date <= $1
        AND NOT EXISTS (SELECT 1 FROM depreciation_entries d WHERE d.asset_id = a.id AND d.period = $2)
      ORDER BY a.created_at
      FOR UPDATE OF a`,
    [end, period],
  );
  let total = 0;
  let count = 0;
  for (const a of r.rows) {
    const amount = monthlyDepreciation({ cost: toMinor(a.cost), salvage: toMinor(a.salvage), lifeMonths: a.life_months, depreciated: toMinor(a.depreciated) });
    if (amount === 0) continue;
    const d = await tx.query<{ id: string }>(
      "INSERT INTO depreciation_entries (org_id, asset_id, period, amount) VALUES ($1, $2, $3, $4) RETURNING id",
      [ctx.orgId, a.id, period, amount],
    );
    const entryId = await postSystemEntry(tx, ctx, {
      date: end, branchId: a.branch_id, memo: `إهلاك ${a.name} ${period}`, sourceType: "depreciation", sourceId: d.rows[0]!.id,
      lines: [
        { accountCode: ACCOUNT.depreciation, debit: amount },
        { accountCode: ACCOUNT.accumulatedDepreciation, credit: amount },
      ],
    });
    await tx.query("UPDATE depreciation_entries SET journal_entry_id = $2 WHERE id = $1", [d.rows[0]!.id, entryId]);
    await tx.query("UPDATE fixed_assets SET depreciated = depreciated + $2 WHERE id = $1", [a.id, amount]);
    total += amount;
    count++;
  }
  await audit(tx, ctx, "asset.depreciate", "organization", ctx.orgId, { period, assets: count, total });
  return { assets: count, total };
}

/** Removes an asset from the books; what was not depreciated yet is written off. */
export async function disposeAsset(tx: Tx, ctx: Ctx, id: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  const r = await tx.query<{ branch_id: string; name: string; cost: string; depreciated: string; status: string }>(
    "SELECT branch_id, name, cost, depreciated, status FROM fixed_assets WHERE id = $1 FOR UPDATE",
    [id],
  );
  const a = r.rows[0];
  if (!a) throw notFound("asset");
  requirePermission(ctx.access, "assets.manage", a.branch_id);
  if (a.status !== "active") throw new AppError(409, "bad_transition", "this asset is already disposed");
  const cost = toMinor(a.cost);
  const dep = toMinor(a.depreciated);
  const lines: LineInput[] = [{ accountCode: ACCOUNT.fixedAssets, credit: cost }];
  if (dep > 0) lines.push({ accountCode: ACCOUNT.accumulatedDepreciation, debit: dep });
  if (cost - dep > 0) lines.push({ accountCode: ACCOUNT.depreciation, debit: cost - dep });
  const today = await orgToday(tx);
  // The disposal entry uses the depreciation source with the asset id, so it can only happen once.
  await postSystemEntry(tx, ctx, { date: today, branchId: a.branch_id, memo: `استبعاد أصل: ${a.name}`, sourceType: "depreciation", sourceId: id, lines });
  await tx.query("UPDATE fixed_assets SET status = 'disposed', disposed_on = $2 WHERE id = $1", [id, today]);
  await audit(tx, ctx, "asset.dispose", "fixed_asset", id);
}

export interface AssetView {
  id: string; name: string; branchName: string; cost: number; salvage: number; lifeMonths: number; startDate: string;
  depreciated: number; bookValue: number; monthly: number; status: "active" | "disposed";
}

export async function listAssets(tx: Tx, ctx: Ctx): Promise<AssetView[]> {
  const scope = branchFilter(ctx.access, "assets.manage");
  const r = await tx.query<{ id: string; name: string; branch: string; cost: string; salvage: string; life_months: number; start_date: string; depreciated: string; status: "active" | "disposed" }>(
    `SELECT a.id, a.name, b.name AS branch, a.cost, a.salvage, a.life_months, to_char(a.start_date, 'YYYY-MM-DD') AS start_date, a.depreciated, a.status
       FROM fixed_assets a JOIN branches b ON b.id = a.branch_id
      WHERE $1::uuid[] IS NULL OR a.branch_id = ANY ($1) ORDER BY a.created_at DESC`,
    [scope],
  );
  return r.rows.map((a) => {
    const v = { cost: toMinor(a.cost), salvage: toMinor(a.salvage), lifeMonths: a.life_months, depreciated: toMinor(a.depreciated) };
    return {
      id: a.id, name: a.name, branchName: a.branch, ...v, startDate: a.start_date, status: a.status,
      bookValue: v.cost - v.depreciated, monthly: a.status === "active" ? monthlyDepreciation(v) : 0,
    };
  });
}
