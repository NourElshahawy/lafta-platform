// Names who may open the LAFTA platform operator's console (/platform).
// Run by hand on the server as the database owner: the app itself cannot
// make anyone an operator (it has no right on the table), and neither can
// sign-up or any screen.
//
//   npx tsx scripts/platform-operator.ts grant  person@example.com ["note"]
//   npx tsx scripts/platform-operator.ts revoke person@example.com
//   npx tsx scripts/platform-operator.ts list
//
// The account must already exist (sign up, or the acceptance demo). Being an
// operator gives no access to any company's data. Uses OWNER_DATABASE_URL.
import { Client } from "pg";

export async function setOperator(ownerUrl: string, action: "grant" | "revoke", email: string, note = ""): Promise<void> {
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    const u = await client.query<{ id: string }>("SELECT id FROM users WHERE email = $1", [email.trim().toLowerCase()]);
    if (!u.rows[0]) throw new Error(`no account with the email ${email}`);
    if (action === "grant") {
      await client.query(
        `INSERT INTO platform_operators (user_id, note) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET revoked_at = NULL, note = EXCLUDED.note, granted_at = now(), granted_by = current_user`,
        [u.rows[0].id, note.slice(0, 300)],
      );
    } else {
      const r = await client.query("UPDATE platform_operators SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [u.rows[0].id]);
      if (!r.rowCount) throw new Error(`${email} is not an active operator`);
      // Their open sign-ins end with the right.
      await client.query("DELETE FROM sessions WHERE user_id = $1", [u.rows[0].id]);
    }
  } finally {
    await client.end();
  }
}

async function list(ownerUrl: string) {
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    const r = await client.query<{ email: string; granted_at: Date; revoked_at: Date | null; note: string }>(
      "SELECT u.email, o.granted_at, o.revoked_at, o.note FROM platform_operators o JOIN users u ON u.id = o.user_id ORDER BY o.granted_at");
    if (!r.rows.length) console.log("no platform operators");
    for (const x of r.rows) console.log(`${x.revoked_at ? "revoked" : "active "}  ${x.email}  since ${x.granted_at.toISOString().slice(0, 10)}  ${x.note}`);
  } finally {
    await client.end();
  }
}

if (process.argv[1]?.endsWith("platform-operator.ts")) {
  const [cmd, email, note] = process.argv.slice(2);
  const ownerUrl = process.env.OWNER_DATABASE_URL ?? "postgres://lafta_owner:lafta_owner@localhost:5432/lafta";
  const job = cmd === "list" ? list(ownerUrl)
    : (cmd === "grant" || cmd === "revoke") && email ? setOperator(ownerUrl, cmd, email, note).then(() => console.log(`${cmd === "grant" ? "granted" : "revoked"}: ${email}`))
    : Promise.reject(new Error("usage: tsx scripts/platform-operator.ts grant <email> [note] | revoke <email> | list"));
  job.catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
