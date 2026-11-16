// Double-entry ledger. Other modules post through postSystemEntry(); people
// post through a manual entry that a second person approves (decision O-015).
// The database itself rejects unbalanced entries, edits to posted entries,
// and postings into a closed period.
import { authorize } from "@/server/kernel/authorize";
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid, notFound } from "@/server/kernel/errors";
import { toMinor } from "@/server/kernel/money";

/** Starting chart of accounts for every new organization. Accountants can edit it. */
export const STARTER_CHART = [
  { code: "1101", nameAr: "الصندوق", nameEn: "Cash on hand", type: "asset" },
  { code: "1102", nameAr: "البنك", nameEn: "Bank", type: "asset" },
  { code: "1201", nameAr: "العملاء", nameEn: "Accounts receivable", type: "asset" },
  { code: "1301", nameAr: "المخزون", nameEn: "Inventory", type: "asset" },
  { code: "1302", nameAr: "إنتاج تحت التشغيل", nameEn: "Work in progress", type: "asset" },
  { code: "1401", nameAr: "ضريبة القيمة المضافة على المشتريات", nameEn: "VAT receivable", type: "asset" },
  { code: "1501", nameAr: "الأصول الثابتة", nameEn: "Fixed assets", type: "asset" },
  { code: "1502", nameAr: "مجمع الإهلاك", nameEn: "Accumulated depreciation", type: "asset" },
  { code: "2101", nameAr: "الموردين", nameEn: "Accounts payable", type: "liability" },
  { code: "2102", nameAr: "بضاعة مستلمة لم تصل فاتورتها", nameEn: "Goods received not billed", type: "liability" },
  { code: "2103", nameAr: "مستحق للعملاء عن مرتجعات", nameEn: "Customer refunds payable", type: "liability" },
  { code: "2104", nameAr: "رصيد مشتريات للعملاء", nameEn: "Customer purchase credit", type: "liability" },
  { code: "2201", nameAr: "ضريبة القيمة المضافة المستحقة", nameEn: "VAT payable", type: "liability" },
  { code: "2301", nameAr: "رواتب مستحقة", nameEn: "Salaries payable", type: "liability" },
  { code: "2302", nameAr: "استقطاعات رواتب مستحقة", nameEn: "Payroll deductions payable", type: "liability" },
  { code: "3101", nameAr: "رأس المال", nameEn: "Owner's capital", type: "equity" },
  { code: "3102", nameAr: "أرصدة افتتاحية", nameEn: "Opening balances", type: "equity" },
  { code: "4101", nameAr: "إيرادات الخدمات", nameEn: "Service revenue", type: "revenue" },
  { code: "4102", nameAr: "إيرادات المبيعات", nameEn: "Sales revenue", type: "revenue" },
  { code: "4103", nameAr: "مردودات المبيعات", nameEn: "Sales returns", type: "revenue" },
  { code: "5101", nameAr: "مصروفات عامة", nameEn: "General expenses", type: "expense" },
  { code: "5102", nameAr: "تكلفة البضاعة المباعة", nameEn: "Cost of goods sold", type: "expense" },
  { code: "5103", nameAr: "فروقات الجرد", nameEn: "Stock count differences", type: "expense" },
  { code: "5104", nameAr: "عجز وزيادة الخزينة", nameEn: "Cash over and short", type: "expense" },
  { code: "5105", nameAr: "هالك التصنيع", nameEn: "Manufacturing scrap", type: "expense" },
  { code: "5106", nameAr: "مصروف الإهلاك", nameEn: "Depreciation expense", type: "expense" },
  { code: "5107", nameAr: "مصروفات الصيانة", nameEn: "Maintenance expense", type: "expense" },
  { code: "5108", nameAr: "الإيجار", nameEn: "Rent", type: "expense" },
  { code: "5109", nameAr: "الكهرباء والمياه والإنترنت", nameEn: "Utilities", type: "expense" },
  { code: "5110", nameAr: "تالف المرتجعات", nameEn: "Damaged returns", type: "expense" },
  { code: "5111", nameAr: "فروق أسعار مرتجعات الموردين", nameEn: "Purchase return price differences", type: "expense" },
  { code: "5201", nameAr: "الرواتب والأجور", nameEn: "Salaries and wages", type: "expense" },
] as const;

