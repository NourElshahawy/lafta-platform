// Records that a policy was approved outside the app, so the switch it guards
// can be turned on. Run by the LAFTA platform operator as the owner role, only
// after the founder and an accountant actually signed the policy. Nothing in
// the app can write this record.
//
//   npx tsx scripts/approve-policy.ts --policy returns.posting --version v1 \
//     --founder "Nour, signed 2026-..." --accountant "Name, signed 2026-..." \
//     --reference "where the signed policy is kept" [--org <company id>]
//   npx tsx scripts/approve-policy.ts --revoke <approval id>
//
// Without --org the approval covers every company. Uses OWNER_DATABASE_URL.
import { Client } from "pg";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const url = process.env.OWNER_DATABASE_URL;
  if (!url) throw new Error("OWNER_DATABASE_URL is not set");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const revoke = arg("revoke");
    if (revoke) {
      const r = await client.query("UPDATE platform_policy_approvals SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", [revoke]);
      console.log(r.rowCount ? "revoked" : "no such open approval");
      return;
    }
    const policy = arg("policy");
    const version = arg("version");
    const founder = arg("founder");
    const accountant = arg("accountant");
    const reference = arg("reference");
    if (policy !== "returns.posting" || !version || !founder || !accountant || !reference) {
      throw new Error("give --policy returns.posting --version --founder --accountant --reference (and optionally --org)");
    }
    const r = await client.query<{ id: string }>(
      `INSERT INTO platform_policy_approvals (policy_key, for_org, policy_version, founder_approval, accountant_approval, reference)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [policy, arg("org") ?? null, version, founder, accountant, reference],
    );
    console.log(`recorded approval ${r.rows[0]!.id} for ${policy}${arg("org") ? ` (company ${arg("org")})` : " (every company)"}`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
