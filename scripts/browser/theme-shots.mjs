// Screenshots for the appearance work (light and dark, the side menu open, collapsed and long, the
// phone menu, empty and error states), the same pages and sizes before and after. Read-only: it
// signs in and looks. LOCAL acceptance database only; accounts from the git-ignored .lafta-demo file.
//   PLATFORM_URL=http://localhost:3150 SHOTS_OUT=./theme-out THEMES=light,dark node scripts/browser/theme-shots.mjs
// It also reports any page wider than the window (sideways scroll) at 1440, 768, 390 and 320 px.
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch } from './cdp.mjs';
import { accounts } from './demo.mjs';

const P = process.env.PLATFORM_URL || 'http://localhost:3150';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
const OUT = process.env.SHOTS_OUT || './theme-out';
const THEMES = (process.env.THEMES || 'light,dark').split(',');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MASK = `(() => { const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/g; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (re.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(re, 'name@example.com'); return true; })()`;
const SIZES = { desktop: { w: 1440, h: 900 }, phone: { w: 390, h: 844, mobile: true, scale: 2 }, short: { w: 1280, h: 560 }, tablet: { w: 768, h: 1024, mobile: true, scale: 2 }, tiny: { w: 320, h: 640, mobile: true, scale: 2 } };
const rows = [];
const over = [];

const b = await launch({ port: 9374 });
const p = await b.newPage({ width: 1440, height: 900 });
const setSize = (s) => p.size(s.w, s.h, { mobile: !!s.mobile, scale: s.scale ?? 1 });
async function prefs(theme, rail) {
  await p.eval(`(() => { try { localStorage.setItem('lafta-theme', ${JSON.stringify(theme)}); localStorage.setItem('lafta-rail', ${JSON.stringify(rail)}); } catch (e) {} return true; })()`);
}
async function go(path) { await p.goto(P + path, { settle: 1000 }); }
async function shot(name, size, { full = true, before } = {}) {
  const s = SIZES[size];
  await setSize(s); await sleep(450);
  if (before) { await p.eval(before); await sleep(450); }
  await p.eval(MASK);
  const o = await p.eval('document.documentElement.scrollWidth - document.documentElement.clientWidth');
  if (o > 1) over.push(`${name}-${size} +${o}px`);
  if (full) {
    const h = Math.min(await p.eval('document.documentElement.scrollHeight'), 5200);
    await setSize({ ...s, h: Math.max(h, s.h) }); await sleep(400);
  }
  await p.shot(`${OUT}/${name}-${size}.jpg`, { format: 'jpeg', quality: 74 });
  await setSize(s);
  rows.push({ name, size, overflowPx: o, path: await p.eval('location.pathname'), theme: await p.eval(`document.documentElement.getAttribute('data-theme')`) });
  console.log(`${o > 1 ? 'OVERFLOW' : 'ok'}  ${name}-${size}`);
}
async function signIn(acc, company) {
  await go('/login');
  await p.type('input[name=email]', acc.email); await p.type('input[name=password]', acc.password);
  await p.eval(`document.querySelector('form button[type=submit]').click()`);
  await p.waitFor(`!location.pathname.endsWith('/login')`, 20000); await sleep(900);
  await p.eval(`(() => { const s = document.querySelector('#org-switch'); if (!s) return; const o = [...s.options].find((o) => o.text.includes(${JSON.stringify(company)})); if (o && s.value !== o.value) { s.value = o.value; s.form.requestSubmit(); } })()`); await sleep(1600);
}
async function signOut() {
  await go('/app');
  await p.eval(`(() => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('خروج')); if (b) b.click(); })()`);
  await p.waitFor(`location.pathname === '/login'`, 20000).catch(() => {}); await sleep(500);
}
const acc = accounts();
const find = (company, role, branch) => acc.find((a) => a.company.includes(company) && a.role === role && (!branch || a.branches.includes(branch)));

