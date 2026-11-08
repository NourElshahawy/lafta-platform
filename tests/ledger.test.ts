// The database itself guards the books, even if application code is wrong.
import { describe, expect, it } from "vitest";
import { addTeamMember, as, newOrg } from "./helpers";
import { approveManualEntry, closePeriod, createManualEntry, trialBalance } from "@/modules/ledger/service";

const today = () => new Date().toISOString().slice(0, 10);

const capitalEntry = (date: string) => ({
  date,
  memo: "رأس مال افتتاحي",
  lines: [
    { accountCode: "1101", debit: 500000 },
    { accountCode: "3101", credit: 500000 },
  ],
});

describe("ledger rules", () => {
  it("a manual entry needs a second person to approve it", async () => {
    const org = await newOrg();
    const accountant = await addTeamMember(org, "accountant");
    const id = await as(accountant, org.orgId, (tx, ctx) => createManualEntry(tx, ctx, capitalEntry(today())));

    await expect(as(accountant, org.orgId, (tx, ctx) => approveManualEntry(tx, ctx, id))).rejects.toMatchObject({
      code: "same_person",
    });
    await as(org.owner, org.orgId, (tx, ctx) => approveManualEntry(tx, ctx, id));
    const tb = await as(org.owner, org.orgId, (tx, ctx) => trialBalance(tx, ctx));
    expect(tb.find((r) => r.code === "1101")!.debit).toBe(500000);
  });

  it("the database refuses a self-approved manual entry even if the app skipped the check", async () => {
    const org = await newOrg();
    const id = await as(org.owner, org.orgId, (tx, ctx) => createManualEntry(tx, ctx, capitalEntry(today())));
    await expect(
      as(org.owner, org.orgId, (tx, ctx) =>
        tx.query("UPDATE journal_entries SET status = 'posted', posted_at = now(), approved_by = $2 WHERE id = $1", [id, ctx.userId]),
      ),
    ).rejects.toThrow(/manual_entry_needs_second_person|rejected|check constraint/);
  });

  it("the app refuses an unbalanced entry", async () => {
    const org = await newOrg();
    await expect(
      as(org.owner, org.orgId, (tx, ctx) =>
        createManualEntry(tx, ctx, {
          date: today(),
          memo: "x",
          lines: [
            { accountCode: "1101", debit: 100 },
            { accountCode: "3101", credit: 90 },
          ],
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("the database refuses to post an unbalanced entry written by hand", async () => {
    const org = await newOrg();
    await expect(
      as(org.owner, org.orgId, async (tx, ctx) => {
        const e = await tx.query<{ id: string }>(
          `INSERT INTO journal_entries (org_id, entry_date, source_type, status, created_by)
           VALUES ($1, current_date, 'invoice', 'draft', $2) RETURNING id`,
          [ctx.orgId, ctx.userId],
        );
        const acc = await tx.query<{ id: string; code: string }>("SELECT id, code FROM accounts WHERE code IN ('1101', '4101')");
        const id = (c: string) => acc.rows.find((a) => a.code === c)!.id;
        await tx.query("INSERT INTO journal_lines (org_id, entry_id, account_id, debit) VALUES ($1, $2, $3, 100)", [ctx.orgId, e.rows[0]!.id, id("1101")]);
        await tx.query("INSERT INTO journal_lines (org_id, entry_id, account_id, credit) VALUES ($1, $2, $3, 99)", [ctx.orgId, e.rows[0]!.id, id("4101")]);
        await tx.query("UPDATE journal_entries SET status = 'posted', posted_at = now() WHERE id = $1", [e.rows[0]!.id]);
      }),
    ).rejects.toThrow(/not balanced|rejected/);
  });

  it("a posted entry cannot be edited or deleted", async () => {
    const org = await newOrg();
    const accountant = await addTeamMember(org, "accountant");
    const id = await as(accountant, org.orgId, (tx, ctx) => createManualEntry(tx, ctx, capitalEntry(today())));
    await as(org.owner, org.orgId, (tx, ctx) => approveManualEntry(tx, ctx, id));

    await expect(as(org.owner, org.orgId, (tx) => tx.query("UPDATE journal_entries SET memo = 'changed' WHERE id = $1", [id]))).rejects.toThrow(/cannot be changed|rejected/);
    await expect(as(org.owner, org.orgId, (tx) => tx.query("DELETE FROM journal_entries WHERE id = $1", [id]))).rejects.toThrow(/cannot be changed|rejected/);
    await expect(as(org.owner, org.orgId, (tx) => tx.query("UPDATE journal_lines SET debit = 1 WHERE entry_id = $1 AND debit > 0", [id]))).rejects.toThrow(/cannot be changed|rejected/);
  });

  it("nothing can be posted into a closed period", async () => {
    const org = await newOrg();
    const accountant = await addTeamMember(org, "accountant");
    await as(org.owner, org.orgId, (tx, ctx) => closePeriod(tx, ctx, "2030-01-01", "2030-01-31"));
    const id = await as(accountant, org.orgId, (tx, ctx) => createManualEntry(tx, ctx, capitalEntry("2030-01-15")));
    await expect(as(org.owner, org.orgId, (tx, ctx) => approveManualEntry(tx, ctx, id))).rejects.toThrow(/closed|rejected/);
  });
});
