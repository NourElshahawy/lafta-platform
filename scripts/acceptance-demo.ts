// The acceptance demo: a separate local database with three companies and one
// sign-in per role, for trying the whole platform by hand.
//
//   npm run acceptance:setup       creates the database if missing, applies migrations and builds the
//                                  companies once. Run again: nothing is deleted or rebuilt; it only
//                                  writes new passwords.
//   npm run acceptance:passwords   new strong passwords for every demo account (a different one each)
//   npm run acceptance:start       runs the app on http://localhost:3000 against the demo database
//
// The database is lafta_acceptance_demo (LAFTA_ACCEPTANCE_DB may name another one that starts with
// "lafta_acceptance_"). It is never lafta, lafta_test, lafta_demo_shop or any other database, and this
// script never drops anything.
//
// Passwords are random, shown once in the terminal and written to .lafta-demo/ACCEPTANCE_ACCOUNTS.md,
// a folder that git ignores. They exist only in the local demo database.
//
// No paid service is used or switched on (decision D-COST-001): the app runs with LAFTA_PAID_SERVICES
// empty and account mail goes to local files in .lafta-mail/.
import { setVatStatus } from "@/modules/tax/status";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { bootstrap } from "./bootstrap-db";
import { migrate } from "./migrate";
import { seedDemo } from "./seed-demo";
import { setOperator } from "./platform-operator";
import { buyStock, cashierShift, contractorOrder, createShop, crmCustomer, newFeatureExamples, openingCapital, SHOP_NAME } from "./electrical-shop/shop";
import { setPool, withNewOrg, withOrg, withUser, type Ctx, type Tx } from "@/server/kernel/db";
import { accessForMembership } from "@/server/kernel/access";
import { createUser, findUserByEmail, hashPassword } from "@/modules/identity/service";
import { addMember, createOrganization, newOrgId } from "@/modules/orgs/service";
import { createCustomer } from "@/modules/catalog/service";
import { addActivity, convertLead, createLead, openTicket, qualifyLead } from "@/modules/crm/service";
import { createPortalLink } from "@/modules/portal/service";
import { SYSTEMS, visibleLinks, workspaceState } from "@/modules/products/registry";

const ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(ROOT, ".lafta-demo");
const OUT_FILE = path.join(OUT_DIR, "ACCEPTANCE_ACCOUNTS.md");
const DOMAIN = "lafta-demo.example.com";
const OWNER_EMAIL = `owner@${DOMAIN}`;
const SALON_OWNER_EMAIL = `salon.owner@${DOMAIN}`;
const OPERATOR_EMAIL = `operator@platform.${DOMAIN}`;
const SERVICES_NAME = "لفتة للاستشارات والخدمات (شركة تجريبية بدون فروع)";

function loadEnvLocal() {
  const file = path.join(ROOT, ".env.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
  }
}

function config() {
  loadEnvLocal();
  const db = process.env.LAFTA_ACCEPTANCE_DB ?? "lafta_acceptance_demo";
  // Only a database made for this demo. Anything else (lafta, lafta_test, lafta_demo_shop…) is refused.
  if (!/^lafta_acceptance_[a-z0-9_]+$/.test(db)) throw new Error(`refusing to use "${db}": the acceptance demo only works in a database named lafta_acceptance_…`);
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
    port: process.env.LAFTA_ACCEPTANCE_PORT ?? "3000",
  };
}
type Config = ReturnType<typeof config>;

/** A strong password: 18 random bytes, with a letter, a digit and a symbol guaranteed. */
const newPassword = () => `Lf7-${randomBytes(18).toString("base64url")}`;