export const ACCOUNT = {
  cash: "1101",
  bank: "1102",
  receivable: "1201",
  vatPayable: "2201",
  serviceRevenue: "4101",
  inventory: "1301",
  vatReceivable: "1401",
  payable: "2101",
  receivedNotBilled: "2102",
  salesRevenue: "4102",
  costOfSales: "5102",
  countDifferences: "5103",
  /** What the business already had when its books here began. Equity, never income (Q-OPENING-ENTRY-01). */
  openingBalances: "3102",
  workInProgress: "1302",
  fixedAssets: "1501",
  accumulatedDepreciation: "1502",
  salariesPayable: "2301",
  payrollDeductions: "2302",
  cashOverShort: "5104",
  scrap: "5105",
  depreciation: "5106",
  salaries: "5201",
  maintenance: "5107",
  refundsPayable: "2103",
  /** What the shop owes customers in purchases: an excess they agreed to leave as credit. A liability, never income. */
  customerCredit: "2104",
  salesReturns: "4103",
  damagedReturns: "5110",
  purchaseReturnDiff: "5111",
} as const;

export type SystemSource =
  | "invoice" | "payment" | "goods_receipt" | "vendor_bill" | "supplier_payment" | "delivery" | "stock_adjustment"
  | "pos_sale" | "pos_close" | "payroll" | "payroll_payment" | "mo_start" | "mo_complete" | "fixed_asset" | "depreciation"
  | "maintenance_part" | "expense" | "return" | "refund" | "receipt_reversal" | "invoice_adjustment";

export async function seedChart(tx: Tx, orgId: string): Promise<void> {
  for (const a of STARTER_CHART) {
    await tx.query(
      "INSERT INTO accounts (org_id, code, name_ar, name_en, type) VALUES ($1, $2, $3, $4, $5)",
      [orgId, a.code, a.nameAr, a.nameEn, a.type],
    );
  }
}

export interface LineInput {
  accountCode: string;
  debit?: number;
  credit?: number;
  memo?: string;
}

async function accountIds(tx: Tx, codes: string[]): Promise<Map<string, string>> {
  const r = await tx.query<{ id: string; code: string }>(
    "SELECT id, code FROM accounts WHERE code = ANY($1) AND is_active",
    [codes],
  );
  const map = new Map(r.rows.map((x) => [x.code, x.id]));
  for (const c of codes) if (!map.has(c)) throw invalid(`unknown account ${c}`);
  return map;
}

function checkLines(lines: LineInput[]): void {
  if (lines.length < 2) throw invalid("an entry needs at least two lines");
  let dr = 0;
  let cr = 0;
  for (const l of lines) {
    const d = l.debit ?? 0;
    const c = l.credit ?? 0;
    if (!Number.isSafeInteger(d) || !Number.isSafeInteger(c) || d < 0 || c < 0 || (d > 0) === (c > 0)) {
      throw invalid("each line has either a debit or a credit, as a positive whole number of piasters");
    }
    dr += d;
    cr += c;
  }
  if (dr !== cr) throw invalid(`entry is not balanced: debit ${dr}, credit ${cr}`);
}

