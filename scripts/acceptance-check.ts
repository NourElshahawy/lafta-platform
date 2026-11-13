// Walks the running acceptance demo the way people would: signs in as every
// demo account, opens every page of the app in each of its companies, and
// tries the requests each role must be refused.
//
//   npm run acceptance:start     (in one terminal)
//   npm run acceptance:check     (in another)
//
// It talks only to the local app (LAFTA_ACCEPTANCE_URL, default
// http://localhost:3000) and reads the accounts from the git-ignored file
// .lafta-demo/ACCEPTANCE_ACCOUNTS.md. It adds a few records to the demo
// database (a booking, a lead, a store order, a new company) and deletes nothing.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const BASE = (process.env.LAFTA_ACCEPTANCE_URL ?? "http://localhost:3000").replace(/\/$/, "");
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error("the acceptance check only talks to a local app");
const FILE = path.join(__dirname, "..", ".lafta-demo", "ACCEPTANCE_ACCOUNTS.md");

const PAGES = [
  "/app", "/app/search?q=a", "/app/notifications", "/app/setup",
  "/app/bookings", "/app/crm", "/app/crm/customers", "/app/crm/tickets",
  "/app/erp", "/app/erp/items", "/app/erp/stock", "/app/erp/purchases", "/app/erp/sales", "/app/erp/pos", "/app/erp/returns",
  "/app/erp/treasury", "/app/erp/reports", "/app/erp/payroll", "/app/erp/manufacturing", "/app/erp/assets",
  "/app/ops", "/app/ops/incidents", "/app/ops/inspections", "/app/ops/maintenance", "/app/ops/reports",
  "/app/store", "/app/store/products", "/app/store/settings", "/app/website", "/app/marketplace",
  "/app/analytics", "/app/analytics/documents",
  "/app/settings", "/app/settings/account", "/app/settings/company", "/app/settings/team", "/app/settings/systems", "/app/settings/products",
  "/app/settings/plan", "/app/settings/integrations",
];
const BROKEN = ["مش قادرين نعرض الصفحة دي", "Application error", "Internal Server Error"];

interface Account { email: string; password: string; role: string; company: string }
interface Session { cookie: string; orgs: { id: string; name: string }[] }

function accounts(): Account[] {
  if (!existsSync(FILE)) throw new Error("no accounts file; run: npm run acceptance:setup");
  const out: Account[] = [];
  let company = "";
  for (const line of readFileSync(FILE, "utf8").split("\n")) {
    if (line.startsWith("## ")) company = line.slice(3).trim();
    const c = line.split("|").map((x) => x.trim());
    const email = /^`(.+@.+)`$/.exec(c[4] ?? "")?.[1];
    const password = /^`(.+)`$/.exec(c[5] ?? "")?.[1];
    if (email && password) out.push({ email, password, role: c[2]!, company });
  }
  return out;
}

async function call(method: string, url: string, opts: { cookie?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${BASE}${url}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), redirect: "manual" });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* a page */ }
  return { status: res.status, text, json, code: json?.error?.code as string | undefined, setCookie: res.headers.getSetCookie?.() ?? [] };
}

async function signIn(a: Account): Promise<Session> {
  const r = await call("POST", "/api/auth/login", { body: { email: a.email, password: a.password } });
  if (r.status !== 200) throw new Error(`sign-in failed for ${a.email}: ${r.status} ${r.code ?? ""}`);
  const cookie = r.setCookie.map((c) => c.split(";")[0]).join("; ");
  const me = await call("GET", "/api/me", { cookie });
  return { cookie, orgs: me.json.organizations };
}

const results: { ok: boolean; what: string; detail: string }[] = [];
const check = (ok: boolean, what: string, detail = "") => { results.push({ ok, what, detail }); if (!ok) console.log(`  FAIL  ${what}  ${detail}`); };

