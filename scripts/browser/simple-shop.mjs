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

  // ---- selling: no setup screen; one tax question; then the sale
  await go('/app/erp/pos');
  const pos = await p.eval(`({ setup: !!document.getElementById('pos-setup'), vat: !!document.querySelector('.vat-question.needs-answer'), start: !!window.__t('button', 'ابدأ البيع') })`);
  await check('the cashier opens with no «set up a point of sale» step; it asks the one VAT question', !pos.setup && pos.vat && pos.start, JSON.stringify(pos));
  await submit(`window.__t('button', 'ابدأ البيع').click()`);
  const SALE = `[...document.querySelectorAll('form')].find((f) => f.elements.item_0)`;
  await submit(`(() => { const f = ${SALE}; const o = [...f.elements.item_0.options].find((o) => o.text.includes('لمبة LED')); window.__set(f.elements.item_0, o.value); window.__set(f.elements.qty_0, '2'); window.__t('button', 'بيع').click(); })()`);
  await check('a sale before the VAT answer is refused with a plain message; nothing is sold', /القيمة المضافة/.test((await flash()).error || ''), JSON.stringify(await flash()));
  await submit(`window.__t('.vat-answers button', 'لا، مش مسجّل').click()`);
  await check('the owner answers «not registered» from the selling page', /مش مسجّل/.test((await flash()).ok || '') && !(await p.eval(`!!document.querySelector('.vat-question')`)), JSON.stringify(await flash()));
  const key = await p.eval(`(${SALE}).elements.formKey.value`);
  await submit(`(() => { const f = ${SALE}; const o = [...f.elements.item_0.options].find((o) => o.text.includes('لمبة LED')); window.__set(f.elements.item_0, o.value); window.__set(f.elements.qty_0, '2'); f.querySelectorAll('button').forEach((x) => { if (x.textContent.trim() === 'بيع') { x.click(); x.click(); } }); })()`);
  const sold = await flash();
  await go('/app/erp/pos');
  const after = await p.eval(`({ sales: [...document.querySelectorAll('table')].map((t) => t.innerText).join('\\n'), opt: [...(${SALE}).elements.item_0.options].find((o) => o.text.includes('لمبة LED')).text })`);
  const n = (s) => s.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  await check('2 lamps are sold once (a double click sells once): 200 pounds with no VAT, and 18 left', !sold.error && /200/.test(n(after.sales)) && !/228/.test(n(after.sales)) && /متاح 18/.test(n(after.opt)), JSON.stringify({ sold, opt: after.opt, key: !!key }));
  const receipt = await p.eval(`[...document.querySelectorAll('a')].find((a) => a.textContent.trim() === 'الإيصال')?.getAttribute('href')`);
  if (receipt) {
    await go(receipt);
    const doc = n(await body());
    await check('the receipt carries the shop name and the total, and claims no VAT', status() === 200 && doc.includes(shop) && /200/.test(doc) && !/14\s*%/.test(doc), doc.slice(0, 120).replace(/\n/g, ' / '));
  } else await check('the sale has a receipt', false);
} catch (e) {
  await check('the journey ran to the end', false, 'threw: ' + e.message.split('\n')[0]);
}
await b.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
