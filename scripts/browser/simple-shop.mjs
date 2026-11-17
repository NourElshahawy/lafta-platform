// Browser check of the simple shop's first day (founder direction of 2026-11-14), in the
// platform's DEFAULT mode, on a LOCAL test database only:
//   PLATFORM_URL=http://localhost:<port> node scripts/browser/simple-shop.mjs
// It signs up ONE new ERP-only company (sign-up is limited to 5 an hour per address; that limit is
// left alone). A second company is prepared in the checks' database when CHECKS_DATABASE_URL is
// given (the app role's URL of lafta_acceptance_checks), otherwise it is signed up too. It adds an
// item with the stock the shop already has, answers the VAT question and sells at the cashier.
// No pictures unless a check fails (SHOP_OUT, one picture of that moment). Deletes nothing.
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');

const P = process.env.PLATFORM_URL || 'http://localhost:3400';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
const OUT = process.env.SHOP_OUT || './simple-shop-out';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const notRun = [];
const T0 = Date.now();
let p = null;
const check = async (name, pass, detail = '') => {
  results.push(!!pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  [${Math.round((Date.now() - T0) / 1000)}s] ${name}${detail ? '  — ' + detail : ''}`);
  if (!pass && p) { mkdirSync(OUT, { recursive: true }); await p.shot(`${OUT}/fail-${results.length}.png`).catch(() => {}); }
};
const HELP = `window.__t = (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text)) || null;
window.__set = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };`;
const go = async (path) => { await p.goto(P + path, { settle: 900 }); await p.eval(HELP); };
const status = () => p.responses.filter((r) => r.type === 'Document').at(-1)?.status;
const flash = () => p.eval(`(() => { const u = new URL(location.href); return { ok: u.searchParams.get('ok'), error: u.searchParams.get('error') }; })()`);
const body = () => p.eval(`document.body.innerText`);
const n = (t) => String(t).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
// A form here answers by going to an address that carries ?ok= or ?error= (often without a full page load),
// so that is what is waited for: the old mark is removed first, then the new one is awaited.
const submit = async (expr) => {
  await p.eval(`(() => { const u = new URL(location.href); u.searchParams.delete('ok'); u.searchParams.delete('error'); history.replaceState(history.state, '', u); window.__before = location.pathname; })()`);
  await p.eval(expr);
  await p.waitFor(`/[?&](ok|error)=/.test(location.search) || location.pathname !== window.__before`, 40000).catch(() => null);
  await sleep(1100); await p.eval(HELP);
};

const b = await launch({ port: 9391 + Math.floor(Math.random() * 200) });
const tag = randomBytes(3).toString('hex');
const shop = `محل فحص ${tag}`;
try {
  p = await b.newPage({ width: 1280, height: 860 });
  // Behave as the focused window of a person at the keyboard (focus events fire as they do for them).
  await p.s('Emulation.setFocusEmulationEnabled', { enabled: true });

  // ---- sign in page: clear secondary actions
  await go('/login');
  const links = await p.eval(`[...document.querySelectorAll('.auth-links a.button')].map((a) => a.getAttribute('href'))`);
  await check('sign-in: «حساب جديد» and «نسيت كلمة السر» are buttons, not small links', links.includes('/signup') && links.includes('/forgot'), links.join(' '));

  // ---- sign up: the system is chosen on the form, once
  await go('/signup');
  const offered = await p.eval(`[...document.querySelectorAll('input[name=product]')].map((i) => i.value)`);
  await check('sign-up offers only what the platform offers now (ERP and Booking), nothing deferred', offered.sort().join() === 'booking,erp', offered.join());
  await p.eval(`(() => { const f = document.querySelector('form'); window.__set(f.elements.name, 'صاحب المحل'); window.__set(f.elements.email, 'shop-${tag}@example.com'); window.__set(f.elements.password, 'Shop-${tag}-pass-9'); window.__set(f.elements.orgName, ${JSON.stringify(shop)}); window.__set(f.elements.businessType, 'retail'); })()`);
  await sleep(300);
  const ticked = await p.eval(`[...document.querySelectorAll('input[name=product]:checked')].map((i) => i.value)`);
  await check('a shop gets the ERP ticked as a suggestion, and Booking left out', ticked.join() === 'erp', ticked.join());
  await p.eval(`document.querySelector('form button[type=submit]').click()`);
  const signedUp = await p.waitFor(`location.pathname === '/app'`, 20000).then(() => true, () => false);
  if (signedUp) {
    await sleep(1500); await p.eval(HELP);
    await check('after sign-up the owner lands on the company dashboard, with no second «choose your systems» screen', await p.eval(`location.pathname === '/app'`));
  } else {
    // The sign-up limit of this hour is used up (5 per address; it is left alone). The rest of the journey
    // does not depend on HOW the company was made, so it goes on with a company prepared in the checks'
    // own database, and says plainly that the sign-up step itself was not checked in this run.
    const said = await p.eval(`document.body.innerText`);
    if (!process.env.CHECKS_DATABASE_URL || !/كتير|حاول|بعد شوية|محاولات/.test(said)) throw new Error('sign-up did not finish, and it was not the hourly limit: ' + said.slice(0, 200).replace(/\s+/g, ' '));
    notRun.push('sign-up itself (creating the company from the form and landing on the dashboard): the hourly sign-up limit was reached; `tests/rate-limits.test.ts` and `tests/simple-shop.test.ts` cover the route');
    console.log('NOT RUN  sign-up from the form: the hourly limit answered. Going on with a prepared company.');
    const out = execFileSync(process.execPath, [tsxCli, 'scripts/browser/check-company.ts', shop], { env: { ...process.env, DATABASE_URL: process.env.CHECKS_DATABASE_URL }, encoding: 'utf8' });
    const acc = JSON.parse(out.trim().split('\n').at(-1));
    await go('/login');
    await p.eval(`(() => { const f = document.querySelector('form'); window.__set(f.elements.email, ${JSON.stringify(acc.email)}); window.__set(f.elements.password, ${JSON.stringify(acc.password)}); })()`);
    await sleep(300);
    await p.eval(`document.querySelector('form button[type=submit]').click()`);
    await p.waitFor(`location.pathname === '/app'`, 40000); await sleep(1500); await p.eval(HELP);
  }
  const menu = await p.eval(`[...document.querySelectorAll('.rail a')].map((a) => a.innerText.replace(/\\s+/g, ' ').trim())`);
  await check('the daily menu is the ERP only: no Booking, no systems catalog', menu.some((m) => m.includes('البيع والكاشير')) && !menu.some((m) => /الحجوزات|استكشف الأنظمة/.test(m)), menu.join(' | '));
  const dash = await body();
  await check('the dashboard names no switched-off or deferred system', !/غير مفعّل للشركة|مؤجّل/.test(dash));
  await go('/app/bookings');
  await check('Booking is closed for this company by direct address too', /مش مفعّل للشركة/.test(await body()) && !(await p.eval(`!!document.querySelector('main form')`)));
  const api = await p.eval(`fetch('/api/me').then((r) => r.json()).then((j) => fetch('/api/orgs/' + j.organizations[0].id + '/bookings?from=2026-01-01T00:00:00Z&to=2027-01-01T00:00:00Z').then((r) => r.status))`).catch((e) => 'err ' + e.message);
  await check('…and by the API (the server refuses, not only the menu)', api === 403 || api === 404, String(api));
  await go('/app/settings/systems');
  const cat = await p.eval(`({ boxes: [...document.querySelectorAll('input[name=product]')].map((i) => i.value + (i.checked ? '*' : '')), locked: document.querySelectorAll('.catalog-item.locked').length, text: document.querySelector('main').innerText })`);
  await check('the owner can still add a system later from the settings: only the offered ones, no deferred, paid or planned cards', cat.boxes.sort().join() === 'booking,erp*' && cat.locked === 0 && !/مؤجّل|مدفوعة|مش مبني/.test(cat.text), cat.boxes.join());

  // ---- the quick-action menu closes
  await go('/app');
  const pop = `document.querySelector('.bar .split details.pop')`;
  if (await p.eval(`!!${pop}`)) {
    await p.eval(`${pop}.querySelector('summary').click()`); await sleep(200);
    const opened = await p.eval(`${pop}.open`);
    await p.eval(`document.querySelector('main.page').click()`); await sleep(200);
    const afterOutside = await p.eval(`${pop}.open`);
    await p.eval(`${pop}.querySelector('summary').click()`); await sleep(200);
    await p.key('Escape'); await sleep(200);
    const afterEsc = await p.eval(`${pop}.open`);
    await p.eval(`${pop}.querySelector('summary').click()`); await sleep(200);
    await p.eval(`${pop}.querySelector('.pop-panel a').click()`); await sleep(1500);
    const afterChoice = await p.eval(`!!${pop} && ${pop}.open`);
    await check('the quick-action menu opens, and closes on a click outside, on Escape and after a choice', opened && !afterOutside && !afterEsc && !afterChoice, JSON.stringify({ opened, afterOutside, afterEsc, afterChoice }));
  } else await check('the quick-action menu exists', false, 'no menu found');

  // ---- an item: the basics first
  await go('/app/erp/items');
  const form = await p.eval(`(() => { const f = document.querySelector('form.item-form'); const vis = (n) => { const e = f.elements[n]; if (!e) return false; const d = e.closest('details'); return !d || d.open; }; return { basics: ['name', 'refCost', 'salePrice', 'openingQty'].every(vis), advancedHidden: !vis('unit') && !vis('sku') && !vis('reorderLevel'), tax: !!f.elements.taxPercent, price: f.elements.salePrice.value, w: Math.round(f.elements.salePrice.getBoundingClientRect().width) }; })()`);
  await check('the item form shows name, purchase price, sale price and the quantity you have; the rest is folded; prices start empty; no tax field', form.basics && form.advancedHidden && !form.tax && form.price === '' && form.w >= 200, JSON.stringify(form));
  await submit(`(() => { const f = document.querySelector('form.item-form'); window.__set(f.elements.name, 'لمبة LED 12 وات'); window.__set(f.elements.refCost, '60'); window.__set(f.elements.salePrice, '100'); window.__set(f.elements.openingQty, '20'); f.requestSubmit(); })()`);
  const row = await p.eval(`(() => { const r = window.__t('table tbody tr', 'لمبة LED'); return r ? [...r.cells].map((c) => c.innerText.trim()) : null; })()`);
  await check('the item is added with 20 on hand, valued at the purchase price, and an expected price difference (not called profit)', (await flash()).ok === 'اتضاف الصنف.' && !!row && /20/.test(row[5].replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))) && /فرق السعر المتوقع/.test(await body()) && !/صافي الربح\s*[:=]/.test(await body()), JSON.stringify({ flash: await flash(), row }));
  await submit(`(() => { const f = document.querySelector('form.item-form'); window.__set(f.elements.name, 'صنف بكمية من غير سعر شراء'); window.__set(f.elements.salePrice, '50'); window.__set(f.elements.openingQty, '5'); f.requestSubmit(); })()`);
  await check('a quantity with no purchase price is refused with a clear message, and no item is left behind', /اكتب سعر الشراء/.test((await flash()).error || '') && !(await p.eval(`!!window.__t('table tbody tr', 'صنف بكمية من غير سعر شراء')`)), JSON.stringify(await flash()));

  // ---- the first day's guide says how many steps it has; one branch has no branch chooser
  await go('/app');
  const guide = await p.eval(`({ title: document.getElementById('guide')?.innerText || '', steps: document.querySelectorAll('.guide-steps > li').length, branch: !!document.getElementById('branch-switch') })`);
  const words = { 1: 'أول خطوة', 2: 'أول خطوتين', 3: 'أول ٣ خطوات' };
  await check('the guide\'s title matches the number of steps it shows', guide.steps > 0 && guide.title.includes(words[guide.steps] || '???'), JSON.stringify(guide));
  await check('a company with one branch is not asked to choose between «all branches» and its only branch', !guide.branch);
  const radius = await p.eval(`(() => { const e = document.querySelector('.split > .pop > summary'); return e ? getComputedStyle(e).borderRadius : null; })()`);
  await check('the split button\'s arrow is rounded on its left side only (12px 0 0 12px)', radius === '12px 0px 0px 12px', String(radius));

  // ---- selling: no setup screen; one tax question; the shift; then the sale
  await go('/app/erp/pos');
  const pos = await p.eval(`({ setup: !!document.getElementById('pos-setup'), vat: !!document.querySelector('.vat-question.needs-answer'), start: !!window.__t('button', 'ابدأ البيع') })`);
  await check('the cashier opens with no «set up a point of sale» step; it asks the one VAT question', !pos.setup && pos.vat && pos.start, JSON.stringify(pos));
  await submit(`window.__t('.vat-answers button', 'لا، مش مسجّل').click()`);
  await check('the owner answers «not registered» from the selling page', /مش مسجّل/.test((await flash()).ok || '') && !(await p.eval(`!!document.querySelector('.vat-question')`)), JSON.stringify(await flash()));
  // the drawer: the field starts empty, so typing 25 gives 25 (never 025)
  const cash = `document.querySelector('input[name=openingCash]')`;
  const empty = await p.eval(`${cash}.value === '' && ${cash}.required`);
  await p.eval(`${cash}.focus()`); await sleep(150);
  await p.s('Input.insertText', { text: '25' }); await sleep(150);
  const typed = await p.eval(`${cash}.value`);
  await check('the drawer question starts empty and must be answered; typing 25 gives 25', empty && typed === '25', JSON.stringify({ empty, typed }));
  await submit(`window.__t('button', 'ابدأ البيع').click()`);
  const SALE = `[...document.querySelectorAll('form')].find((f) => f.elements.item_0)`;
  const shape = await p.eval(`(() => { const f = ${SALE}; const els = [...f.elements].filter((e) => e.name); const names = els.map((e) => e.name); return { rows: f.querySelectorAll('.sale-line').length, customerFirst: names.indexOf('customerId') < names.indexOf('item_0'), add: !!window.__t('button', 'إضافة صنف آخر'), confirm: !!window.__t('button', 'تأكيد البيع') }; })()`);
  await check('the sale form: the customer first, one item line, «إضافة صنف آخر», then «تأكيد البيع»', shape.rows === 1 && shape.customerFirst && shape.add && shape.confirm, JSON.stringify(shape));
  // a field that holds a number is selected on entry, so typing replaces it (qty starts at 1)
  await p.eval(`(${SALE}).elements.qty_0.focus()`); await sleep(250);
  await p.s('Input.insertText', { text: '2' }); await sleep(150);
  const qty = await p.eval(`(${SALE}).elements.qty_0.value`);
  await check('typing 2 in the quantity (which starts at 1) gives 2, not 12', qty === '2', qty);
  await p.eval(`window.__t('button', 'إضافة صنف آخر').click()`); await sleep(200);
  const two = await p.eval(`(${SALE}).querySelectorAll('.sale-line').length`);
  await p.eval(`(${SALE}).querySelectorAll('.sale-remove')[1].click()`); await sleep(200);
  const one = await p.eval(`({ rows: (${SALE}).querySelectorAll('.sale-line').length, qty: (${SALE}).elements.qty_0.value })`);
  await check('a second line is added on request and removed again; the first line keeps what was typed', two === 2 && one.rows === 1 && one.qty === '2', JSON.stringify({ two, one }));
  // a new customer on the way keeps the basket
  await p.eval(`(() => { const f = ${SALE}; const o = [...f.elements.item_0.options].find((o) => o.text.includes('لمبة LED')); const set = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }; set(f.elements.item_0, o.value); })()`); await sleep(250);
  const live = n(await p.eval(`(${SALE}).querySelector('.sale-total strong').innerText`));
  await check('the total is shown while choosing: 2 × 100 = 200', /200/.test(live), live);
  await submit(`(() => { const f = ${SALE}; f.querySelector('.new-customer').open = true; window.__set(f.elements.newCustomerName, 'أحمد عميل المحل'); window.__set(f.elements.newCustomerPhone, '01000000000'); window.__t('button', 'ضيفه واختاره').click(); })()`);
  const kept = await p.eval(`(() => { const f = ${SALE}; return { customer: f.elements.customerId.selectedOptions[0].text, item: f.elements.item_0.selectedOptions[0].text, qty: f.elements.qty_0.value }; })()`);
  await check('a new customer is added from the sale and chosen; the item and quantity stay', kept.customer.includes('أحمد عميل المحل') && kept.item.includes('لمبة LED') && kept.qty === '2', JSON.stringify(kept));
  await submit(`(() => { const b = window.__t('button', 'تأكيد البيع'); b.click(); b.click(); })()`);
  const sold = await flash();
  const doc = n(await body());
  await check('the sale goes straight to its receipt: shop name, customer name and phone, 200 with no VAT', !sold.error && doc.includes(shop) && doc.includes('أحمد عميل المحل') && doc.includes('01000000000') && /200/.test(doc) && !/14\s*%/.test(doc), JSON.stringify(sold));

  // ---- the sales page lists what was sold; a quote is not a sale
  await go('/app/erp/sales');
  const sales = await p.eval(`({ h: document.querySelector('.ws-main h2')?.innerText, rows: [...document.querySelectorAll('.ws-main > .table-wrap tbody tr')].map((r) => r.innerText.replace(/\\s+/g, ' ')), quotesOpen: document.querySelector('details.quotes')?.open, title: document.getElementById('ws-title')?.innerText })`);
  await check('«المبيعات» shows the sales that happened, once (a double click sold once), with customer, total, paid state and the receipt link; quotes are folded below', sales.h === 'المبيعات اللي تمت' && sales.rows.length === 1 && sales.rows[0].includes('أحمد عميل المحل') && /مدفوعة/.test(sales.rows[0]) && /الإيصال/.test(sales.rows[0]) && sales.quotesOpen === false, JSON.stringify(sales));

  // ---- moving between sections by the menu: the title follows the page (it stayed on the first one)
  await p.eval(`document.querySelector('.rail-nav a[href="/app/erp/purchases"]').click()`); await p.waitFor(`location.pathname === '/app/erp/purchases'`, 30000); await sleep(900);
  const t1 = await p.eval(`document.getElementById('ws-title')?.innerText`);
  await p.eval(`document.querySelector('.rail-nav a[href="/app/erp/treasury"]').click()`); await p.waitFor(`location.pathname === '/app/erp/treasury'`, 30000); await sleep(900);
  const t2 = await p.eval(`({ title: document.getElementById('ws-title')?.innerText, crumb: document.querySelector('.ws-eyebrow')?.innerText })`);
  await check('opening the treasury after purchases shows «الحسابات والخزنة», not the purchases title', t1 === 'المشتريات والموردون' && t2.title === 'الحسابات والخزنة' && !/المشتريات/.test(t2.crumb || ''), JSON.stringify({ t1, t2 }));

  // ---- stock: cost, an honest estimate, and a warning only from a level the owner set
  await go('/app/erp/stock');
  const st = n(await p.eval(`document.querySelector('.ws-main').innerText`));
  await check('stock shows its value at cost (18 × 60 = 1,080), what it would sell for (1,800) and a labelled estimate (720), not called net profit', /1[,٬]?080/.test(st) && /1[,٬]?800/.test(st) && /720/.test(st) && /تقديري/.test(st) && /مش صافي ربح/.test(st), st.slice(0, 200).replace(/\n/g, ' / '));
  await check('with no alert level set, no item is called low; the page says so', /لسه ماحددتش حد تنبيه/.test(st) && !(await p.eval(`!!document.querySelector('.alerts .alert')`)));
  await submit(`(() => { const f = [...document.querySelectorAll('form')].find((f) => f.elements.level); const o = [...f.elements.itemId.options].find((o) => o.text.includes('لمبة LED')); window.__set(f.elements.itemId, o.value); window.__set(f.elements.level, '20'); f.requestSubmit(); })()`);
  const warn = n(await p.eval(`document.querySelector('.alerts')?.innerText || ''`));
  await check('after setting the level to 20, the lamp (18 left) is listed as running low', (await flash()).ok === 'اتحفظ حد التنبيه.' && /لمبة LED/.test(warn) && /18/.test(warn) && /20/.test(warn), warn);
  // ================= the independent test's scenario (2026-11-14), in a second, fresh ERP-only shop =================
  // 5 units bought at 12.50 (62.50 of opening stock), one sold for 23 in cash, not VAT-registered.
  // Numbers are typed with ARABIC digits, the way an Arabic keyboard sends them.
  await p.s('Network.clearBrowserCookies', {});
  const shop2 = `محل أرقام ${tag}`;
  if (process.env.CHECKS_DATABASE_URL) {
    // The second company is prepared straight in the checks' own database (scripts/browser/check-company.ts:
    // the same functions sign-up calls), and its owner signs in. One sign-up per run is enough to check sign-up.
    const out = execFileSync(process.execPath, [tsxCli, 'scripts/browser/check-company.ts', shop2], { env: { ...process.env, DATABASE_URL: process.env.CHECKS_DATABASE_URL }, encoding: 'utf8' });
    const acc = JSON.parse(out.trim().split('\n').at(-1));
    await go('/login');
    await p.eval(`(() => { const f = document.querySelector('form'); window.__set(f.elements.email, ${JSON.stringify(acc.email)}); window.__set(f.elements.password, ${JSON.stringify(acc.password)}); })()`);
    await sleep(300);
    await p.eval(`document.querySelector('form button[type=submit]').click()`);
  } else {
    await go('/signup');
    await p.eval(`(() => { const f = document.querySelector('form'); window.__set(f.elements.name, 'صاحب المحل'); window.__set(f.elements.email, 'shop2-${tag}@example.com'); window.__set(f.elements.password, 'Shop-${tag}-pass-9'); window.__set(f.elements.orgName, ${JSON.stringify(shop2)}); window.__set(f.elements.businessType, 'retail'); })()`);
    await sleep(300);
    await p.eval(`document.querySelector('form button[type=submit]').click()`);
  }
  await p.waitFor(`location.pathname === '/app'`, 40000); await sleep(1500); await p.eval(HELP);
  const menu2 = await p.eval(`[...document.querySelectorAll('.rail a')].map((a) => a.innerText.replace(/\s+/g, ' ').trim())`);
  await check('the second shop (prepared for the check, or signed up) opens as an ERP-only company', menu2.some((m) => m.includes('البيع والكاشير')) && !menu2.some((m) => /الحجوزات/.test(m)) && (await body()).includes(shop2), menu2.join(' | '));

  // ---- an ERP-only company reads nothing about bookings
  const BOOKING_WORDS = /حجز|حجوزات|الحجوزات|مقدّم خدمة|مقدّمو الخدمة|استقبال/;
  const leaks = [];
  for (const path of ['/app', '/app/customers', '/app/settings', '/app/settings/company', '/app/settings/team', '/app/settings/integrations', '/app/erp/items', '/app/erp/pos', '/app/erp/stock']) {
    await go(path);
    const t = await p.eval(`document.querySelector('main')?.innerText || document.body.innerText`);
    const opts = await p.eval(`[...document.querySelectorAll('main select option')].map((o) => o.text).join(' | ')`);
    const m = (t + ' ' + opts).match(BOOKING_WORDS);
    if (m) leaks.push(`${path}: «${m[0]}»`);
  }
  await check('an ERP-only shop sees no booking wording on its dashboard, customers, settings, team roles, integrations, items, cashier or stock pages', leaks.length === 0, leaks.join(' ; '));

  // ---- items: an import is offered only where it exists (phase 3 wave 1: /app/erp/import); required fields speak Arabic
  await go('/app/erp/items');
  const emptyText = await p.eval(`document.querySelector('.ws-main, main').innerText`);
  const importLinks = await p.eval(`[...document.querySelectorAll('a')].filter((a) => /استورد|استيراد|من ملف/.test(a.textContent)).map((a) => a.getAttribute('href'))`);
  const importPage = importLinks.length ? await p.eval(`fetch('/app/erp/import').then(async (r) => ({ status: r.status, ok: !/مش قادرين نعرض الصفحة دي|Application error/.test(await r.text()) }))`) : null;
  await check('the items page offers no import that does not exist: any «استيراد» is a link to the working import page',
    importLinks.every((h) => h === '/app/erp/import') && (!/استورد|استيراد|من ملف/.test(emptyText) || importLinks.length > 0) && (!importPage || (importPage.status === 200 && importPage.ok)), JSON.stringify({ importLinks, importPage }));
  const ITEM = `document.querySelector('form.item-form')`;
  await p.eval(`${ITEM}.querySelector('button[type=submit]').click()`); await sleep(300);
  const req = await p.eval(`(() => { const f = ${ITEM}; return { stayed: location.pathname === '/app/erp/items' && !location.search, name: f.elements.name.validationMessage, price: f.elements.salePrice.validationMessage }; })()`);
  const arabicOnly = (m) => /[؀-ۿ]/.test(m) && !/[A-Za-z]/.test(m);
  await check('an empty required field stops the form with an ARABIC message (not the browser\'s English one)', req.stayed && arabicOnly(req.name), JSON.stringify(req));
  await p.eval(`window.__set(${ITEM}.elements.name, 'صنف الاختبار')`); await sleep(150);
  const cleared = await p.eval(`${ITEM}.elements.name.validity.valid`);
  await check('…and the message goes away once the field is filled', cleared === true);

  // ---- the number field itself (regression: «١٢٫٥٠» typed key by key became 50)
  const typeKeys = async (text, seen = null, name = null) => { for (const ch of text) { await p.s('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch }); await p.s('Input.dispatchKeyEvent', { type: 'keyUp', key: ch }); await sleep(60); if (seen) seen.push(await p.eval(`${ITEM}.elements.${name}.value`)); } };
  const press = async (key, code) => { await p.s('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code: key, windowsVirtualKeyCode: code }); await p.s('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code }); await sleep(60); };
  const focus = async (name) => { await p.eval(`(() => { const e = ${ITEM}.elements.${name}; e.focus(); })()`); await sleep(250); };
  const val = (name) => p.eval(`${ITEM}.elements.${name}.value`);
  const paste = (name, text) => p.eval(`(() => { const e = ${ITEM}.elements.${name}; const dt = new DataTransfer(); dt.setData('text/plain', ${JSON.stringify(text)}); e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); return e.value; })()`);
  const blur = async () => { await p.eval(`document.activeElement.blur()`); await sleep(150); };

  const steps = [];
  await focus('refCost'); await typeKeys('١٢٫٥٠', steps, 'refCost');
  await check('typing ١٢٫٥٠ key by key keeps every step: 1, 12, 12., 12.5, 12.50 (it never empties and never becomes 50)', steps.join(' | ') === '1 | 12 | 12. | 12.5 | 12.50', steps.join(' | '));
  await blur();
  const left = await p.eval(`(() => { const e = ${ITEM}.elements.refCost; return { type: e.type, value: e.value, valid: e.validity.valid }; })()`);
  await check('leaving the field: it still holds 12.50 and is valid', left.value === '12.50' && left.valid, JSON.stringify(left));

  // Latin digits key by key, then deleting, then editing in the middle
  const F = (name) => `${ITEM}.elements.${name}`;
  const state = (name) => p.eval(`(() => { const e = ${F(name)}; return { value: e.value, valid: e.validity.valid, msg: e.validationMessage, marked: e.getAttribute('aria-invalid') === 'true', formOk: e.form.checkValidity() }; })()`);
  const retype = async (name, text) => { await focus(name); await p.eval(`${F(name)}.select()`); await typeKeys(text); return state(name); };
  const latin = [];
  await focus('salePrice'); await p.eval(`(() => { const e = ${F('salePrice')}; e.setSelectionRange(e.value.length, e.value.length); })()`);
  await typeKeys('12.50', latin, 'salePrice');
  await press('Backspace', 8); await press('Backspace', 8);
  const afterDelete = await state('salePrice');            // 12. : unfinished, no complaint
  await typeKeys('٥');
  const completed = await state('salePrice');              // 12.5
  await typeKeys('٠'); await press('Backspace', 8); await press('Backspace', 8); await typeKeys('٧٥');
  const afterRetype = await val('salePrice');              // 12.75
  await p.eval(`${F('salePrice')}.setSelectionRange(1, 1)`);
  await typeKeys('٣');
  const afterMiddle = await p.eval(`(() => { const e = ${F('salePrice')}; return e.value + ' @' + e.selectionStart; })()`);   // 132.75, cursor after the 3
  await press('Backspace', 8);
  const afterMiddleDelete = await val('salePrice');        // 12.75
  await check('Latin digits key by key; «12.» is unfinished and not an error, then 5 makes 12.5; deleting, retyping and editing in the middle keep the text and the cursor',
    latin.join('|') === '1|12|12.|12.5|12.50' && afterDelete.value === '12.' && afterDelete.valid && !afterDelete.marked && completed.value === '12.5' && completed.valid && afterRetype === '12.75' && afterMiddle === '132.75 @2' && afterMiddleDelete === '12.75',
    JSON.stringify({ latin, afterDelete, completed, afterRetype, afterMiddle, afterMiddleDelete }));

  // wrong text is kept as typed, named in Arabic at once, and stops the form. Nothing is dropped to leave a number.
  const arabic = (m) => /[؀-ۿ]/.test(m);
  const minus = await retype('refCost', '-2');
  await check('«-2» in the purchase price stays «-2» (not 2), with an Arabic «no negative» message, and the form cannot be sent', minus.value === '-2' && !minus.valid && minus.marked && /بالسالب/.test(minus.msg) && minus.formOk === false, JSON.stringify(minus));
  const twoPoints = await retype('refCost', '12.3.4');
  await check('«12.3.4» stays «12.3.4» (not 12.34), with an Arabic «not a number» message, and the form cannot be sent', twoPoints.value === '12.3.4' && !twoPoints.valid && twoPoints.marked && /مش رقم صحيح/.test(twoPoints.msg) && twoPoints.formOk === false, JSON.stringify(twoPoints));
  const letters = await retype('refCost', '12abc');
  await check('«12abc» stays «12abc» (not 12), with an Arabic «not a number» message, and the form cannot be sent', letters.value === '12abc' && !letters.valid && letters.marked && arabic(letters.msg) && /مش رقم صحيح/.test(letters.msg) && letters.formOk === false, JSON.stringify(letters));
  await blur();
  const leftWrong = await state('refCost');
  // trying to save the item anyway: the name is filled, so only the wrong number stops it
  const itemsBefore = await p.eval(`document.querySelectorAll('table tbody tr').length`);
  await p.eval(`${ITEM}.querySelector('button[type=submit]').click()`); await sleep(1500);
  const tried = await p.eval(`({ same: location.pathname === '/app/erp/items' && !/[?&](ok|error)=/.test(location.search), rows: document.querySelectorAll('table tbody tr').length })`);
  await p.eval(`${ITEM}.requestSubmit()`).catch(() => {}); await sleep(1500);
  const tried2 = await p.eval(`({ same: location.pathname === '/app/erp/items' && !/[?&](ok|error)=/.test(location.search), rows: document.querySelectorAll('table tbody tr').length })`);
  await check('leaving the field keeps «12abc» wrong, and neither the button nor a sent form saves an item from it', leftWrong.value === '12abc' && !leftWrong.valid && tried.same && tried.rows === itemsBefore && tried2.same && tried2.rows === itemsBefore, JSON.stringify({ leftWrong, tried, tried2 }));
  for (let k = 0; k < 3; k++) { await focus('refCost'); await p.eval(`(() => { const e = ${F('refCost')}; e.setSelectionRange(e.value.length, e.value.length); })()`); await press('Backspace', 8); }
  const repaired = await state('refCost');                 // 12 after the person deletes «abc» themselves
  const again = await retype('refCost', '١٢٫٥٠');
  await check('once the person deletes the letters the field is fine again (12), and ١٢٫٥٠ typed again is 12.50', repaired.value === '12' && repaired.valid && !repaired.marked && again.value === '12.50' && again.valid, JSON.stringify({ repaired, again }));

  // pasting follows the same rules as typing
  await focus('salePrice'); await p.eval(`${F('salePrice')}.select()`);
  const pastedAr = await paste('salePrice', '٢٣');
  await p.eval(`${F('salePrice')}.select()`);
  await paste('salePrice', '45abc');
  const pastedBad = await state('salePrice');
  await p.eval(`${F('salePrice')}.select()`);
  await paste('salePrice', '-5');
  const pastedMinus = await state('salePrice');
  await p.eval(`${F('salePrice')}.select()`);
  const pastedGrouped = await paste('salePrice', '١٬٢٥٠٫٥');
  await check('pasting ٢٣ gives 23 and ١٬٢٥٠٫٥ gives 1250.5; pasting «45abc» leaves «45abc» refused (not 45) and «-5» leaves «-5» refused (not 5), each with an Arabic message and the form stopped',
    pastedAr === '23' && pastedGrouped === '1250.5' && pastedBad.value === '45abc' && !pastedBad.valid && /مش رقم صحيح/.test(pastedBad.msg) && pastedBad.formOk === false && pastedMinus.value === '-5' && !pastedMinus.valid && /بالسالب/.test(pastedMinus.msg),
    JSON.stringify({ pastedAr, pastedGrouped, pastedBad, pastedMinus }));
  // the field's own rules still stop the form: an amount has two decimals at most; it is not rounded
  await p.eval(`${F('salePrice')}.select()`);
  await paste('salePrice', '1.234');
  const tooFine = await state('salePrice');
  await check('an amount with a third decimal (1.234) is shown as typed and refused with an Arabic message; it is not rounded', tooFine.value === '1.234' && !tooFine.valid && /كسور/.test(tooFine.msg) && tooFine.formOk === false, JSON.stringify(tooFine));
  await p.eval(`${F('salePrice')}.select()`);
  await paste('salePrice', '23');
  await blur();

  // an unfinished number left behind is the number typed so far, and an emptied field is empty (not 0);
  // a quantity field that takes decimals takes 2.5
  await focus('openingQty'); await typeKeys('٢٫٥');
  const fraction = await state('openingQty');
  await p.eval(`${F('openingQty')}.select()`); await typeKeys('٥٫'); await blur();
  const unfinished = await val('openingQty');
  await p.eval(`(() => { const d = ${ITEM}.querySelector('details.more-fields'); if (d) d.open = true; })()`); await sleep(150);
  await focus('reorderLevel'); await p.eval(`${F('reorderLevel')}.select()`); await typeKeys('٧'); await press('Backspace', 8); await blur();
  const emptied = await state('reorderLevel');
  await check('a quantity that takes decimals accepts 2.5; «٥٫» left unfinished is 5; a number typed then deleted leaves the field empty and valid, not 0', fraction.value === '2.5' && fraction.valid && unfinished === '5' && emptied.value === '' && emptied.valid, JSON.stringify({ fraction, unfinished, emptied }));

  const typedAr = await p.eval(`(() => { const f = ${ITEM}; return { cost: f.elements.refCost.value, price: f.elements.salePrice.value, qty: f.elements.openingQty.value }; })()`);
  await check('the form now holds what was typed: bought at 12.50, sold at 23, 5 on hand', Number(typedAr.cost) === 12.5 && typedAr.price === '23' && typedAr.qty === '5', JSON.stringify(typedAr));
  await submit(`${ITEM}.requestSubmit()`);
  const row2 = await p.eval(`(() => { const r = window.__t('table tbody tr', 'صنف الاختبار'); return r ? [...r.cells].map((c) => c.innerText.trim()) : null; })()`);
  const r2 = row2 ? row2.map(n) : [];
  await check('the item is saved with what was typed: bought at 12.50, sold at 23, 5 on hand, stock worth 62.50', (await flash()).ok === 'اتضاف الصنف.' && /12[٫.]50?/.test(r2[2] || '') && /23/.test(r2[3] || '') && /^5/.test(r2[5] || '') && /62[٫.]50?/.test(r2[6] || ''), JSON.stringify(r2));

  // ---- one cash sale of one unit
  await go('/app/erp/pos');
  await submit(`window.__t('.vat-answers button', 'لا، مش مسجّل').click()`);
  const CASH = `document.querySelector('input[name=openingCash]')`;
  const stateOf = (expr) => p.eval(`(() => { const e = ${expr}; return { value: e.value, valid: e.validity.valid, msg: e.validationMessage, marked: e.getAttribute('aria-invalid') === 'true' }; })()`);
  await p.eval(`${CASH}.focus()`); await sleep(250);
  await typeKeys('-٥');
  const cashMinus = await stateOf(CASH);
  await p.eval(`window.__href = location.href; window.__t('button', 'ابدأ البيع').click()`); await sleep(1500);
  const notOpened = await p.eval(`({ stillAsking: !!document.querySelector('input[name=openingCash]'), sale: !![...document.querySelectorAll('form')].find((f) => f.elements.item_0), flash: location.href !== window.__href })`);
  await check('the shift: «-5» in the drawer stays «-5» (not 5), is refused in Arabic, and «ابدأ البيع» does not open a shift', cashMinus.value === '-5' && !cashMinus.valid && /بالسالب/.test(cashMinus.msg) && notOpened.stillAsking && !notOpened.sale && !notOpened.flash, JSON.stringify({ cashMinus, notOpened }));
  await p.eval(`${CASH}.select()`);
  await typeKeys('٠');
  const drawer = await p.eval(`${CASH}.value`);
  await submit(`window.__t('button', 'ابدأ البيع').click()`);
  const SALE2 = `[...document.querySelectorAll('form')].find((f) => f.elements.item_0)`;
  await p.eval(`(() => { const f = ${SALE2}; const o = [...f.elements.item_0.options].find((o) => o.text.includes('صنف الاختبار')); const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); }; set(f.elements.item_0, o.value); })()`); await sleep(250);
  // the cashier's discount: «-2» must never become a discount of 2
  const DISC = `(${SALE2}).elements.disc_0`;
  const QTY = `(${SALE2}).elements.qty_0`;
  await p.eval(`${DISC}.focus()`); await sleep(250);
  await typeKeys('-2');
  const discMinus = await stateOf(DISC);
  await p.eval(`window.__href = location.href; window.__t('button', 'تأكيد البيع').click()`); await sleep(1500);
  const notSold = await p.eval(`({ onCashier: location.pathname === '/app/erp/pos', flash: location.href !== window.__href, form: !![...document.querySelectorAll('form')].find((f) => f.elements.item_0) })`);
  await check('the cashier: «-2» in the discount stays «-2» (not 2), is refused in Arabic, and «تأكيد البيع» records no sale', discMinus.value === '-2' && !discMinus.valid && discMinus.marked && /بالسالب/.test(discMinus.msg) && notSold.onCashier && !notSold.flash && notSold.form, JSON.stringify({ discMinus, notSold }));
  await p.eval(`${DISC}.select()`); await typeKeys('1abc');
  const discLetters = await stateOf(DISC);
  await p.eval(`${QTY}.focus()`); await sleep(200); await p.eval(`${QTY}.select()`); await typeKeys('1.2.3');
  const qtyBad = await stateOf(QTY);
  await p.eval(`window.__href = location.href; window.__t('button', 'تأكيد البيع').click()`); await sleep(1500);
  const notSold2 = await p.eval(`location.href === window.__href`);
  await check('…and «1abc» in the discount or «1.2.3» in the quantity are kept, refused, and record no sale', discLetters.value === '1abc' && !discLetters.valid && qtyBad.value === '1.2.3' && !qtyBad.valid && notSold2, JSON.stringify({ discLetters, qtyBad, notSold2 }));
  // the person corrects both by hand; the sale then goes through with no discount
  await p.eval(`${DISC}.focus()`); await sleep(200); await p.eval(`${DISC}.select()`); await press('Backspace', 8);
  await p.eval(`${QTY}.focus()`); await sleep(200); await p.eval(`${QTY}.select()`); await typeKeys('١');
  const fixed = await p.eval(`({ disc: ${DISC}.value, discOk: ${DISC}.validity.valid, qty: ${QTY}.value, qtyOk: ${QTY}.validity.valid })`);
  await check('after correcting them (discount emptied, quantity ١) the form is fine', fixed.disc === '' && fixed.discOk && fixed.qty === '1' && fixed.qtyOk, JSON.stringify(fixed));
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const doc2 = n(await body());
  await check('the drawer takes an Arabic ٠ as 0, and the receipt of the sale is 23 with no VAT', drawer === '0' && !(await flash()).error && /23/.test(doc2) && doc2.includes(shop2) && !/14\s*%/.test(doc2), JSON.stringify({ drawer, flash: await flash() }));
  await check('the receipt carries no discount (the refused «-2» left nothing behind)', !/خصم\s*[:：]?\s*-?2\b/.test(doc2) && /23 جنيه/.test(doc2), '');

  // ---- the books: treasury 23, stock left 50, profit of the sale 10.50, nothing from the opening stock
  await go('/app/erp/treasury');
  const cashBook = n(await p.eval(`[...document.querySelectorAll('.stat')].find((e) => e.innerText.includes('رصيد الخزنة'))?.querySelector('.value')?.innerText || ''`));
  await check('the treasury\'s cash balance is 23', /^23 /.test(cashBook), cashBook);
  await go('/app/erp/stock');
  const stock2 = n(await p.eval(`[...document.querySelectorAll('.figure')].find((e) => e.innerText.includes('قيمة المخزون بالتكلفة'))?.querySelector('.figure-value')?.innerText || ''`));
  await check('the stock left is worth 50 at cost (4 × 12.50)', /^50 /.test(stock2), stock2);
  await go('/app/erp/reports');
  const rep = await p.eval(`(() => { const tables = [...document.querySelectorAll('main table')]; const rows = (t) => [...t.rows].map((r) => [...r.cells].map((c) => c.innerText.trim()).join(' = ')); return { pl: rows(tables[0]), bs: rows(tables[1]), note: document.querySelector('main').innerText.includes('الميزانية متوازنة.') , tb: rows(tables[tables.length - 1]) }; })()`);
  const pl = rep.pl.map(n); const bs = rep.bs.map(n); const tb = rep.tb.map(n);
  const has = (rows, name, amount) => rows.some((r) => r.includes(name) && amount.test(r));
  await check('income statement: revenue 23, cost of goods sold 12.50, net profit 10.50, and no «فروقات الجرد» line (the opening stock adds no profit; it was 73)',
    has(pl, 'إيرادات المبيعات', /= 23 /) && has(pl, 'تكلفة البضاعة المباعة', /12[٫.]50?/) && has(pl, 'صافي الربح', /= 10[٫.]50? /) && !pl.some((r) => r.includes('فروقات الجرد')) && !pl.some((r) => /= 73 /.test(r)), pl.join(' | '));
  await check('balance sheet: assets 73 (23 cash + 50 stock) = opening balances 62.50 (equity) + the period\'s profit 10.50, and it balances',
    has(bs, 'إجمالي الأصول', /= 73 /) && has(bs, 'أرصدة افتتاحية', /62[٫.]50?/) && has(bs, 'أرباح الفترة', /10[٫.]50?/) && has(bs, 'إجمالي الالتزامات وحقوق الملكية', /= 73 /) && rep.note, bs.join(' | '));
  await check('trial balance: «أرصدة افتتاحية» carries the 62.50 on its credit side, and «فروقات الجرد» has no movement',
    tb.some((r) => r.includes('3102') && /62[٫.]50?/.test(r)) && !tb.some((r) => r.includes('5103')), tb.join(' | '));

  // ---- the stock page keeps opening stock apart from a count, and refuses a second opening for the same item
  await go('/app/erp/stock');
  const forms = await p.eval(`({ opening: !!window.__t('button', 'سجّل رصيد أول المدة'), count: !!window.__t('button', 'سجّل الجرد'), text: document.querySelector('.ws-main, main').innerText })`);
  await check('the stock page has «رصيد أول المدة» (said to be neither profit nor expense) apart from «الجرد»', forms.opening && forms.count && /مش مكسب ومش مصروف/.test(forms.text));
  await submit(`(() => { const f = window.__t('button', 'سجّل رصيد أول المدة').form; const o = [...f.elements.itemId.options].find((o) => o.text.includes('صنف الاختبار')); window.__set(f.elements.itemId, o.value); window.__set(f.elements.qty, '3'); window.__set(f.elements.unitCost, '12.5'); f.requestSubmit(); })()`);
  await check('a second opening balance for an item that already has stock is refused with a clear message', /رصيد أول المدة بيتسجّل مرة واحدة/.test((await flash()).error || ''), JSON.stringify(await flash()));
  // ---- a sample of other number fields: the same manners everywhere
  const levelForm = `[...document.querySelectorAll('form')].find((f) => f.elements.level)`;
  await p.eval(`(${levelForm}).elements.level.focus()`); await sleep(250);
  await typeKeys('-٣');
  const levelMinus = await stateOf(`(${levelForm}).elements.level`);
  const countForm = `window.__t('button', 'سجّل الجرد').form`;
  await p.eval(`(${countForm}).elements.unitCost.focus()`); await sleep(250);
  await typeKeys('٧٫٥٠');
  const unit = await stateOf(`(${countForm}).elements.unitCost`);
  await check('stock page: an alert level of «-3» is refused as typed; a unit cost of ٧٫٥٠ is 7.50', levelMinus.value === '-3' && !levelMinus.valid && /بالسالب/.test(levelMinus.msg) && unit.value === '7.50' && unit.valid, JSON.stringify({ levelMinus, unit }));
  await go('/app/erp/assets');
  const life = `document.querySelector('input[name=lifeMonths]')`;
  if (await p.eval(`!!${life}`)) {
    await p.eval(`${life}.focus()`); await sleep(250); await p.eval(`${life}.select()`);
    await typeKeys('2.5');
    const frac = await stateOf(life);
    await p.eval(`${life}.select()`); await typeKeys('٢٤');
    const whole = await stateOf(life);
    await p.eval(`${life}.select()`); await typeKeys('0');
    const under = await stateOf(life);
    await check('a whole-number field (an asset\'s life in months) refuses 2.5 as a fraction, takes ٢٤, and refuses 0 as below its minimum; fields with decimals took 2.5 and 12.50 above', frac.value === '2.5' && !frac.valid && /من غير كسور/.test(frac.msg) && whole.value === '24' && whole.valid && under.value === '0' && !under.valid && /أقل قيمة/.test(under.msg), JSON.stringify({ frac, whole, under }));
  } else await check('the assets page has its whole-number field', false, 'no lifeMonths field');
} catch (e) {
  await check('the journey ran to the end', false, 'threw: ' + e.message.split('\n')[0]);
}
await b.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
for (const x of notRun) console.log('NOT RUN: ' + x);
process.exit(failed ? 1 : 0);
