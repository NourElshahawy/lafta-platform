// Prepares ONE fresh company for a browser check, straight in an isolated test database, so a
// check does not have to sign up again and again (sign-up is limited per address and hour, and
// that limit is not touched here: no counter is read, changed or removed).
//
//   DATABASE_URL=<app role url of lafta_acceptance_checks> npx tsx scripts/browser/check-company.ts "اسم المحل"
//
// It calls the same functions the sign-up route calls (account, company, the ERP as the chosen
// system), so the company is what a sign-up would have made. It is a developer's command that
// needs database credentials; it adds no route and no setting to the app.
//
// It refuses every database except the browser checks' own (lafta_acceptance_checks…): never
// lafta, lafta_test, the founder's review database or a production database.
//
// Output: one JSON line { email, password, orgName } on stdout, for the calling check only.
// The password is random, used for that run, and written nowhere.
import { randomBytes } from "node:crypto";
import { getPool, withNewOrg } from "@/server/kernel/db";
import { createUser } from "@/modules/identity/service";
import { createOrganization, newOrgId } from "@/modules/orgs/service";
import { DEFAULT_BRANCH_NAME, initialProducts, recordInitialChoice } from "@/modules/onboarding/first-run";

export const CHECKS_DB = /^lafta_acceptance_checks(_[a-z0-9]+)?$/;

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const db = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
  if (!CHECKS_DB.test(db)) throw new Error(`refusing to prepare a check company in "${db}": only a database named lafta_acceptance_checks…`);
  if (process.env.NODE_ENV === "production" || process.env.VERCEL) throw new Error("refusing to run in a production environment");

  const tag = randomBytes(4).toString("hex");
  const orgName = process.argv[2]?.trim() || `محل فحص ${tag}`;
  const email = `check-${tag}@example.com`;
  const password = `Check-${randomBytes(9).toString("base64url")}-9`;
  const orgId = newOrgId();
  await withNewOrg("", orgId, async (tx) => {
    const user = await createUser(tx, { email, name: "صاحب المحل", password });
    await createOrganization(tx, user.id, orgId, { name: orgName, businessType: "retail", secondaryActivities: [], branchName: DEFAULT_BRANCH_NAME });
    await recordInitialChoice(tx, { orgId, userId: user.id }, initialProducts(["erp"])!);
  });
  await getPool().end();
  process.stdout.write(JSON.stringify({ email, password, orgName }) + "\n");
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