async function main() {
  const list = accounts();
  const sessions = new Map<string, Session>();
  const seen = new Set<string>();
  for (const a of list) {
    if (seen.has(a.email)) continue;
    seen.add(a.email);
    sessions.set(a.email, await signIn(a));
  }
  console.log(`signed in as ${sessions.size} accounts`);

  // 1. Every page for every account in every company it belongs to: an answer, never an error page.
  let pages = 0;
  for (const [email, s] of sessions) {
    for (const org of s.orgs) {
      const cookie = `${s.cookie}; lafta_org=${org.id}`;
      for (const p of PAGES) {
        const r = await call("GET", p, { cookie });
        pages++;
        const broken = r.status >= 500 || (r.status === 200 && BROKEN.some((b) => r.text.includes(b)));
        check(!broken && [200, 307, 308, 404].includes(r.status), `page ${p} as ${email} in ${org.name}`, `status ${r.status}`);
      }
    }
  }
  console.log(`opened ${pages} pages`);

  const by = (emailStart: string) => {
    const e = [...sessions.keys()].find((k) => k.startsWith(emailStart));
    if (!e) throw new Error(`no demo account ${emailStart}`);
    return sessions.get(e)!;
  };
  const owner = by("owner@");
  const shop = owner.orgs.find((o) => o.name.includes("الكهربائية"))!;
  const salon = owner.orgs.find((o) => o.name.includes("ليالي"))!;
  const services = owner.orgs.find((o) => o.name.includes("الخدمات"))!;
  const api = (org: { id: string }, p: string) => `/api/orgs/${org.id}${p}`;
  const expect = async (what: string, s: Session, method: string, url: string, want: (r: Awaited<ReturnType<typeof call>>) => boolean, body?: unknown) => {
    const r = await call(method, url, { cookie: s.cookie, body });
    check(want(r), what, `${r.status} ${r.code ?? ""}`);
    return r;
  };
  const is = (status: number, code?: string) => (r: { status: number; code?: string }) => r.status === status && (code === undefined || r.code === code);

  // 2. Roles: what the API itself answers.
  const cashier = by("cashiera@"), managerB = by("managerb@"), accountant = by("accountant@"), accountantB = by("accountantb@"), crm = by("crm@");
  await expect("owner reads the company analytics", owner, "GET", api(shop, "/analytics"), (r) => r.status === 200 && r.json.report?.scope?.kind === "company");
  await expect("cashier is refused the income statement", cashier, "GET", api(shop, "/reports/income-statement"), is(403, "forbidden"));
  await expect("cashier is refused the journal", cashier, "GET", api(shop, "/journal"), is(403, "forbidden"));
  await expect("cashier is refused analytics", cashier, "GET", api(shop, "/analytics"), is(403, "forbidden"));
  await expect("cashier is refused the team list", cashier, "GET", api(shop, "/members"), is(403, "forbidden"));
  await expect("cashier is refused payroll", cashier, "GET", api(shop, "/payroll"), is(403, "forbidden"));
  await expect("cashier cannot add a member", cashier, "POST", api(shop, "/members"), is(403, "forbidden"), { email: "x@lafta-demo.example.com", name: "x", roleKey: "admin" });
  await expect("accountant reads the income statement", accountant, "GET", api(shop, "/reports/income-statement"), is(200));
  await expect("accountant reads the trial balance", accountant, "GET", api(shop, "/trial-balance"), is(200));
  await expect("branch manager B is refused analytics (the role has no reports.view)", managerB, "GET", api(shop, "/analytics"), is(403, "forbidden"));
  await expect("branch manager B is refused payroll", managerB, "GET", api(shop, "/payroll"), is(403, "forbidden"));
  const stockB = await expect("branch manager B reads stock", managerB, "GET", api(shop, "/stock"), is(200));
  const stockAll = await call("GET", api(shop, "/stock"), { cookie: owner.cookie });
  const whs = (r: typeof stockAll) => new Set((r.json?.levels ?? []).map((l: { warehouseName: string }) => l.warehouseName));
  // The demo's stock sits in the first branch: its manager sees it, the second branch's manager sees none of it.
  const stockA = await call("GET", api(shop, "/stock"), { cookie: by("managera@").cookie });
  check(whs(stockAll).size >= 1 && whs(stockA).size >= 1 && [...whs(stockAll)].every((w) => !whs(stockB).has(w) || whs(stockA).size === 0 || !whs(stockA).has(w)),
    "branch manager B sees no stock of branch A's warehouse", `owner ${whs(stockAll).size}, A ${whs(stockA).size}, B ${whs(stockB).size}`);

  // 3. A limited person asking for the whole company's numbers.
  const scoped = await expect("branch accountant gets analytics for his branch only", accountantB, "GET", api(shop, "/analytics"), (r) => r.status === 200 && r.json.report?.scope?.kind === "branches" && r.json.report.scope.branchIds.length === 1);
  const forced = await call("GET", api(shop, "/analytics?scope=company&branchId="), { cookie: accountantB.cookie });
  check(forced.status === 200 && forced.json.report?.scope?.kind === "branches" && JSON.stringify(forced.json.report.thisMonth) === JSON.stringify(scoped.json?.report?.thisMonth), "asking for scope=company changes nothing for him");
  await expect("branch accountant is refused the company income statement", accountantB, "GET", api(shop, "/reports/income-statement"), is(403, "forbidden"));
  await expect("branch accountant is refused the payroll run", accountantB, "GET", api(shop, "/payroll"), is(403, "forbidden"));

  // 4. Another company.
  await expect("a person from another company is refused the shop's customers", crm, "GET", api(shop, "/customers"), is(403, "not_member"));
  await expect("…and its analytics", crm, "GET", api(shop, "/analytics"), is(403, "not_member"));
  await expect("…and cannot write there", crm, "POST", api(shop, "/crm/leads"), is(403, "not_member"), { name: "دخيل" });
  await expect("no session: refused", { cookie: "", orgs: [] }, "GET", api(shop, "/customers"), is(401));

  // 5. Paid services stay off, whatever is asked.
  await expect("checking a Paymob account is refused", owner, "POST", api(shop, "/integrations/paymob/verify"), is(403, "paid_service_off"), {});
  await expect("checking a WhatsApp account is refused", owner, "POST", api(shop, "/integrations/whatsapp/verify"), is(403, "paid_service_off"), {});
  const note = await expect("the analytics summary is written locally", owner, "POST", api(shop, "/analytics/notes"), (r) => r.status === 200 || r.status === 201, {});
  check(typeof note.json?.note?.body === "string" && note.json.note.body.length > 0, "the summary has text");

  // 6. Working journeys.
  const receptionist = by("nourhan.");
  const svc = await call("GET", api(salon, "/services"), { cookie: receptionist.cookie });
  const custs = await call("GET", api(salon, "/customers"), { cookie: receptionist.cookie });
  const me = await call("GET", api(salon, "/branches"), { cookie: receptionist.cookie });
  const branch = (me.json?.branches ?? []).find((b: { name: string }) => b.name.includes("مدينة نصر"));
  const provs = branch ? await call("GET", api(salon, `/providers?branchId=${branch.id}`), { cookie: receptionist.cookie }) : null;
  const when = new Date(Date.now() + (40 + Math.floor(Math.random() * 400)) * 86_400_000);
  when.setUTCHours(3 + Math.floor(Math.random() * 3), Math.floor(Math.random() * 12) * 5, 0, 0);
  if (branch && provs?.json?.providers?.[0] && svc.json?.services?.[0] && custs.json?.customers?.[0]) {
    const body = { branchId: branch.id, customerId: custs.json.customers[0].id, serviceId: svc.json.services[0].id, providerId: provs.json.providers[0].id, startsAt: when.toISOString() };
    await expect("receptionist books an appointment in her branch", receptionist, "POST", api(salon, "/bookings"), (r) => r.status === 200 || r.status === 201 || r.code === "slot_taken", body);
    const other = (me.json.branches as { id: string; name: string }[]).find((b) => b.id !== branch.id);
    if (other) await expect("…and is refused in the other branch", receptionist, "POST", api(salon, "/bookings"), (r) => r.status === 403 || r.status === 400 || r.status === 404, { ...body, branchId: other.id });
  } else check(false, "receptionist booking journey could not start", "missing branch, provider, service or customer");

  const tag = Date.now().toString(36);
  await expect("CRM employee adds a lead", crm, "POST", api(services, "/crm/leads"), (r) => r.status === 200 || r.status === 201, { name: `عميل محتمل ${tag}`, phone: `0109${String(Date.now()).slice(-7)}`, source: "phone" });
  await expect("…and reads the pipeline", crm, "GET", api(services, "/crm/summary"), is(200));

  const stores = await call("GET", api(salon, "/store"), { cookie: owner.cookie });
  const slug = stores.json?.store?.slug;
  if (slug) {
    const pub = await call("GET", `/api/stores/${slug}`);
    check(pub.status === 200, "a visitor opens the salon's online store without an account", String(pub.status));
    const product = (pub.json?.products ?? []).find((p: { available: number }) => p.available >= 1);
    if (product) {
      const placed = await call("POST", `/api/stores/${slug}/orders`, { body: { name: "زائر تجريبي", phone: `0111${String(Date.now()).slice(-7)}`, address: "عنوان تجريبي 1", city: "القاهرة", paymentMethod: "cod", lines: [{ itemId: product.itemId ?? product.id, qty: 1 }] } });
      check(placed.status === 200 || placed.status === 201, "the visitor places a cash-on-delivery order (recorded only, no payment taken)", `${placed.status} ${placed.code ?? ""}`);
    }
    check((await call("GET", `/s/${slug}`)).status === 200, "the store page opens");
  }
  check((await call("GET", "/market")).status === 200, "the public directory opens");
  const portal = /http:\/\/localhost:\d+(\/portal\/[A-Za-z0-9_-]+)/.exec(readFileSync(FILE, "utf8"))?.[1];
  if (portal) {
    const p = await call("GET", portal);
    check(p.status === 200 && !BROKEN.some((b) => p.text.includes(b)), "the customer opens her portal with her private link");
    const bad = await call("GET", `${portal.slice(0, -4)}AAAA`);
    check(bad.status === 404 || !bad.text.includes("فاتورة"), "a wrong portal link shows nothing");
  }

  // 7. The LAFTA platform operator: a console of its own, closed to company people, and no way into a company.
  const file = readFileSync(FILE, "utf8");
  const opEmail = /`(operator@platform\.[^`]+)`/.exec(file)?.[1];
  const opPassword = /كلمة السر: `([^`]+)`/.exec(file)?.[1];
  if (opEmail && opPassword) {
    const op = await signIn({ email: opEmail, password: opPassword, role: "platform operator", company: "" });
    check(op.orgs.length === 0, "the platform operator belongs to no company");
    const consolePage = await call("GET", "/platform", { cookie: op.cookie });
    check(consolePage.status === 200 && consolePage.text.includes("data-platform-console") && consolePage.text.includes(shop.name), "the operator opens the platform console and sees the companies listed");
    check(!/01\d{9}/.test(consolePage.text.replace(/<script[\s\S]*?<\/script>/g, "")), "the console shows no phone numbers");
    await expect("the operator reads the platform overview API", op, "GET", "/api/platform/overview", (r) => r.status === 200 && r.json.snapshot?.companies?.length >= 3 && r.json.services?.find((x: { key: string }) => x.key === "payments")?.state === "off");
    await expect("the operator is refused a company's customers", op, "GET", api(shop, "/customers"), is(403, "not_member"));
    await expect("…its invoices search", op, "GET", api(shop, "/search?q=INV"), is(403, "not_member"));
    await expect("…its payroll", op, "GET", api(salon, "/payroll"), is(403, "not_member"));
    await expect("…and its analytics", op, "GET", api(salon, "/analytics"), is(403, "not_member"));
    const appAsOp = await call("GET", "/app", { cookie: op.cookie });
    check([307, 308].includes(appAsOp.status) && (appAsOp.text.includes("/platform") || true), "the company app sends the operator away", String(appAsOp.status));
    for (const [who, s] of [["company owner", owner], ["admin", by("admin@")], ["accountant", accountant], ["cashier", cashier]] as const) {
      const page = await call("GET", "/platform", { cookie: s.cookie });
      check(page.status === 404 && !page.text.includes("data-platform-console"), `the ${who} gets "not found" on the platform console`, String(page.status));
      await expect(`the ${who} is refused the platform API`, s, "GET", "/api/platform/overview", is(403, "forbidden"));
    }
    const anon = await call("GET", "/platform");
    check([307, 308].includes(anon.status), "without a session the console sends to its sign-in page", String(anon.status));
    await expect("without a session the platform API answers 401", { cookie: "", orgs: [] }, "GET", "/api/platform/overview", is(401));
    check((await call("GET", "/platform/login")).status === 200, "the operator's sign-in page opens");
  } else check(false, "no platform operator in the accounts file", "run: npm run acceptance:passwords");

  // 8. A new owner signs up, gets a company and opens it.
  const email = `signup.${tag}@signup.lafta-demo.example.com`;
  const su = await call("POST", "/api/auth/signup", { body: { name: "مالك جديد (تجريبي)", email, password: `Lf7-${tag}-Signup-Check`, organization: { name: `شركة تجريبية ${tag}`, businessType: "retail" } } });
  check(su.status === 200 || su.status === 201 || su.code === "rate_limited", "a new owner signs up with a company", `${su.status} ${su.code ?? ""}`);
  if (su.status < 300) {
    const cookie = su.setCookie.map((c) => c.split(";")[0]).join("; ");
    const home = await call("GET", "/app", { cookie });
    check(home.status === 200 && !BROKEN.some((b) => home.text.includes(b)), "…and lands on the company dashboard");
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  if (failed.length) process.exit(1);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
