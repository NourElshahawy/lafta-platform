// Browser check of the simple shop's first day (founder direction of 2026-11-14), in the
// platform's DEFAULT mode, on a LOCAL test database only:
//   PLATFORM_URL=http://localhost:<port> node scripts/browser/simple-shop.mjs
// It signs up ONE new ERP-only company (sign-up is limited to 5 an hour per address), adds an
// item with the stock the shop already has, answers the VAT question and sells at the cashier.
// No pictures unless a check fails (SHOP_OUT, one picture of that moment). Deletes nothing.
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';

const P = process.env.PLATFORM_URL || 'http://localhost:3400';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
const OUT = process.env.SHOP_OUT || './simple-shop-out';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
let p = null;
const check = async (name, pass, detail = '') => {
  results.push(!!pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!pass && p) { mkdirSync(OUT, { recursive: true }); await p.shot(`${OUT}/fail-${results.length}.png`).catch(() => {}); }
};
const HELP = `window.__t = (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text)) || null;
window.__set = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };`;
const go = async (path) => { await p.goto(P + path, { settle: 900 }); await p.eval(HELP); };
const status = () => p.responses.filter((r) => r.type === 'Document').at(-1)?.status;
const flash = () => p.eval(`(() => { const u = new URL(location.href); return { ok: u.searchParams.get('ok'), error: u.searchParams.get('error') }; })()`);
const body = () => p.eval(`document.body.innerText`);
const n = (t) => String(t).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const submit = async (expr) => { await p.andWait(expr, { settle: 1100, timeout: 40000 }); await p.eval(HELP); };

const b = await launch({ port: 9391 + Math.floor(Math.random() * 200) });
const tag = randomBytes(3).toString('hex');
const shop = `محل فحص ${tag}`;
try {
  p = await b.newPage({ width: 1280, height: 860 });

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
  await p.waitFor(`location.pathname === '/app'`, 40000); await sleep(1500); await p.eval(HELP);
  await check('after sign-up the owner lands on the company dashboard, with no second «choose your systems» screen', await p.eval(`location.pathname === '/app'`));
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
} catch (e) {
  await check('the journey ran to the end', false, 'threw: ' + e.message.split('\n')[0]);
}
await b.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
