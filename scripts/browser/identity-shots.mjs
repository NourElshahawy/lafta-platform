// Screenshots of the company app for the visual identity work (D-REORG-003): the same pages, the
// same accounts and the same sizes before and after, so the two sets compare one to one. Read-only:
// it signs in and looks, and changes nothing. LOCAL acceptance database only.
//   PLATFORM_URL=http://localhost:3150 SHOTS_OUT=./identity-out node scripts/browser/identity-shots.mjs
// Accounts come from the git-ignored .lafta-demo file (scripts/browser/demo.mjs); nothing secret is printed.
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch } from './cdp.mjs';
import { accounts } from './demo.mjs';

const P = process.env.PLATFORM_URL || 'http://localhost:3150';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
const OUT = process.env.SHOTS_OUT || './identity-out';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MASK = `(() => { const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/g; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (re.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(re, 'name@example.com'); document.querySelectorAll('input').forEach((i) => { if (re.test(i.value)) i.value = 'name@example.com'; }); return true; })()`;
const SIZES = { desktop: { w: 1440, h: 900 }, laptop: { w: 1280, h: 800 }, tablet: { w: 1024, h: 768 }, tabletp: { w: 768, h: 1024, mobile: true, scale: 2 }, phone: { w: 390, h: 844, mobile: true, scale: 2 } };
const results = [];

async function shot(p, name, size) {
  const s = SIZES[size];
  await p.size(s.w, s.h, { mobile: !!s.mobile, scale: s.scale ?? 1 }); await sleep(500);
  await p.eval(MASK);
  const over = await p.eval('document.documentElement.scrollWidth - document.documentElement.clientWidth');
  const h = Math.min(await p.eval('document.documentElement.scrollHeight'), 5200);
  await p.size(s.w, Math.max(h, s.h), { mobile: !!s.mobile, scale: s.scale ?? 1 }); await sleep(400);
  await p.shot(`${OUT}/${name}-${size}.png`);
  await p.size(s.w, s.h, { mobile: !!s.mobile, scale: s.scale ?? 1 });
  results.push({ name, size, overflowPx: over, path: await p.eval('location.pathname') });
  console.log(`${over > 1 ? 'OVERFLOW' : 'ok'}  ${name}-${size}${over > 1 ? ` (${over}px)` : ''}`);
}
async function signIn(p, acc, company) {
  await p.goto(P + '/login', { settle: 600 });
  await p.type('input[name=email]', acc.email); await p.type('input[name=password]', acc.password);
  await p.eval(`document.querySelector('form button[type=submit]').click()`);
  await p.waitFor(`!location.pathname.endsWith('/login')`, 20000); await sleep(1000);
  await p.eval(`(() => { const s = document.querySelector('#org-switch'); if (!s) return; const o = [...s.options].find((o) => o.text.includes(${JSON.stringify(company)})); if (o && s.value !== o.value) { s.value = o.value; s.form.requestSubmit(); } })()`); await sleep(1800);
}
async function signOut(p) {
  await p.goto(P + '/app', { settle: 600 });
  await p.eval(`(() => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('خروج')); if (b) { b.closest('details')?.setAttribute('open', ''); b.click(); } })()`);
  await p.waitFor(`location.pathname === '/login' || location.pathname === '/'`, 20000).catch(() => {}); await sleep(500);
}
const go = async (p, path) => { await p.goto(P + path, { settle: 900 }); };

const acc = accounts();
const find = (company, role, branch) => acc.find((a) => a.company.includes(company) && a.role === role && (!branch || a.branches.includes(branch)));
const b = await launch({ port: 9371 });
const p = await b.newPage({ width: 1440, height: 900 });
try {
  // Signed out
  await go(p, '/login'); await shot(p, 'login', 'desktop'); await shot(p, 'login', 'phone');
  await go(p, '/signup?activity=retail'); await shot(p, 'signup', 'desktop');

  // The shop's owner: the dashboard, the ERP and the shared pages
  await signIn(p, find('كهربائية', 'المالك'), 'كهربائية');
  for (const [path, name, sizes] of [
    ['/app', 'dashboard', ['desktop', 'laptop', 'tablet', 'tabletp', 'phone']],
    ['/app/erp', 'erp-overview', ['desktop', 'phone']],
    ['/app/erp/pos', 'erp-pos', ['desktop', 'tablet', 'phone']],
    ['/app/erp/items', 'erp-items', ['desktop', 'phone']],
    ['/app/erp/stock', 'erp-stock', ['desktop']],
    ['/app/erp/purchases', 'erp-purchases', ['desktop']],
    ['/app/erp/treasury', 'erp-treasury', ['desktop']],
    ['/app/erp/reports', 'erp-reports', ['desktop', 'phone']],
    ['/app/customers', 'customers', ['desktop', 'phone']],
    ['/app/settings/systems', 'systems', ['desktop']],
    ['/app/settings/team', 'team', ['desktop']],
    ['/app/crm', 'deferred-crm', ['desktop', 'phone']],
    ['/app/notifications', 'notifications', ['desktop']],
  ]) {
    await go(p, path);
    for (const s of sizes) await shot(p, name, s);
  }
  await signOut(p);

  // The salon's owner: bookings
  await signIn(p, find('ليالي', 'المالك'), 'ليالي');
  for (const [path, name, sizes] of [['/app', 'salon-dashboard', ['desktop', 'phone']], ['/app/bookings', 'bookings', ['desktop', 'tablet', 'phone']], ['/app/setup', 'booking-setup', ['desktop']]]) {
    await go(p, path);
    for (const s of sizes) await shot(p, name, s);
  }
  await signOut(p);

  // A cashier in one branch: what a member with few permissions sees
  await signIn(p, find('كهربائية', 'استقبال / كاشير', 'مدينة نصر'), 'كهربائية');
  await go(p, '/app'); await shot(p, 'cashier-dashboard', 'desktop'); await shot(p, 'cashier-dashboard', 'phone');
  await go(p, '/app/erp/reports'); await shot(p, 'cashier-denied', 'desktop');
  await signOut(p);
} finally {
  await b.close();
  writeFileSync(`${OUT}/results.json`, JSON.stringify({ ranAt: new Date().toISOString(), platform: P, shots: results }, null, 2));
}
const over = results.filter((r) => r.overflowPx > 1);
console.log(`\n${results.length} screenshots, ${over.length} with sideways scroll`);
