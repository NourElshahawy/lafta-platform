// Prepares ONE fresh company for a browser check, straight in an isolated test database, so a
// check does not have to sign up again and again (sign-up is limited per address and hour, and
// that limit is not touched here: no counter is read, changed or removed).
//
//   DATABASE_URL=<app role url of lafta_acceptance_checks…> npx tsx scripts/browser/check-company.ts "اسم المحل" [--cashier] [--returns-policy]
//
// It calls the same functions the sign-up route calls (account, company, the ERP as the chosen
// system), so the company is what a sign-up would have made. With --cashier it also adds one
// cashier of the first branch, the way the owner adds a member («استقبال»: sells and collects,
// and holds no right to sell on credit). It is a developer's command that needs database
// credentials; it adds no route and no setting to the app.
//
// It refuses every database except the browser checks' own (lafta_acceptance_checks…): never
// lafta, lafta_test, the founder's review database or a production database.
//
// Output: one JSON line { email, password, orgName, cashier? } on stdout, for the calling check
// only. The passwords are random, used for that run, and written nowhere.
import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { getPool, withNewOrg, withOrg, withUser } from "@/server/kernel/db";
import { createUser } from "@/modules/identity/service";
import { addMember, createOrganization, newOrgId } from "@/modules/orgs/service";
import { DEFAULT_BRANCH_NAME, initialProducts, recordInitialChoice } from "@/modules/onboarding/first-run";
import { updateReturnSettings } from "@/modules/returns/service";

export const CHECKS_DB = /^lafta_acceptance_checks(_[a-z0-9]+)?$/;

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const db = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  if (!CHECKS_DB.test(db)) throw new Error(`refusing to prepare a check company in "${db}": only a database named lafta_acceptance_checks…`);
  if (process.env.NODE_ENV === "production" || process.env.VERCEL) throw new Error("refusing to run in a production environment");

  const tag = randomBytes(4).toString("hex");
  const named = process.argv.slice(2).find((x) => !x.startsWith("--"));
  const orgName = named?.trim() || `محل فحص ${tag}`;
  const email = `check-${tag}@example.com`;
  const password = `Check-${randomBytes(9).toString("base64url")}-9`;
  const orgId = newOrgId();
  let ownerId = "";
  await withNewOrg("", orgId, async (tx) => {
    const user = await createUser(tx, { email, name: "صاحب المحل", password });
    ownerId = user.id;
    await createOrganization(tx, user.id, orgId, { name: orgName, businessType: "retail", secondaryActivities: [], branchName: DEFAULT_BRANCH_NAME });
    await recordInitialChoice(tx, { orgId, userId: user.id }, initialProducts(["erp"])!);
  });

  let cashier: { email: string; password: string } | undefined;
  if (process.argv.includes("--cashier")) {
    const c = { email: `cashier-${tag}@example.com`, password: `Cash-${randomBytes(9).toString("base64url")}-9` };
    await withUser(null, (tx) => createUser(tx, { email: c.email, name: "كاشير الفحص", password: c.password }));
    await withOrg(ownerId, orgId, async (tx, ctx) => {
      const b = await tx.query<{ id: string }>("SELECT id FROM branches ORDER BY created_at LIMIT 1");
      await addMember(tx, ctx, { email: c.email, name: "كاشير الفحص", roleKey: "receptionist", branchId: b.rows[0]!.id });
    });
    cashier = c;
  }
  // With --returns-policy: the fixture a return check needs. Posting a return is closed until the
  // platform has a recorded approval of the company's return policy (founder + accountant), which
  // only the database owner can write. Here a record MARKED AS A CHECK FIXTURE is written for this
  // one throwaway company, in the checks' database only (the name is verified again), and the
  // company's own switch is turned on by its owner. It approves nothing for any real company.
  if (process.argv.includes("--returns-policy")) {
    const ownerUrl = process.env.CHECKS_OWNER_DATABASE_URL;
    if (!ownerUrl) throw new Error("CHECKS_OWNER_DATABASE_URL is needed for --returns-policy");
    const ownerDb = decodeURIComponent(new URL(ownerUrl).pathname.replace(/^\//, ""));
    if (ownerDb !== db || !CHECKS_DB.test(ownerDb)) throw new Error(`refusing to record a policy fixture in "${ownerDb}"`);
    const owner = new Client({ connectionString: ownerUrl });
    await owner.connect();
    try {
      await owner.query(
        `INSERT INTO platform_policy_approvals (policy_key, for_org, policy_version, founder_approval, accountant_approval, reference)
         VALUES ('returns.posting', $1, 'check-fixture', 'browser check fixture', 'browser check fixture', 'not a real approval: a throwaway company in the checks database')`,
        [orgId],
      );
    } finally { await owner.end(); }
    await withOrg(ownerId, orgId, (tx, ctx) => updateReturnSettings(tx, ctx, { postingEnabled: true, windowDays: null, refundNeedsSecondPerson: false }));
  }
  await getPool().end();
  process.stdout.write(JSON.stringify({ email, password, orgName, ...(cashier ? { cashier } : {}) }) + "\n");
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