try {
  for (const theme of THEMES) {
    const t = (n) => `${theme}-${n}`;
    await go('/login'); await prefs(theme, 'expanded'); await go('/login');
    await shot(t('login'), 'desktop'); await shot(t('login'), 'phone');

    // The shop's owner: dashboard, ERP, cashier, the side menu in its states, empty and error states
    await signIn(find('كهربائية', 'المالك'), 'كهربائية');
    await prefs(theme, 'expanded');
    await go('/app'); await shot(t('dashboard'), 'desktop'); await shot(t('dashboard'), 'phone');
    await shot(t('dashboard-menu-open'), 'phone', { full: false, before: `document.querySelector('#nav-toggle').checked = true` });
    await p.eval(`document.querySelector('#nav-toggle').checked = false`);
    await shot(t('sidebar-long'), 'short', { full: false, before: `(() => { const n = document.querySelector('.rail-nav'); n.scrollTop = n.scrollHeight; return n.scrollHeight > n.clientHeight; })()` });
    await go('/app/erp'); await shot(t('erp-overview'), 'desktop');
    await go('/app/erp/pos'); await shot(t('erp-pos'), 'desktop'); await shot(t('erp-pos'), 'phone');
    await go('/app/erp/reports'); await shot(t('erp-reports'), 'desktop');
    await go('/app/customers?q=zzzzzz'); await shot(t('empty-customers'), 'desktop');
    await go('/app/crm'); await shot(t('deferred-crm'), 'desktop');
    // Collapsed menu (wide screens)
    await prefs(theme, 'collapsed');
    await go('/app'); await shot(t('dashboard-collapsed'), 'desktop', { full: false });
    await go('/app/erp/pos'); await shot(t('erp-pos-collapsed'), 'desktop', { full: false });
    await prefs(theme, 'expanded');
    // Sideways scroll at more sizes (no pictures kept): the main pages at 768 and 320
    for (const path of ['/app', '/app/erp', '/app/erp/pos', '/app/erp/items', '/app/erp/stock', '/app/erp/purchases', '/app/erp/treasury', '/app/erp/reports', '/app/erp/expenses', '/app/customers', '/app/settings', '/app/settings/team', '/app/settings/systems', '/app/notifications']) {
      for (const size of ['tablet', 'tiny']) {
        await go(path); await setSize(SIZES[size]); await sleep(350);
        const o = await p.eval('document.documentElement.scrollWidth - document.documentElement.clientWidth');
        if (o > 1) { over.push(`${theme} ${path} ${size} +${o}px`); console.log(`OVERFLOW ${path} ${size} +${o}`); }
      }
    }
    await setSize(SIZES.desktop);
    await signOut();

    // The salon's owner: bookings
    await signIn(find('ليالي', 'المالك'), 'ليالي');
    await prefs(theme, 'expanded');
    await go('/app/bookings'); await shot(t('bookings'), 'desktop'); await shot(t('bookings'), 'phone');
    for (const path of ['/app/bookings', '/app/setup']) {
      for (const size of ['tablet', 'tiny']) {
        await go(path); await setSize(SIZES[size]); await sleep(350);
        const o = await p.eval('document.documentElement.scrollWidth - document.documentElement.clientWidth');
        if (o > 1) { over.push(`${theme} ${path} ${size} +${o}px`); console.log(`OVERFLOW ${path} ${size} +${o}`); }
      }
    }
    await setSize(SIZES.desktop);
    await signOut();

    // A cashier: a page they may not open (the explanation state)
    await signIn(find('كهربائية', 'استقبال / كاشير', 'مدينة نصر'), 'كهربائية');
    await prefs(theme, 'expanded');
    await go('/app/erp/treasury'); await shot(t('denied-treasury'), 'desktop'); await shot(t('denied-treasury'), 'phone');
    await signOut();
  }
} finally {
  await b.close();
  writeFileSync(`${OUT}/results.json`, JSON.stringify({ ranAt: new Date().toISOString(), platform: P, shots: rows, sideways: over }, null, 2));
}
console.log(`\n${rows.length} screenshots; sideways scroll: ${over.length ? over.join(' | ') : 'none'}`);