async function insertEntry(
  tx: Tx,
  ctx: Pick<Ctx, "orgId" | "userId">,
  e: { date: string; branchId: string | null; memo: string; sourceType: SystemSource | "manual"; sourceId: string | null; lines: LineInput[] },
): Promise<string> {
  checkLines(e.lines);
  const ids = await accountIds(tx, [...new Set(e.lines.map((l) => l.accountCode))]);
  const r = await tx.query<{ id: string }>(
    `INSERT INTO journal_entries (org_id, branch_id, entry_date, memo, source_type, source_id, status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, 'draft', $7) RETURNING id`,
    [ctx.orgId, e.branchId, e.date, e.memo, e.sourceType, e.sourceId, ctx.userId],
  );
  const entryId = r.rows[0]!.id;
  for (const l of e.lines) {
    await tx.query(
      `INSERT INTO journal_lines (org_id, entry_id, account_id, debit, credit, memo)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [ctx.orgId, entryId, ids.get(l.accountCode), l.debit ?? 0, l.credit ?? 0, l.memo ?? ""],
    );
  }
  return entryId;
}

/** Posts an entry made by the system (from an invoice or a payment). No approval step. */
export async function postSystemEntry(
  tx: Tx,
  ctx: Pick<Ctx, "orgId" | "userId">,
  e: { date: string; branchId: string | null; memo: string; sourceType: SystemSource; sourceId: string; lines: LineInput[] },
): Promise<string> {
  const id = await insertEntry(tx, ctx, e);
  await tx.query("UPDATE journal_entries SET status = 'posted', posted_at = now() WHERE id = $1", [id]);
  return id;
}

export const manualEntrySchema = z.object({
  date: z.iso.date(),
  branchId: z.uuid().nullable().default(null),
  memo: z.string().trim().min(1).max(500),
  lines: z
    .array(
      z.object({
        accountCode: z.string(),
        debit: z.number().int().nonnegative().optional(),
        credit: z.number().int().nonnegative().optional(),
        memo: z.string().max(200).optional(),
      }),
    )
    .min(2),
});

/** A person drafts a manual entry. It is not posted until someone else approves it. */
export async function createManualEntry(tx: Tx, ctx: Ctx, input: z.input<typeof manualEntrySchema>): Promise<string> {
  requirePermission(ctx.access, "journal.create");
  const e = manualEntrySchema.parse(input);
  const id = await insertEntry(tx, ctx, { ...e, sourceType: "manual", sourceId: null });
  await audit(tx, ctx, "journal.create", "journal_entry", id, { memo: e.memo });
  return id;
}

export async function approveManualEntry(tx: Tx, ctx: Ctx, entryId: string): Promise<void> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "journal.approve");
  const r = await tx.query<{ status: string; source_type: string; created_by: string }>(
    "SELECT status, source_type, created_by FROM journal_entries WHERE id = $1 FOR UPDATE",
    [entryId],
  );
  const e = r.rows[0];
  if (!e || e.source_type !== "manual") throw notFound("manual journal entry");
  if (e.status === "posted") throw new AppError(409, "already_posted", "entry is already posted");
  if (e.created_by === ctx.userId) {
    throw new AppError(403, "same_person", "a manual entry must be approved by someone other than its author");
  }
  await tx.query(
    "UPDATE journal_entries SET status = 'posted', posted_at = now(), approved_by = $2 WHERE id = $1",
    [entryId, ctx.userId],
  );
  await audit(tx, ctx, "journal.approve", "journal_entry", entryId);
}

export interface EntryView {
  id: string;
  date: string;
  memo: string;
  sourceType: string;
  status: string;
  lines: { accountCode: string; debit: number; credit: number }[];
}

export async function listEntries(tx: Tx, ctx: Ctx, limit = 50): Promise<EntryView[]> {
  requirePermission(ctx.access, "journal.view");
  const r = await tx.query<{ id: string; entry_date: string; memo: string; source_type: string; status: string; lines: { code: string; debit: string; credit: string }[] }>(
    `SELECT e.id, to_char(e.entry_date, 'YYYY-MM-DD') AS entry_date, e.memo, e.source_type, e.status,
            json_agg(json_build_object('code', a.code, 'debit', l.debit, 'credit', l.credit) ORDER BY l.debit DESC, a.code) AS lines
       FROM journal_entries e
       JOIN journal_lines l ON l.entry_id = e.id
       JOIN accounts a ON a.id = l.account_id
      GROUP BY e.id
      ORDER BY e.created_at DESC
      LIMIT $1`,
    [limit],
  );
  return r.rows.map((x) => ({
    id: x.id,
    date: x.entry_date,
    memo: x.memo,
    sourceType: x.source_type,
    status: x.status,
    lines: x.lines.map((l) => ({ accountCode: l.code, debit: toMinor(l.debit), credit: toMinor(l.credit) })),
  }));
}

export interface TrialBalanceRow {
  code: string;
  nameAr: string;
  type: string;
  debit: number;
  credit: number;
}

/** Posted totals per account. Total debit always equals total credit. */
export async function trialBalance(tx: Tx, ctx: Ctx): Promise<TrialBalanceRow[]> {
  requirePermission(ctx.access, "journal.view");
  const r = await tx.query<{ code: string; name_ar: string; type: string; debit: string; credit: string }>(
    `SELECT a.code, a.name_ar, a.type,
            coalesce(sum(l.debit) FILTER (WHERE e.status = 'posted'), 0) AS debit,
            coalesce(sum(l.credit) FILTER (WHERE e.status = 'posted'), 0) AS credit
       FROM accounts a
       LEFT JOIN journal_lines l ON l.account_id = a.id
       LEFT JOIN journal_entries e ON e.id = l.entry_id
      GROUP BY a.id
      ORDER BY a.code`,
  );
  return r.rows.map((x) => ({ code: x.code, nameAr: x.name_ar, type: x.type, debit: toMinor(x.debit), credit: toMinor(x.credit) }));
}

export async function closePeriod(tx: Tx, ctx: Ctx, startsOn: string, endsOn: string): Promise<string> {
  await authorize(tx, ctx); // the authorization point, before any lock and any check (kernel/authorize.ts)
  requirePermission(ctx.access, "journal.approve");
  const r = await tx.query<{ id: string }>(
    `INSERT INTO accounting_periods (org_id, starts_on, ends_on, closed_at, closed_by)
     VALUES ($1, $2, $3, now(), $4) RETURNING id`,
    [ctx.orgId, startsOn, endsOn, ctx.userId],
  );
  const id = r.rows[0]!.id;
  await audit(tx, ctx, "period.close", "accounting_period", id, { startsOn, endsOn });
  return id;
}
