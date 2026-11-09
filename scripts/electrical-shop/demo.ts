// A local demo of «محل لفتة للأدوات الكهربائية» in its own database, kept
// between runs, so the whole journey can be browsed in the app.
//
//   npx tsx scripts/electrical-shop/demo.ts setup      creates the database if missing, applies migrations,
//                                                     builds the shop once, and adds examples of newer
//                                                     functions that are missing (never deletes or rebuilds anything)
//   npx tsx scripts/electrical-shop/demo.ts password   sets a new password for the demo admin
//   npx tsx scripts/electrical-shop/demo.ts start      runs the app on http://localhost:3000 against the demo database
//
// Settings (environment, all optional):
//   LAFTA_DEMO_DB        database name, default lafta_demo_shop (never lafta, lafta_test or lafta_flow_check)
//   LAFTA_DEMO_EMAIL     demo admin email, default demo.admin@lafta-electric.example.com
//   LAFTA_DEMO_PASSWORD  the password to set; when missing, a random one is made and printed once.
//                        It is never written to a file.
// Connections come from DATABASE_URL, OWNER_DATABASE_URL and ADMIN_DATABASE_URL (.env.local); only the
// database name is swapped for the demo one.
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { bootstrap } from "../bootstrap-db";
import { migrate } from "../migrate";
import { setPool, withUser } from "@/server/kernel/db";
import { findUserByEmail, hashPassword, passwordSchema } from "@/modules/identity/service";
import { buyStock, cashierShift, contractorOrder, createShop, crmCustomer, loadShop, newFeatureExamples, openingCapital, SHOP_NAME, type Shop } from "./shop";

const ROOT = path.join(__dirname, "..", "..");

/** .env.local values, without overriding what is already set. */
function loadEnvLocal() {
  const file = path.join(ROOT, ".env.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
  }
}

const RESERVED = new Set(["lafta", "lafta_test", "lafta_flow_check", "postgres"]);

function config() {
  loadEnvLocal();
  const db = process.env.LAFTA_DEMO_DB ?? "lafta_demo_shop";
  if (!/^[a-z0-9_]+$/.test(db) || RESERVED.has(db)) throw new Error(`refusing to use "${db}" as the demo database`);
  const swap = (url: string | undefined, fallback: string) => {
    const u = new URL(url ?? fallback);
    u.pathname = `/${db}`;
    return u.toString();
  };
  return {
    db,
    appUrl: swap(process.env.DATABASE_URL, "postgres://lafta_app:lafta_app@localhost:5432/lafta"),
    ownerUrl: swap(process.env.OWNER_DATABASE_URL, "postgres://lafta_owner:lafta_owner@localhost:5432/lafta"),
    adminUrl: process.env.ADMIN_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres",
    email: (process.env.LAFTA_DEMO_EMAIL ?? "demo.admin@lafta-electric.example.com").toLowerCase(),
  };
}

function newPassword(): { password: string; generated: boolean } {
  const given = process.env.LAFTA_DEMO_PASSWORD;
  if (given) return { password: passwordSchema.parse(given), generated: false };
  return { password: `Lafta-${randomBytes(9).toString("base64url")}`, generated: true };
}

function printLogin(c: ReturnType<typeof config>, pw: { password: string; generated: boolean } | null) {
  console.log("\n  Login:     http://localhost:3000/login");
  console.log(`  Email:     ${c.email}`);
  if (pw?.generated) console.log(`  Password:  ${pw.password}   (shown once; not saved anywhere. Lost it? run: demo.ts password)`);
  else if (pw) console.log("  Password:  the one you gave in LAFTA_DEMO_PASSWORD");
  else console.log("  Password:  unchanged (forgot it? run: demo.ts password)");
  console.log(`  Database:  ${c.db}`);
  console.log("  Run app:   npx tsx scripts/electrical-shop/demo.ts start\n");
}

