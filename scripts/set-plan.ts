// Changes a company's LAFTA plan. Only LAFTA runs this, as the database owner
// (OWNER_DATABASE_URL); the app itself cannot change a plan.
//
//   npx tsx scripts/set-plan.ts <org-id> <starter|growth|pro> [months=1]
//   npx tsx scripts/set-plan.ts <org-id> cancel
import { Client } from "pg";

const [orgId, plan, monthsArg] = process.argv.slice(2);
const PLANS = ["starter", "growth", "pro"];

async function main() {
  if (!orgId || !/^[0-9a-f-]{36}$/i.test(orgId) || !plan || (plan !== "cancel" && !PLANS.includes(plan))) {
    console.error("usage: set-plan.ts <org-id> <starter|growth|pro|cancel> [months]");
    process.exit(2);
  }
  const months = Number(monthsArg ?? 1);
  if (!Number.isInteger(months) || months < 1 || months > 36) throw new Error("months must be 1 to 36");
  const client = new Client({ connectionString: process.env.OWNER_DATABASE_URL ?? "postgres://lafta_owner:lafta_owner@localhost:5432/lafta" });
  await client.connect();
  try {
    await client.query("BEGIN");
    // Row-level security applies to the owner too, so enter the organization.
    await client.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
    const r = plan === "cancel"
      ? await client.query("UPDATE subscriptions SET status = 'cancelled', updated_at = now() WHERE org_id = $1", [orgId])
      : await client.query(
          `UPDATE subscriptions SET plan = $2, status = 'active', current_period_end = greatest(coalesce(current_period_end, now()), now()) + make_interval(months => $3),
                  updated_at = now() WHERE org_id = $1`,
          [orgId, plan, months],
        );
    if (r.rowCount !== 1) throw new Error("no subscription for that organization");
    await client.query("COMMIT");
    console.log(plan === "cancel" ? "cancelled" : `now on ${plan} for ${months} month(s)`);
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
