import { describe, expect, it } from "vitest";
import { as, OWNER_URL } from "./helpers";
import { withUser } from "@/server/kernel/db";
import { findUserByEmail } from "@/modules/identity/service";
import { trialBalance } from "@/modules/ledger/service";
import { attentionItems } from "@/modules/dashboard/overview";
import { analyticsReport } from "@/modules/analytics/service";
import { getSubscription } from "@/modules/plans/service";
import { seedDemo } from "../scripts/seed-demo";

describe("demo company", () => {
  it("builds a working company through the app's own rules, with balanced books and history in the past", async () => {
    const tag = `seed${Date.now().toString(36)}`;
    const res = await seedDemo({ email: `${tag}@example.com`, password: "LaftaDemo2026", days: 21, ownerUrl: OWNER_URL, log: () => {} });
    expect(new Date()).toBeInstanceOf(Date);
    expect(Math.abs(Date.now() - new Date().getTime())).toBeLessThan(1000); // the clock is back to normal

    const owner = (await withUser(null, (tx) => findUserByEmail(tx, res.email)))!;
    const tb = await as(owner, res.orgId, (tx, ctx) => trialBalance(tx, ctx));
    const debit = tb.reduce((a, x) => a + x.debit, 0);
    const credit = tb.reduce((a, x) => a + x.credit, 0);
    expect(debit).toBe(credit);
    expect(debit).toBeGreaterThan(0);

    expect(res.counts["completed bookings"]).toBeGreaterThan(50);
    expect(res.counts["upcoming bookings"]).toBeGreaterThan(10);
    expect(res.members).toHaveLength(6);

    // Revenue is spread over the past days, not all dated today.
    const days = await as(owner, res.orgId, (tx) => tx.query<{ n: number }>(
      "SELECT count(DISTINCT entry_date)::int AS n FROM journal_entries WHERE source_type = 'invoice'"));
    expect(days.rows[0]!.n).toBeGreaterThan(15);
    const late = await as(owner, res.orgId, (tx) => tx.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM bookings WHERE created_at > starts_at"));
    expect(late.rows[0]!.n).toBe(0);

    // The demo starts with money in the books, so nothing it pays goes beyond the balance.
    const over = await as(owner, res.orgId, (tx) => tx.query<{ n: number }>("SELECT count(*)::int AS n FROM balance_exceptions"));
    expect(over.rows[0]!.n).toBe(0);

    const report = await as(owner, res.orgId, (tx, ctx) => analyticsReport(tx, ctx, 2));
    expect(report.thisMonth.revenue + (report.months.at(-2)?.revenue ?? 0)).toBeGreaterThan(0);
    const alerts = await as(owner, res.orgId, (tx, ctx) => attentionItems(tx, ctx));
    expect(alerts.map((a) => a.key)).toEqual(expect.arrayContaining(["market_leads"]));
    expect((await as(owner, res.orgId, (tx) => getSubscription(tx))).plan.key).toBe("growth");

    // Running it again with the same email is refused instead of making a second copy.
    await expect(seedDemo({ email: `${tag}@example.com`, password: "x", days: 1, ownerUrl: OWNER_URL, log: () => {} })).rejects.toThrow(/already has an account/);
  });
});
