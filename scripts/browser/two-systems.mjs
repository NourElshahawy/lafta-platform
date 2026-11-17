// Browser check for the platform's two systems (founder direction of 2026-11-13): run the app in its
// default mode (LAFTA_ACTIVE_PRODUCTS unset) on a LOCAL acceptance database only, then
//   PLATFORM_URL=http://localhost:<port> node scripts/browser/two-systems.mjs      (TWO_OUT for pictures)
// It signs up one new company, so it needs no demo account. No outside call; it drives the Edge
// already on the machine (scripts/browser/cdp.mjs). With every product on (LAFTA_ACTIVE_PRODUCTS=all)
// use npm run acceptance:check and scripts/browser/solo-owner.mjs instead.
import { randomBytes } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';

const P = process.env.PLATFORM_URL || 'http://localhost:3130';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('this check only talks to a local app');
const OUT = process.env.TWO_OUT || './two-systems-out';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, pass, detail = '') => { results.push({ name, pass: !!pass, detail: String(detail) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const HELP = `window.__t = (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text)) || null;
window.__set = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
window.__mask = () => { const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/g; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (re.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(re, 'name@example.com'); }; true`;
const status = (p) => p.responses.filter((r) => r.type === 'Document').at(-1)?.status;
const go = async (p, path) => { await p.goto(P + path, { settle: 900 }); await p.eval(HELP); };
const text = (p) => p.eval(`document.querySelector('main')?.innerText || document.body.innerText`);
const overflow = (p) => p.eval(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
const BROKEN = ['مش قادرين نعرض الصفحة دي', 'Application error', 'Internal Server Error'];
let view = { w: 1280, h: 860, mobile: false, scale: 1 };
const shot = async (p, name) => {
  await p.eval(HELP); await p.eval('window.__mask()');
  const h = Math.min(await p.eval('document.documentElement.scrollHeight'), 6000);
  await p.size(view.w, Math.max(h, view.h), { mobile: view.mobile, scale: view.scale }); await sleep(350);
  await p.shot(`${OUT}/${name}.png`);
  await p.size(view.w, view.h, { mobile: view.mobile, scale: view.scale }); await sleep(150);
};
async function attempt(name, fn) { try { await fn(); } catch (e) { check(name, false, 'threw: ' + e.message.split('\n')[0]); } }
const fetchJson = (p, path, init = {}) => p.eval(`fetch(${JSON.stringify(path)}, ${JSON.stringify(init)}).then(async (r) => ({ status: r.status, body: await r.text() }))`);

const b = await launch({ port: 9367 });
const owner = { email: `two-${randomBytes(4).toString('hex')}@example.com`, password: randomBytes(12).toString('base64url') };
const customer = `عميل تجريبي ${randomBytes(2).toString('hex')}`;

await attempt('two systems', async () => {
  const p = await b.newPage({ width: 1280, height: 860 });

  // ---- sign-up: only Booking and the ERP can be chosen; the rest is listed as deferred
  await go(p, '/signup?activity=salon');
  const hint = await text(p);
  check('sign-up names only systems the platform offers', !/CRM|المتجر|التشغيل|دليل لفتة/.test(hint.split('\n').filter((l) => l.includes('الأنظمة') || l.includes('أول')).join(' ')), hint.split('\n').find((l) => l.includes('الحجوزات')) || '');
  // Since phase 1 the systems are chosen on the sign-up form itself (only those the platform offers),
  // and sign-up lands on /app; the catalog is then reviewed at /app/settings/systems.
  const offeredAtSignup = await p.eval(`[...document.querySelectorAll('form input[name=product]')].map((i) => i.value).sort().join()`);
  check('the sign-up form offers Booking and the ERP only', offeredAtSignup === 'booking,erp', offeredAtSignup);
  await p.eval(`(() => { document.querySelectorAll('form input[name=product]').forEach((i) => { if (!i.checked) i.click(); }); })()`);
  await sleep(300);
  await p.eval(`(() => { const f = document.querySelector('form'); window.__set(f.elements.name, 'صاحبة صالون'); window.__set(f.elements.email, ${JSON.stringify(owner.email)}); window.__set(f.elements.password, ${JSON.stringify(owner.password)}); window.__set(f.elements.orgName, 'صالون النظامين (شركة تجريبية)'); f.requestSubmit(); })()`);
  await p.waitFor(`location.pathname === '/app'`, 25000); await sleep(1200);
  await go(p, '/app/settings/systems'); await sleep(800); await p.eval(HELP);
  const cat = await p.eval(`({ boxes: [...document.querySelectorAll('input[name=product]')].map((i) => i.value).sort(), states: [...document.querySelectorAll('.catalog-item')].map((c) => c.innerText.replace(/\\s+/g, ' ')) })`);
  check('the catalog offers Booking and the ERP only', cat.boxes.join() === 'booking,erp', cat.boxes.join());
  // Since phase 1 (dabc77a) the page lists only what can be chosen: a deferred system is neither shown nor selectable there.
  const DEFERRED = ['العملاء (CRM)', 'التشغيل', 'المتجر الإلكتروني', 'الموقع وبوابة العميل', 'دليل لفتة', 'التحليلات'];
  check('CRM, operations, store, website, directory and analytics are not offered in the catalog', cat.states.length === 2 && !cat.states.some((s) => DEFERRED.some((n) => s.includes(n))), `${cat.states.length} items`);
  await shot(p, '01-catalog-two-systems');
  check('both systems chosen at sign-up are on in the catalog', await p.eval(`[...document.querySelectorAll('input[name=product]')].every((i) => i.checked)`));
  await go(p, '/app'); await sleep(1200); await p.eval(HELP);

  // ---- the daily menu: the two systems and the shared customers page
  const nav = await p.eval(`[...document.querySelectorAll('.rail a, nav a')].map((a) => a.innerText.replace(/\\s+/g, ' ').trim()).filter(Boolean)`);
  check('the menu shows Booking, the ERP and the shared customers page', nav.includes('الحجوزات') && nav.some((x) => x.includes('ERP')) && nav.includes('العملاء'), nav.join(' | '));
  check('the menu shows no deferred system', !nav.some((x) => /CRM|التشغيل|المتجر|الموقع وبوابة|دليل لفتة|التحليلات/.test(x)), nav.join(' | '));
  const home = await text(p);
  check('the dashboard does not break and names no deferred system as working', !BROKEN.some((x) => home.includes(x)) && !/المتجر الإلكتروني|دليل لفتة/.test(home), status(p));
  await shot(p, '02-dashboard-two-systems');

  // ---- deferred addresses: an explanation, not a working screen
  for (const [path, name] of [['/app/crm', 'crm'], ['/app/ops', 'ops'], ['/app/store', 'store'], ['/app/website', 'website'], ['/app/marketplace', 'marketplace'], ['/app/analytics', 'analytics']]) {
    await go(p, path);
    const t = await text(p);
    check(`${path} says the system is deferred and offers the way back`, t.includes('مؤجّل على منصة لفتة') && !BROKEN.some((x) => t.includes(x)), `${status(p)} ${t.split('\n').find((l) => l.includes('مؤجّل')) || t.slice(0, 80)}`);
    if (name === 'crm') await shot(p, '03-deferred-crm');
  }
  await go(p, '/app/analytics');
  check('the deferred analytics page points at expenses inside the ERP', await p.eval(`!![...document.querySelectorAll('main a')].find((a) => a.getAttribute('href') === '/app/erp/expenses')`));
  for (const path of ['/app/crm/customers', '/app/ops/incidents', '/app/store/products']) {
    await go(p, path);
    const t = await text(p);
    check(`${path} does not open (no data, no error screen)`, !BROKEN.some((x) => t.includes(x)) && /مؤجّل|صلاحية|مالكش|غير مفعّل/.test(t), `${status(p)} ${t.slice(0, 90).replace(/\n/g, ' / ')}`);
  }

  // ---- the API refuses the deferred parts on the server
  const me = JSON.parse((await fetchJson(p, '/api/me')).body);
  const orgId = (me.organizations ?? me.orgs ?? [])[0]?.id ?? (me.organizations ?? [])[0]?.orgId;
  check('the company id is known to the page (for the API checks)', !!orgId, Object.keys(me).join(','));
  for (const [path, want] of [[`/api/orgs/${orgId}/crm/leads`, 403], [`/api/orgs/${orgId}/ops/tasks`, 403], [`/api/orgs/${orgId}/store`, 403], [`/api/orgs/${orgId}/analytics`, 404]]) {
    const r = await fetchJson(p, path);
    check(`GET ${path.replace(orgId, ':org')} is refused (${want})`, r.status === want, `${r.status} ${r.body.slice(0, 60)}`);
  }
  const lead = await fetchJson(p, `/api/orgs/${orgId}/crm/leads`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'من الـAPI', phone: '01001234567' }) });
  check('POST a CRM lead through the API is refused', lead.status === 403, `${lead.status} ${lead.body.slice(0, 60)}`);
  const ok = await fetchJson(p, `/api/orgs/${orgId}/bookings?from=${new Date().toISOString()}&to=${new Date(Date.now() + 864e5).toISOString()}`);
  check('the Booking API still answers', ok.status === 200, ok.status);

  // ---- the shared customers page: add, find, search
  await go(p, '/app/customers');
  check('the customers page opens for the owner', (await text(p)).includes('العملاء') && status(p) === 200, status(p));
  await p.eval(`(() => { const f = [...document.querySelectorAll('form')].find((f) => f.querySelector('input[name=back][value=customers]')); window.__set(f.elements.name, ${JSON.stringify(customer)}); window.__set(f.elements.phone, '01011112222'); f.requestSubmit(); })()`);
  await p.waitFor(`location.search.includes('ok=')`, 25000); await sleep(900); await p.eval(HELP);
  check('a customer is added from the customers page and listed', (await text(p)).includes(customer), await p.eval('location.pathname + location.search'));
  await shot(p, '04-customers');
  await go(p, `/app/search?q=${encodeURIComponent(customer)}`);
  const hit = await p.eval(`[...document.querySelectorAll('main a')].map((a) => a.getAttribute('href')).find((h) => h && h.startsWith('/app/customers?q=')) || ''`);
  check('the top search finds the customer and points at the customers page', !!hit, hit);

  // ---- expenses and invoice reading live in the ERP
  await go(p, '/app/erp/expenses');
  const ex = await text(p);
  check('/app/erp/expenses opens inside the ERP', status(p) === 200 && !BROKEN.some((x) => ex.includes(x)) && !ex.includes('مؤجّل على منصة'), ex.slice(0, 80).replace(/\n/g, ' / '));
  await go(p, '/app/analytics/documents');
  check('the old address /app/analytics/documents leads to the ERP expenses', (await p.eval('location.pathname')) === '/app/erp/expenses', await p.eval('location.pathname'));
  const side = await p.eval(`[...document.querySelectorAll('a')].some((a) => a.getAttribute('href') === '/app/erp/expenses')`);
  check('the ERP lists «المصروفات وقراءة الفواتير»', side);
  await shot(p, '05-erp-expenses');
  for (const path of ['/app/bookings', '/app/erp', '/app/erp/pos', '/app/erp/items', '/app/erp/sales', '/app/erp/reports', '/app/settings/team']) {
    await go(p, path);
    const t = await text(p);
    check(`${path} works`, status(p) === 200 && !BROKEN.some((x) => t.includes(x)) && !t.includes('مؤجّل على منصة'), status(p));
  }

  // ---- the owner can still build a team (roles include CRM and operations permissions)
  await go(p, '/app/settings/team');
  const invite = await p.eval(`(() => { const f = [...document.querySelectorAll('form')].find((f) => f.elements.roleKey && f.elements.email); if (!f) return 'no form'; window.__set(f.elements.email, 'desk-${randomBytes(3).toString('hex')}@example.com'); if (f.elements.name) window.__set(f.elements.name, 'موظفة استقبال'); window.__set(f.elements.roleKey, 'receptionist'); f.requestSubmit(); return 'sent'; })()`);
  if (invite === 'sent') { await p.waitFor(`location.search.includes('ok=') || location.search.includes('error=')`, 25000); await sleep(800); }
  const after = decodeURIComponent(await p.eval('location.search'));
  check('the owner adds a receptionist (the role carries CRM permissions that stay closed)', invite === 'sent' && after.includes('ok='), after.slice(0, 120));

  // ---- public pages of deferred products
  await go(p, '/market');
  check('the public directory page does not exist while it is deferred (404)', status(p) === 404 && !(await p.eval(`document.querySelectorAll('a[href^="/market/"]').length`)), status(p));
  const api = await fetchJson(p, '/api/market?q=a');
  check('the directory API returns no company', api.status === 200 && !/"slug"/.test(api.body), `${api.status} ${api.body.slice(0, 60)}`);

  // ---- phone width
  view = { w: 390, h: 844, mobile: true, scale: 2 };
  await p.size(390, 844, { mobile: true, scale: 2 });
  for (const path of ['/app', '/app/customers', '/app/crm']) {
    await go(p, path);
    check(`${path} fits a phone (no sideways scroll)`, (await overflow(p)) <= 1, await overflow(p));
  }
  await shot(p, '06-phone-deferred');
  await p.close();
});

await b.close();
const failed = results.filter((r) => !r.pass);
writeFileSync(`${OUT}/results.json`, JSON.stringify({ ranAt: new Date().toISOString(), platform: P, passed: results.length - failed.length, failed: failed.length, results }, null, 2));
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