/** LAFTA sets a plan with a local script; no payment is involved. The demo gets room to add people for a year. */
async function setPlan(c: Config, orgId: string) {
  const pool = new Pool({ connectionString: c.ownerUrl, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
    await client.query(
      "UPDATE subscriptions SET plan = 'growth', status = 'active', current_period_end = now() + interval '12 months', updated_at = now() WHERE org_id = $1",
      [orgId],
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
}

/** Adds a person with a role and makes the membership active (the demo team does not go through invitations). */
async function member(ownerId: string, orgId: string, m: { email: string; name: string; roleKey: string; branchId?: string | null }) {
  const existing = await withUser(null, (tx) => findUserByEmail(tx, m.email));
  const user = existing ?? (await withUser(null, (tx) => createUser(tx, { email: m.email, name: m.name, password: null })));
  await withOrg(ownerId, orgId, async (tx, ctx) => {
    await addMember(tx, ctx, { email: m.email, name: m.name, roleKey: m.roleKey, branchId: m.branchId ?? null });
    await tx.query("UPDATE memberships SET status = 'active' WHERE user_id = $1", [user.id]);
  });
  return user;
}

async function build(c: Config, log: (s: string) => void) {
  // 1. The electrical tools shop: two branches, stock, suppliers, purchases, a cashier shift, an invoiced order, returns.
  log(`building ${SHOP_NAME}…`);
  const shop = await createShop({ ownerEmail: OWNER_EMAIL, ownerName: "صاحب الشركات (ديمو)", ownerPassword: newPassword(), teamDomain: `shop.${DOMAIN}` });
  await setPlan(c, shop.orgId);
  await openingCapital(shop);
  await buyStock(shop);
  const crm = await crmCustomer(shop);
  await cashierShift(shop, crm.customerId);
  await contractorOrder(shop);
  await newFeatureExamples(shop);
  // Two more people: a cashier in the second branch (so each branch has its own till person) and an
  // accountant limited to the second branch (to see how company-wide reports are withheld from them).
  await member(shop.owner.id, shop.orgId, { email: `cashierb@shop.${DOMAIN}`, name: "كاشير فرع مدينة نصر (تجريبي)", roleKey: "receptionist", branchId: shop.branchB });
  await member(shop.owner.id, shop.orgId, { email: `accountantb@shop.${DOMAIN}`, name: "محاسب فرع مدينة نصر (تجريبي)", roleKey: "accountant", branchId: shop.branchB });

  // 2. The salon: two branches and four months of bookings, invoices, expenses, store orders, a site and a listing.
  log("building the salon (four months of history, this takes a minute)…");
  const salon = await seedDemo({ email: SALON_OWNER_EMAIL, password: newPassword(), days: 120, ownerUrl: c.ownerUrl, log: () => {} });
  const salonOwner = (await withUser(null, (tx) => findUserByEmail(tx, SALON_OWNER_EMAIL)))!;
  // The same person owns the shop and the salon (one account, several companies).
  await member(salonOwner.id, salon.orgId, { email: OWNER_EMAIL, name: "صاحب الشركات (ديمو)", roleKey: "owner" });

  // 3. A services company with no branches at all (D-ORG-005), run from the CRM.
  log("building the services company without branches…");
  const servicesId = newOrgId();
  await withNewOrg(shop.owner.id, servicesId, (tx) =>
    createOrganization(tx, shop.owner.id, servicesId, { name: SERVICES_NAME, businessType: "services", branchName: null }));
  await withOrg(shop.owner.id, servicesId, (tx, ctx) => setVatStatus(tx, ctx, "registered")); // a demo company that charges VAT
  await setPlan(c, servicesId);
  const crmUser = await member(shop.owner.id, servicesId, { email: `crm@services.${DOMAIN}`, name: "موظف متابعة العملاء (تجريبي)", roleKey: "receptionist" });
  const asCrm = <T>(fn: (tx: Tx, ctx: Ctx) => Promise<T>) => withOrg(crmUser.id, servicesId, fn);
  const client1 = await asCrm((tx, ctx) => createCustomer(tx, ctx, { name: "مصنع الدلتا للبلاستيك (عميل تجريبي)", phone: "01000000301", email: "ops@delta.example.com" }));
  const lead = await asCrm((tx, ctx) => createLead(tx, ctx, { name: "شركة الواحة للتوريدات (تجريبي)", phone: "01000000302", source: "referral", interest: "دراسة جدوى لفرع جديد" }));
  await asCrm((tx, ctx) => qualifyLead(tx, ctx, lead.id));
  const conv = await asCrm((tx, ctx) => convertLead(tx, ctx, lead.id, { title: "دراسة جدوى فرع الإسكندرية", value: 4500000 }));
  await asCrm((tx, ctx) => addActivity(tx, ctx, { customerId: conv.customerId, opportunityId: conv.opportunityId, kind: "follow_up", subject: "إرسال عرض السعر النهائي", dueAt: new Date(Date.now() + 2 * 86_400_000).toISOString() }));
  await asCrm((tx, ctx) => createLead(tx, ctx, { name: "أ. كريم منصور (تجريبي)", phone: "01000000303", source: "phone", interest: "استشارة تسعير" }));
  await asCrm((tx, ctx) => openTicket(tx, ctx, { customerId: client1, subject: "تعديل على تقرير الشهر اللي فات", body: "العميل طالب إضافة مقارنة بالربع السابق.", channel: "email", priority: "high" }));
  log("done building.");
}

/**
 * The LAFTA platform operator of the demo: an account with no company at all,
 * named as an operator by the database owner (the only way to become one).
 * Safe to run again.
 */
async function ensureOperator(c: Config) {
  const existing = await withUser(null, (tx) => findUserByEmail(tx, OPERATOR_EMAIL));
  if (!existing) await withUser(null, (tx) => createUser(tx, { email: OPERATOR_EMAIL, name: "مشغّل منصة لفتة (ديمو)", password: newPassword() }));
  await setOperator(c.ownerUrl, "grant", OPERATOR_EMAIL, "acceptance demo operator");
}

interface Account { company: string; name: string; email: string; password: string; roles: string; branches: string; opens: string }

const ROLE_AR: Record<string, string> = { owner: "المالك", admin: "مدير", branch_manager: "مدير فرع", accountant: "محاسب", receptionist: "استقبال / كاشير", provider: "مقدّم خدمة" };

/** Gives every demo account a new password and describes what it can open, from its real permissions. */
async function writeAccounts(c: Config): Promise<{ accounts: Account[]; portal: string | null }> {
  const users = await withUser(null, async (tx) => (await tx.query<{ id: string; email: string; name: string }>(
    "SELECT id, email, name FROM users WHERE email LIKE '%.example.com' ORDER BY created_at")).rows);
  const passwords = new Map<string, string>();
  for (const u of users) {
    const pw = newPassword();
    const hash = await hashPassword(pw);
    await withUser(null, (tx) => tx.query("UPDATE users SET password_hash = $2 WHERE id = $1", [u.id, hash]));
    passwords.set(u.id, pw);
  }
  // Sign-ins made with the old passwords end here.
  await withUser(null, (tx) => tx.query("DELETE FROM sessions WHERE user_id = ANY ($1)", [users.map((u) => u.id)]));

  const owner = (await withUser(null, (tx) => findUserByEmail(tx, OWNER_EMAIL)))!;
  const orgs = await withUser(owner.id, async (tx) => (await tx.query<{ id: string; name: string }>(
    "SELECT o.id, o.name FROM organizations o JOIN memberships m ON m.org_id = o.id WHERE m.user_id = $1 ORDER BY o.created_at", [owner.id])).rows);

  const accounts: Account[] = [];
  let portal: string | null = null;
  for (const org of orgs) {
    await withOrg(owner.id, org.id, async (tx, ctx) => {
      const branchName = new Map((await tx.query<{ id: string; name: string }>("SELECT id, name FROM branches")).rows.map((b) => [b.id, b.name]));
      const ms = await tx.query<{ id: string; user_id: string; email: string; name: string }>(
        "SELECT m.id, m.user_id, u.email, u.name FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = app_current_org() AND m.status = 'active' ORDER BY m.created_at");
      for (const m of ms.rows) {
        const roles = await tx.query<{ key: string; branch_id: string | null }>(
          "SELECT r.key, ra.branch_id FROM role_assignments ra JOIN roles r ON r.id = ra.role_id WHERE ra.membership_id = $1", [m.id]);
        const access = await accessForMembership(tx, m.id);
        const wide = [...access.grants.values()].some((g) => g === "*");
        const ids = new Set<string>();
        for (const g of access.grants.values()) if (g !== "*") g.forEach((b) => ids.add(b));
        const opens = SYSTEMS.filter((s) => workspaceState(s, access) === "open")
          .map((s) => `${s.nameAr} (${visibleLinks(s, access).map((l) => l.labelAr).join("، ")})`).join(" · ");
        accounts.push({
          company: org.name, name: m.name, email: m.email, password: passwords.get(m.user_id) ?? "(unchanged)",
          roles: roles.rows.map((r) => ROLE_AR[r.key] ?? r.key).join(" + "),
          branches: wide ? (branchName.size ? "كل الفروع" : "الشركة من غير فروع") : [...ids].map((b) => branchName.get(b) ?? b).join("، ") || "—",
          opens: opens || "—",
        });
      }
      // One customer portal link (salon): a private page for a customer, no account needed.
      if (!portal && org.name.includes("ليالي")) {
        const cust = await tx.query<{ id: string }>(
          "SELECT c.id FROM customers c WHERE EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = c.id) ORDER BY c.created_at LIMIT 1");
        if (cust.rows[0]) portal = `http://localhost:${c.port}/portal/${(await createPortalLink(tx, ctx, cust.rows[0].id, 30)).token}`;
      }
    });
  }

  const lines: string[] = [];
  lines.push("# LAFTA — حسابات الديمو المحلية (Acceptance Demo)", "");
  lines.push("**الملف ده محلي ومش متتبَّع في Git. ماتنسخوش في README ولا PR ولا أي مكان عام.**", "");
  lines.push(`- قاعدة البيانات: \`${c.db}\` (محلية، مستقلة)`, `- الرابط: http://localhost:${c.port}/login`, `- اتكتب: ${new Date().toISOString()}`,
    "- كلمات السر دي للديمو المحلية بس. لتغييرها كلها: `npm run acceptance:passwords`", "");
  let company = "";
  for (const a of accounts) {
    if (a.company !== company) {
      company = a.company;
      lines.push(`## ${company}`, "", "| الاسم | الدور | الفروع | الإيميل | كلمة السر | يقدر يفتح |", "|---|---|---|---|---|---|");
    }
    lines.push(`| ${a.name} | ${a.roles} | ${a.branches} | \`${a.email}\` | \`${a.password}\` | ${a.opens} |`);
  }
  const operator = await withUser(null, (tx) => findUserByEmail(tx, OPERATOR_EMAIL));
  if (operator) {
    lines.push("", "## مالك منصة لفتة (مش مالك شركة)", "",
      `- الرابط: http://localhost:${c.port}/platform/login (اللوحة: \`/platform\`)`,
      `- الإيميل: \`${OPERATOR_EMAIL}\``, `- كلمة السر: \`${passwords.get(operator.id) ?? "(unchanged)"}\``,
      "- الحساب ده مالوش أي شركة: بيشوف أرقام المنصة وبيانات الشركات التعريفية بس، ومايقدرش يفتح بيانات أي شركة.",
      "- لتغيير كلمة السر: `npm run acceptance:passwords`. لسحب الصلاحية أو منحها: `npx tsx scripts/platform-operator.ts revoke|grant <email>` (بـOWNER_DATABASE_URL بتاع قاعدة الديمو).");
  }
  lines.push("", "## بوابة العميل", "",
    portal ? `رابط خاص لعميلة من عملاء الصالون (صالح 30 يوم، من غير حساب): ${portal}` : "مفيش رابط اتعمل.",
    "", "روابط عامة من غير تسجيل دخول (بعد تشغيل التطبيق): `/market` (دليل لفتة)، ومتجر وموقع الصالون من صفحاتهم في لوحة الصالون.", "");
  lines.push("## أدوار مش متنفذة", "",
    "- إجراءات مالك المنصة على الشركات (إيقاف، حذف، تغيير باقة من اللوحة، دخول بدل مستخدم): NOT IMPLEMENTED. اللوحة عرض فقط.",
    "- دور «موظف CRM» مستقل: NOT IMPLEMENTED (مفيش أدوار مخصصة لسه). أقرب حساب: «موظف متابعة العملاء» في شركة الخدمات بدور الاستقبال.",
    "- حساب دخول للعميل: NOT IMPLEMENTED. العميل بيدخل بوابته برابط خاص، ويطلب من المتجر من غير حساب.", "");
  if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT_FILE, lines.join("\n"), "utf8");
  return { accounts, portal };
}

function show(c: Config, r: { accounts: Account[]; portal: string | null }) {
  console.log(`\nLAFTA acceptance demo — database ${c.db}\nLogin: http://localhost:${c.port}/login\n`);
  let company = "";
  for (const a of r.accounts) {
    if (a.company !== company) { company = a.company; console.log(`\n${company}`); }
    console.log(`  ${a.roles.padEnd(18)} ${a.email.padEnd(48)} ${a.password}   [${a.branches}]`);
  }
  console.log(`\nLAFTA platform operator (not a company owner): http://localhost:${c.port}/platform/login   ${OPERATOR_EMAIL}   password in the file below`);
  if (r.portal) console.log(`\nCustomer portal link: ${r.portal}`);
  console.log(`\nSaved (not tracked by git): ${OUT_FILE}\nRun the app: npm run acceptance:start\n`);
}

async function setup() {
  const c = config();
  await bootstrap({ adminUrl: c.adminUrl, dbName: c.db, ownerPassword: "lafta_owner", appPassword: "lafta_app" });
  await migrate(c.ownerUrl, () => {});
  const pool = new Pool({ connectionString: c.appUrl, max: 8 });
  setPool(pool);
  try {
    const existing = await withUser(null, (tx) => findUserByEmail(tx, OWNER_EMAIL));
    if (existing) console.log(`The demo is already in ${c.db}. Its data stays as it is; only new passwords are written.`);
    else await build(c, (s) => console.log(`  ${s}`));
    await ensureOperator(c);
    show(c, await writeAccounts(c));
  } finally {
    await pool.end();
  }
}

async function passwords() {
  const c = config();
  const pool = new Pool({ connectionString: c.appUrl, max: 4 });
  setPool(pool);
  try {
    if (!(await withUser(null, (tx) => findUserByEmail(tx, OWNER_EMAIL)))) throw new Error(`no demo in ${c.db}; run: npm run acceptance:setup`);
    await migrate(c.ownerUrl, () => {});
    await ensureOperator(c);
    show(c, await writeAccounts(c));
  } finally {
    await pool.end();
  }
}

function start() {
  const c = config();
  console.log(`Starting LAFTA on http://localhost:${c.port} with the demo database ${c.db} (Ctrl+C to stop)…`);
  const child = spawn("npx", ["next", "dev", "-p", c.port], {
    cwd: ROOT, stdio: "inherit", shell: process.platform === "win32",
    // Paid services stay off whatever the shell has set; account mail goes to local files.
    env: { ...process.env, DATABASE_URL: c.appUrl, OWNER_DATABASE_URL: c.ownerUrl, LAFTA_PAID_SERVICES: "", LAFTA_MAIL_DRIVER: "file", LAFTA_APP_URL: `http://localhost:${c.port}` },
  });
  child.on("exit", (code) => process.exit(code ?? 0));
}

const cmd = process.argv[2];
const jobs: Record<string, () => unknown> = { setup, passwords, start };
if (!cmd || !jobs[cmd]) {
  console.error("usage: tsx scripts/acceptance-demo.ts setup | passwords | start");
  process.exit(2);
}
Promise.resolve(jobs[cmd]!()).catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