async function setup() {
  const c = config();
  await bootstrap({ adminUrl: c.adminUrl, dbName: c.db, ownerPassword: "lafta_owner", appPassword: "lafta_app" });
  await migrate(c.ownerUrl, (m) => console.log(`  ${m}`));
  const pool = new Pool({ connectionString: c.appUrl, max: 8 });
  setPool(pool);
  try {
    const existing = await withUser(null, (tx) => findUserByEmail(tx, c.email));
    if (existing) {
      console.log(`\nThe demo is already there (${c.email} in ${c.db}). Its data stays as it is.`);
      await addExamples(await loadShop(existing.id, c.email, TEAM_DOMAIN));
      console.log("For a second, fresh copy beside it: LAFTA_DEMO_DB=lafta_demo_shop_2 npx tsx scripts/electrical-shop/demo.ts setup");
      printLogin(c, null);
      return;
    }
    const pw = newPassword();
    console.log(`\nBuilding ${SHOP_NAME}…`);
    const shop = await createShop({ ownerEmail: c.email, ownerName: "مدير الديمو", ownerPassword: pw.password, teamDomain: TEAM_DOMAIN });
    console.log("  company, 2 branches, 2 warehouses, team of 5, 9 items, 2 suppliers, 2 customers");
    await openingCapital(shop);
    console.log("  opening capital 62,000 EGP (manual entry drafted by the accountant, approved by the owner)");
    const p = await buyStock(shop);
    console.log(`  purchases: ${p.po1.number} (received, billed, part paid), ${p.po2.number} (received and billed in two parts), ${p.poCancelled.number} (cancelled)`);
    const crm = await crmCustomer(shop);
    console.log("  CRM: a lead converted to a customer with a deal and a call");
    const pos = await cashierShift(shop, crm.customerId);
    console.log(`  cashier shift: ${[pos.cashSale, pos.cardSale, pos.customerSale, pos.lastUnit].map((s) => s.number).join(", ")}; a retried request did not sell twice; closed 1 EGP short`);
    const so = await contractorOrder(shop);
    console.log(`  customer order ${so.so.number} delivered, invoice ${so.invoice.number}, part paid; ${so.soCancelled.number} cancelled`);
    await addExamples(shop);
    console.log(`\nDone. Company id ${shop.orgId}.`);
    printLogin(c, pw);
  } finally {
    await pool.end();
  }
}

const TEAM_DOMAIN = "lafta-electric.example.com";

async function addExamples(shop: Shop) {
  const added = await newFeatureExamples(shop);
  if (added.length === 0) console.log("  examples of the newer functions: already there");
  for (const a of added) console.log(`  added: ${a}`);
}

async function password() {
  const c = config();
  const pw = newPassword();
  const pool = new Pool({ connectionString: c.appUrl, max: 2 });
  setPool(pool);
  try {
    const hash = await hashPassword(pw.password);
    const n = await withUser(null, async (tx) => {
      const r = await tx.query("UPDATE users SET password_hash = $2 WHERE email = $1", [c.email, hash]);
      return r.rowCount ?? 0;
    });
    if (!n) throw new Error(`no demo user ${c.email} in ${c.db}; run setup first`);
    console.log("\nNew password set. Old sign-ins stay valid until they expire or you sign out.");
    printLogin(c, pw);
  } finally {
    await pool.end();
  }
}

function start() {
  const c = config();
  console.log(`Starting LAFTA on http://localhost:3000 with the demo database ${c.db} (Ctrl+C to stop)…`);
  const child = spawn("npx", ["next", "dev"], {
    cwd: ROOT, stdio: "inherit", shell: process.platform === "win32",
    env: { ...process.env, DATABASE_URL: c.appUrl, OWNER_DATABASE_URL: c.ownerUrl },
  });
  child.on("exit", (code) => process.exit(code ?? 0));
}

const cmd = process.argv[2];
const jobs: Record<string, () => unknown> = { setup, password, start };
if (!cmd || !jobs[cmd]) {
  console.error("usage: npx tsx scripts/electrical-shop/demo.ts setup | password | start");
  process.exit(2);
}
Promise.resolve(jobs[cmd]!()).catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
