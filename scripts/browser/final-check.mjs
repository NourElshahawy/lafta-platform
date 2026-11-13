// Browser check before the first real end-to-end test (2026-11-13, night): the screens a new owner
// meets every day, in the platform's DEFAULT mode (Booking and ERP; LAFTA_ACTIVE_PRODUCTS unset), on
// a LOCAL acceptance database only:
//   PLATFORM_URL=http://localhost:<port> node scripts/browser/final-check.mjs     (FINAL_OUT for pictures)
// It signs in with the demo accounts from the git-ignored .lafta-demo file and never prints them.
// It adds one customer and two bookings to the demo salon (one cancelled, one invoiced) and deletes
// nothing. No pictures are taken unless a check fails (then one picture of that moment, for diagnosis).
// The cashier, the basket and stock are walked by solo-owner.mjs; roles, branches, invoices and the API
// by npm run acceptance:check; deferred systems by two-systems.mjs.
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';
import { accounts } from './demo.mjs';

const P = process.env.PLATFORM_URL || 'http://localhost:3000';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
const OUT = process.env.FINAL_OUT || './final-check-out';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
let current = null; // the page in use, for a picture when something fails
const check = async (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail: String(detail) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!pass && current) {
    mkdirSync(OUT, { recursive: true });
    await current.eval(HELP).catch(() => {}); await current.eval('window.__mask && window.__mask()').catch(() => {});
    await current.shot(`${OUT}/fail-${results.length}.png`).catch(() => {});
  }
};
async function attempt(name, fn) { try { await fn(); } catch (e) { await check(name, false, 'threw: ' + e.message.split('\n')[0]); } }
const HELP = `window.__t = (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text)) || null;
window.__set = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
window.__mask = () => { const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/g; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (re.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(re, '•••@•••'); };`;
const BROKEN = ['Application error', 'حصلت مشكلة', 'Internal Server Error', 'This page could not be found'];
const status = (p) => p.responses.filter((r) => r.type === 'Document').at(-1)?.status;
const go = async (p, path) => { await p.goto(P + path, { settle: 700 }); await p.eval(HELP); };
const overflow = (p) => p.eval(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
const broken = (p) => p.eval(`(() => { const t = document.body.innerText; return ${JSON.stringify(BROKEN)}.filter((b) => t.includes(b)); })()`);
const flash = (p) => p.eval(`(() => { const u = new URL(location.href); return { ok: u.searchParams.get('ok'), error: u.searchParams.get('error') }; })()`);

const all = accounts();
const acc = (company, role, emailStart) => all.find((a) => a.company.startsWith(company) && a.role === role && (!emailStart || a.email.startsWith(emailStart)));
const owner = acc('محل لفتة', 'المالك');
const cashier = acc('محل لفتة', 'استقبال / كاشير', 'cashiera');
const receptionist = acc('ليالي', 'استقبال / كاشير', 'nourhan');
const operator = all.find((a) => a.role === 'operator');
if (!owner || !cashier || !receptionist || !operator) throw new Error('the demo accounts file is missing an account this check needs (npm run acceptance:setup)');

async function signIn(p, a, path = '/login') {
  await go(p, path);
  await p.type('input[name=email]', a.email); await p.type('input[name=password]', a.password);
  await p.eval(`document.querySelector('form button[type=submit]').click()`);
  await p.waitFor(`!location.pathname.endsWith('/login')`, 25000); await sleep(900); await p.eval(HELP);
}
async function signOut(p) {
  await p.eval(HELP);
  await p.eval(`(() => { const d = document.querySelector('.bar details.pop:last-of-type'); if (d) d.open = true; window.__t('button', 'خروج').click(); })()`);
  await p.waitFor(`location.pathname === '/login'`, 20000); await sleep(400);
}

const b = await launch({ port: 9377 });
const tag = randomBytes(3).toString('hex');

// ============================================================ 1. Sign in and out
await attempt('1. sign in and out', async () => {
  const p = current = await b.newPage({ width: 1280, height: 860 });
  await go(p, '/login');
  await p.type('input[name=email]', owner.email); await p.type('input[name=password]', 'not-the-password-' + tag);
  await p.eval(`document.querySelector('form button[type=submit]').click()`);
  await p.waitFor(`!!document.querySelector('[role=alert]')`, 15000);
  await check('1. a wrong password is refused with a message, and the page stays on sign-in', await p.eval(`location.pathname === '/login' && document.querySelector('[role=alert]').innerText.length > 3`));
  await signIn(p, owner);
  await check('1. the company owner signs in and lands in the company app', await p.eval(`location.pathname.startsWith('/app')`), await p.eval('location.pathname'));
  await signOut(p);
  await go(p, '/app');
  await check('1. after signing out, the app sends you back to sign-in', await p.eval(`location.pathname === '/login'`), await p.eval('location.pathname'));
  await p.close();
});

// ============================================================ 2. The platform operator's console
await attempt('2. platform console', async () => {
  const p = current = await b.newPage({ width: 1280, height: 860 });
  await go(p, '/platform');
  await check('2. the console without signing in sends you to its own sign-in', await p.eval(`location.pathname === '/platform/login'`), await p.eval('location.pathname'));
  await check('2. the console sign-in carries the LAFTA logo and the light/dark switch', await p.eval(`!!document.querySelector('main.auth .brand-logo') && !!document.querySelector('.auth-tools .theme-toggle')`));
  await signIn(p, operator, '/platform/login');
  await p.waitFor(`location.pathname === '/platform'`, 15000); await sleep(600);
  const c = await p.eval(`({
    console: !!document.querySelector('[data-platform-console]'),
    parts: [...document.querySelectorAll('.rail-nav a')].map((a) => a.getAttribute('href')),
    figures: document.querySelectorAll('.figure').length,
    companies: document.querySelectorAll('.companies-table tbody tr').length,
    forms: document.querySelectorAll('main form').length,
    logo: !!document.querySelector('.rail .brand-logo img'),
  })`);
  await check('2. the operator opens the console: the LAFTA menu with its six parts, six count cards and the companies', c.console && c.logo && c.parts.length === 6 && c.figures === 6 && c.companies >= 3, JSON.stringify(c));
  await check('2. the console stays read-only: no form on the page', c.forms === 0);
  await check('2. no sideways scroll on a desktop (the companies table scrolls inside its frame)', (await overflow(p)) <= 1, await overflow(p));
  const t0 = await p.eval(`document.documentElement.getAttribute('data-theme')`);
  await p.eval(`document.querySelector('.bar .theme-toggle').click()`); await sleep(250);
  const t1 = await p.eval(`document.documentElement.getAttribute('data-theme')`);
  await check('2. light/dark works on the console', t0 !== t1, `${t0} → ${t1}`);
  await p.eval(`document.querySelector('.bar .theme-toggle').click()`); await sleep(150);
  await p.size(390, 844, { mobile: true, scale: 2 }); await go(p, '/platform');
  await check('2. the console fits a phone (no sideways scroll)', (await overflow(p)) <= 1, await overflow(p));
  await p.eval(`document.querySelector('.menu-btn').click()`); await sleep(400);
  const drawer = await p.eval(`(() => { const r = document.querySelector('.rail').getBoundingClientRect(); return r.right > 0 && r.left < innerWidth; })()`);
  await p.eval(`document.querySelector('.rail-nav a[href="#companies"]').click()`); await sleep(600);
  const closed = await p.eval(`!document.getElementById('nav-toggle').checked`);
  await check('2. on a phone the menu opens as a drawer, and choosing a part closes it', drawer && closed, JSON.stringify({ drawer, closed }));
  await p.size(1280, 860, { mobile: false, scale: 1 });
  await signOut(p).catch(() => {});
  await signIn(p, owner);
  await go(p, '/platform');
  await check('2. a company owner gets "not found" on the console, and sees none of it', status(p) === 404 && !(await p.eval(`!!document.querySelector('[data-platform-console]')`)), status(p));
  await p.close();
});

// ============================================================ 3. Settings: the tabs, desktop and phone
await attempt('3. settings tabs', async () => {
  const p = current = await b.newPage({ width: 1280, height: 860 });
  await signIn(p, owner);
  await go(p, '/app/settings');
  const tabs = await p.eval(`[...document.querySelectorAll('.settings-tabs a.tab')].map((a) => a.getAttribute('href'))`);
  await check('3. the settings pages show their nine sections as tabs', tabs.length === 9, tabs.join(' '));
  const bad = [];
  for (const href of tabs) {
    await p.eval(`document.querySelector('.settings-tabs a.tab[href="${href}"]').click()`);
    await p.waitFor(`location.pathname === '${href}'`, 20000); await sleep(700);
    const s = await p.eval(`({ here: [...document.querySelectorAll('.settings-tabs a[aria-current=page]')].map((a) => a.getAttribute('href')), h1: document.querySelector('main .page-head h1')?.innerText || '', over: document.documentElement.scrollWidth - document.documentElement.clientWidth, under: getComputedStyle(document.querySelector('.settings-tabs a.tab')).textDecorationLine })`);
    const errs = await broken(p);
    if (s.here.join() !== href || !s.h1 || s.over > 1 || errs.length || s.under !== 'none') bad.push(`${href}: ${JSON.stringify({ ...s, errs })}`);
  }
  await check('3. every tab opens its page, marks itself as the current one, has a title, no underline, no error and no sideways scroll', bad.length === 0, bad.join(' | '));
  const lime = await p.eval(`getComputedStyle(document.querySelector('.settings-tabs a[aria-current=page]')).backgroundColor`);
  await check('3. the current tab has the light lime background', lime === 'rgb(241, 248, 211)', lime);

  await p.size(390, 844, { mobile: true, scale: 2 });
  for (const href of ['/app/settings/account', '/app/settings', '/app/notifications']) {
    await go(p, href); await sleep(400);
    const m = await p.eval(`(() => { const row = document.querySelector('.settings-tabs'); const here = row.querySelector('[aria-current=page]'); const r = row.getBoundingClientRect(), h = here.getBoundingClientRect();
      return { scrolls: row.scrollWidth > row.clientWidth + 1, wraps: getComputedStyle(row).flexWrap, visible: h.left >= r.left - 1 && h.right <= r.right + 1, over: document.documentElement.scrollWidth - document.documentElement.clientWidth, cut: [...row.querySelectorAll('a.tab')].some((a) => a.scrollWidth > a.clientWidth + 1) }; })()`);
    await check(`3. phone ${href}: the tabs stay on one line and scroll inside their row, the current one in view, no tab cut, no sideways page scroll`, m.scrolls && m.wraps === 'nowrap' && m.visible && m.over <= 1 && !m.cut, JSON.stringify(m));
  }
  await p.close();

  const q = current = await b.newPage({ width: 1280, height: 860 });
  await signIn(q, cashier);
  await go(q, '/app/settings/plan');
  const d = await q.eval(`({ denied: !!document.querySelector('[data-denied=plan]'), tabs: document.querySelectorAll('.settings-tabs a.tab').length })`);
  await check('3. a cashier opening the plan page is told in place, under the same tabs (no error page)', status(q) === 200 && d.denied && d.tabs === 9 && (await broken(q)).length === 0, JSON.stringify(d));
  await go(q, '/app/settings/team');
  await check('3. …and the team page says she may not manage the team', (await q.eval(`document.querySelector('main').innerText`)).includes('مالكش صلاحية تدير الفريق'));
  await q.close();
});

// ============================================================ 4. Light/dark and the side menu
await attempt('4. appearance and menu', async () => {
  const p = current = await b.newPage({ width: 1280, height: 860 });
  await signIn(p, owner);
  await go(p, '/app');
  const before = await p.eval(`({ t: document.documentElement.getAttribute('data-theme'), bg: getComputedStyle(document.body).backgroundColor })`);
  await p.eval(`document.querySelector('.bar .theme-toggle').click()`); await sleep(300);
  await go(p, '/app/erp');
  const after = await p.eval(`({ t: document.documentElement.getAttribute('data-theme'), bg: getComputedStyle(document.body).backgroundColor, saved: localStorage.getItem('lafta-theme') })`);
  await check('4. light/dark switches the whole page and stays chosen on the next page', before.t !== after.t && before.bg !== after.bg && after.saved === after.t, JSON.stringify({ before, after }));
  await p.eval(`document.querySelector('.bar .theme-toggle').click()`); await sleep(200);

  const w0 = await p.eval(`document.querySelector('.rail').getBoundingClientRect().width`);
  await p.eval(`document.querySelector('.rail-toggle').click()`); await sleep(400);
  await go(p, '/app/bookings');
  const w1 = await p.eval(`({ w: document.querySelector('.rail').getBoundingClientRect().width, rail: document.documentElement.getAttribute('data-rail'), mark: [...document.querySelectorAll('.rail .brand-logo img')].some((i) => i.src.includes('mark') && i.offsetWidth > 0), over: document.documentElement.scrollWidth - document.documentElement.clientWidth })`);
  await check('4. the side menu collapses to icons with the logo mark, and stays collapsed on the next page', w0 > 200 && w1.w < 120 && w1.rail === 'collapsed' && w1.mark && w1.over <= 1, JSON.stringify({ w0, ...w1 }));
  await p.eval(`document.querySelector('.rail-toggle').click()`); await sleep(300);
  await check('4. …and opens again', (await p.eval(`document.querySelector('.rail').getBoundingClientRect().width`)) > 200);
  await p.close();
});

// ============================================================ 5. A booking: create, cancel; an invoiced one cannot be cancelled
await attempt('5. bookings', async () => {
  const p = current = await b.newPage({ width: 1280, height: 860 });
  await signIn(p, receptionist);
  // A company that already has customers adds a new one from «العملاء» (the bookings page offers it only before the first one).
  await go(p, '/app/customers');
  const name = `عميلة فحص ${tag}`;
  await p.andWait(`(() => { const f = [...document.querySelectorAll('form')].find((f) => f.elements.name && f.elements.back); window.__set(f.elements.name, ${JSON.stringify(name)}); f.requestSubmit(); })()`, { settle: 900 });
  await p.eval(HELP);
  await check('5. the receptionist adds a new customer', (await flash(p)).ok === 'اتضاف العميل.', JSON.stringify(await flash(p)));
  await go(p, '/app/bookings');

  // Book her: the first free slot today with a provider of this branch (a provider of another branch is refused).
  const book = async () => {
    const opts = await p.eval(`(() => { const f = [...document.querySelectorAll('form')].find((f) => f.elements.providerId); return { services: [...f.elements.serviceId.options].map((o) => o.value), providers: [...f.elements.providerId.options].map((o) => o.value) }; })()`);
    const refusals = [];
    for (let i = 0; i < 12; i++) {
      const prov = opts.providers[i % opts.providers.length];
      const hh = String(9 + Math.floor(Math.random() * 13)).padStart(2, '0'), mm = String(Math.floor(Math.random() * 12) * 5).padStart(2, '0');
      await p.andWait(`(() => { const f = [...document.querySelectorAll('form')].find((f) => f.elements.providerId); window.__opt = (el, t) => { const o = [...el.options].find((o) => o.text.includes(t)); window.__set(el, o.value); }; window.__opt(f.elements.customerId, ${JSON.stringify(name)}); window.__set(f.elements.serviceId, ${JSON.stringify(opts.services[0])}); window.__set(f.elements.providerId, ${JSON.stringify(prov)}); window.__set(f.elements.time, '${hh}:${mm}'); f.requestSubmit(); })()`, { settle: 900 });
      await p.eval(HELP);
      const fl = await flash(p);
      if (fl.ok === 'اتعمل الحجز.') return { refusals };
      refusals.push(fl.error);
    }
    return { refusals, failed: true };
  };
  const first = await book();
  await check('5. she books an appointment for the customer; a provider of another branch or a taken slot is refused with a message', !first.failed && first.refusals.every((e) => e && e.length > 3), JSON.stringify(first.refusals));
  // Her booking that is still confirmed (a cancelled one has no actions left).
  const row = `[...document.querySelectorAll('ul.bookings li.booking')].find((e) => e.textContent.includes(${JSON.stringify(name)}) && e.querySelector('.badge.confirmed'))`;
  await check('5. the new booking is listed today as confirmed', await p.eval(`(() => { const r = ${row}; return !!r && r.textContent.includes('مؤكد'); })()`));
  await p.andWait(`(() => { const r = ${row}; [...r.querySelectorAll('button')].find((x) => x.textContent.trim() === 'إلغاء').click(); })()`, { settle: 900 });
  await p.eval(HELP);
  await check('5. she cancels it, and it shows as cancelled', (await flash(p)).ok === 'الحجز اتلغى.' && await p.eval(`[...document.querySelectorAll('ul.bookings li.booking')].some((e) => e.textContent.includes(${JSON.stringify(name)}) && !!e.querySelector('.badge.cancelled'))`), JSON.stringify(await flash(p)));

  const second = await book();
  await p.andWait(`(() => { const r = ${row}; [...r.querySelectorAll('button')].find((x) => x.textContent.trim() === 'اعمل الفاتورة').click(); })()`, { settle: 900 });
  await p.eval(HELP);
  const inv = await p.eval(`(() => { const r = ${row}; return { invoiced: !!r && !!r.querySelector('.booking-actions bdi[dir=ltr]'), cancel: !!r && [...r.querySelectorAll('button')].some((x) => x.textContent.trim() === 'إلغاء') }; })()`);
  await check('5. after invoicing a booking it can no longer be cancelled from the page (how to settle that is open: Q-BOOK-01)', !second.failed && (await flash(p)).ok?.startsWith('اتعملت الفاتورة') && inv.invoiced && !inv.cancel, JSON.stringify({ ...inv, flash: await flash(p) }));
  await p.close();
});

// ============================================================ 6. Deferred systems stay closed
await attempt('6. deferred', async () => {
  const p = current = await b.newPage({ width: 1280, height: 860 });
  await signIn(p, owner);
  await go(p, '/app/crm');
  const t = await p.eval(`document.querySelector('main').innerText`);
  await check('6. a deferred system (CRM) opens to a clear «deferred» state, never as working', t.includes('مؤجّل') && !(await p.eval(`!!document.querySelector('main form')`)), t.slice(0, 80));
  const menu = await p.eval(`[...document.querySelectorAll('.rail-nav a')].map((a) => a.innerText.trim())`);
  await check('6. the side menu offers Booking and the ERP, and no deferred system', !menu.some((m) => /المتجر|الموقع|التشغيل|التحليلات|الدليل/.test(m)), menu.join(' | '));
  await p.close();
});

await b.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
