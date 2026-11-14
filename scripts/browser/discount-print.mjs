// Browser check of ERP phase 2, slice F: a customer's fixed discount, the shop's logo, and the
// printed document / PDF, on a LOCAL isolated database only (lafta_acceptance_checks…):
//   PLATFORM_URL=http://localhost:<port> CHECKS_DATABASE_URL=<app role url> node scripts/browser/discount-print.mjs
// The owner of a prepared ERP-only shop sets a logo and gives one customer ٥٪. A sale of 1000 to
// that customer comes to 950 for the owner and for a cashier who has no right to give a discount.
// The receipt carries the logo and names the discount; its print layout makes a real PDF.
// No pictures unless a check fails. It signs nobody up and deletes nothing.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';

const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');
const P = process.env.PLATFORM_URL || 'http://localhost:3420';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
if (!process.env.CHECKS_DATABASE_URL) throw new Error('CHECKS_DATABASE_URL is needed (the app role url of the checks database)');
const OUT = process.env.SHOP_OUT || './discount-print-out';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const results = [];
let p = null;
const check = async (name, pass, detail = '') => {
  results.push(!!pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  [${Math.round((Date.now() - T0) / 1000)}s] ${name}${detail ? '  — ' + detail : ''}`);
  if (!pass && p) { mkdirSync(OUT, { recursive: true }); await p.shot(`${OUT}/fail-${results.length}.png`).catch(() => {}); }
};
const HELP = `window.__t = (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text)) || null;
window.__set = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
window.__file = (input, b64, name, type) => { const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([bytes], name, { type })); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); };`;
const go = async (path) => { await p.goto(P + path, { settle: 900 }); await p.eval(HELP); };
const n = (t) => String(t).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٬/g, '').replace(/٫/g, '.');
const flash = () => p.eval(`(() => { const u = new URL(location.href); return { ok: u.searchParams.get('ok'), error: u.searchParams.get('error') }; })()`);
const submit = async (expr) => {
  await p.eval(`(() => { const u = new URL(location.href); u.searchParams.delete('ok'); u.searchParams.delete('error'); history.replaceState(history.state, '', u); window.__before = location.pathname; })()`);
  await p.eval(expr);
  await p.waitFor(`/[?&](ok|error)=/.test(location.search) || location.pathname !== window.__before`, 40000).catch(() => null);
  await sleep(1100); await p.eval(HELP);
};
const typeKeys = async (text) => { for (const ch of text) { await p.s('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch }); await p.s('Input.dispatchKeyEvent', { type: 'keyUp', key: ch }); await sleep(60); } };
const signIn = async (acc) => {
  await p.s('Network.clearBrowserCookies', {});
  await go('/login');
  await p.eval(`(() => { const f = document.querySelector('form'); window.__set(f.elements.email, ${JSON.stringify(acc.email)}); window.__set(f.elements.password, ${JSON.stringify(acc.password)}); })()`);
  await sleep(300);
  await p.eval(`document.querySelector('form button[type=submit]').click()`);
  await p.waitFor(`location.pathname === '/app'`, 40000); await sleep(1200); await p.eval(HELP);
};
const SALE = `[...document.querySelectorAll('form')].find((f) => f.elements.item_0)`;
const pick = (field, text) => p.eval(`(() => { const f = ${SALE}; const el = f.elements.${field}; const o = [...el.options].find((o) => o.text.includes(${JSON.stringify(text)})); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, o.value); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const main = () => p.eval(`document.querySelector('main').innerText.replace(/\\s+/g, ' ')`).then(n);
// A real 1×1 PNG, and a text file that only claims to be one.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const FAKE = Buffer.from('<script>alert(1)</script> not a picture at all').toString('base64');
const LOGO = `document.querySelector('form.logo-form')`;

const shop = `محل خصم ${Math.random().toString(16).slice(2, 8)}`;
const acc = JSON.parse(execFileSync(process.execPath, [tsxCli, 'scripts/browser/check-company.ts', shop, '--cashier'], { env: { ...process.env, DATABASE_URL: process.env.CHECKS_DATABASE_URL }, encoding: 'utf8' }).trim().split('\n').at(-1));
const b = await launch({ port: 9500 + Math.floor(Math.random() * 200) });
try {
  p = await b.newPage({ width: 1280, height: 900 });
  await p.s('Emulation.setFocusEmulationEnabled', { enabled: true });
  await signIn(acc);

  // ---- the shop's logo
  await go('/app/settings/company');
  const start = await p.eval(`({ img: !!${LOGO}.querySelector('img'), save: ${LOGO}.querySelector('button[type=submit]').disabled })`);
  await p.eval(`window.__file(${LOGO}.querySelector('input[type=file]'), ${JSON.stringify(FAKE)}, 'logo.png', 'image/png')`); await sleep(500);
  await submit(`window.__t('form.logo-form button', 'احفظ اللوجو').click()`);
  const fake = await flash();
  await check('with no logo the page says so and «احفظ اللوجو» is off; a file that only claims to be a PNG is refused by the server in Arabic', !start.img && start.save === true && /اللوجو لازم يكون صورة/.test(fake.error || '') && !(await p.eval(`!!${LOGO}.querySelector('img')`)), JSON.stringify(fake));
  await p.eval(`window.__file(${LOGO}.querySelector('input[type=file]'), ${JSON.stringify(PNG)}, 'logo.png', 'image/png')`); await sleep(500);
  const preview = await p.eval(`${LOGO}.querySelector('img')?.getAttribute('src')?.slice(0, 22)`);
  await submit(`window.__t('form.logo-form button', 'احفظ اللوجو').click()`);
  const saved = await p.eval(`({ img: ${LOGO}.querySelector('img')?.getAttribute('src')?.slice(0, 22), remove: !!window.__t('form.logo-form button', 'شيل اللوجو') })`);
  await check('a real PNG is previewed before saving and kept after it', preview === 'data:image/png;base64,' && /اتحفظ اللوجو/.test((await flash()).ok || '') && saved.img === 'data:image/png;base64,' && saved.remove, JSON.stringify(saved));

  // ---- an item, a customer, and that customer's fixed discount
  await go('/app/erp/items');
  await submit(`(() => { const f = document.querySelector('form.item-form'); window.__set(f.elements.name, 'خلاط'); window.__set(f.elements.refCost, '600'); window.__set(f.elements.salePrice, '1000'); window.__set(f.elements.openingQty, '9'); f.requestSubmit(); })()`);
  await go('/app/customers');
  await submit(`(() => { const f = [...document.querySelectorAll('form')].find((f) => f.elements.name && f.elements.phone); window.__set(f.elements.name, 'عميل دايم'); f.requestSubmit(); })()`);
  const D = `document.querySelector('table input[name=percent]')`;
  await p.eval(`${D}.focus()`); await sleep(200); await typeKeys('-5');
  const minus = await p.eval(`({ value: ${D}.value, valid: ${D}.validity.valid, msg: ${D}.validationMessage })`);
  await p.eval(`${D}.select()`); await typeKeys('150');
  const over = await p.eval(`({ valid: ${D}.validity.valid, msg: ${D}.validationMessage })`);
  await p.eval(`${D}.select()`); await typeKeys('٥');
  await submit(`${D}.form.requestSubmit()`);
  const shown = await p.eval(`${D}.value`);
  await check('the customer\'s discount: «-5» and 150 are refused on the field in Arabic; ٥ is saved as 5%', minus.value === '-5' && !minus.valid && /بالسالب/.test(minus.msg) && !over.valid && /أكبر قيمة مسموحة/.test(over.msg) && /اتحفظ خصم العميل/.test((await flash()).ok || '') && shown === '5', JSON.stringify({ minus, over, shown }));

  // ---- the owner sells to that customer: 950, with the discount named and the logo on the receipt
  await go('/app/erp/pos');
  await submit(`window.__t('.vat-answers button', 'لا، مش مسجّل').click()`);
  await p.eval(`document.querySelector('input[name=openingCash]').focus()`); await sleep(200); await typeKeys('٠');
  await submit(`window.__t('button', 'ابدأ البيع').click()`);
  await pick('item_0', 'خلاط');
  const full = n(await p.eval(`(${SALE}).querySelector('.sale-total strong').innerText`));
  await pick('customerId', 'عميل دايم'); await sleep(400);
  const live = await p.eval(`(() => { const f = ${SALE}; return { note: f.querySelector('.sale-fixed-discount')?.innerText || '', total: f.querySelector('.sale-total strong').innerText }; })()`);
  await check('the sale form: 1000 with no customer, and 950 as soon as the customer with 5% is chosen, with the discount named', /1000/.test(full) && /خصم ثابت/.test(live.note) && /5/.test(n(live.note)) && /950/.test(n(live.total)), JSON.stringify({ full, live }));
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const sheet = n(await p.eval(`document.querySelector('.doc-sheet')?.innerText.replace(/\\s+/g, ' ') || ''`));
  const logo = await p.eval(`(() => { const i = document.querySelector('.doc-sheet .doc-logo'); return i ? { src: i.getAttribute('src').slice(0, 22), shown: i.complete && i.naturalWidth > 0 } : null; })()`);
  await check('the receipt: the shop\'s logo and name at the top, the customer, a discount of 50 named as the customer\'s fixed 5%, total 950; still marked as an internal document', !!logo && logo.shown && sheet.includes(shop) && sheet.includes('عميل دايم') && /الخصم \(منه خصم العميل الثابت 5٪\) - 50 جنيه/.test(sheet) && /الإجمالي 950 جنيه/.test(sheet) && /وليس فاتورة ضريبية إلكترونية رسمية/.test(sheet), sheet.slice(-330));

  // ---- print and PDF: the print layout shows the document only, and the browser makes a real PDF of it
  const receipt = await p.eval(`location.pathname`);
  await p.s('Emulation.setEmulatedMedia', { media: 'print' }); await sleep(400);
  const printed = await p.eval(`(() => { const vis = (e) => !!e && getComputedStyle(e).display !== 'none' && e.offsetParent !== null; return { sheet: vis(document.querySelector('.doc-sheet')), logo: vis(document.querySelector('.doc-sheet .doc-logo')), buttons: [...document.querySelectorAll('.no-print')].some(vis), menu: vis(document.querySelector('.rail')), button: !!window.__t('button', 'اطبع أو احفظ PDF') }; })()`);
  const pdf = await p.s('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
  await p.s('Emulation.setEmulatedMedia', { media: '' });
  const bytes = Buffer.from(pdf.data, 'base64');
  await check('in print the page is the document alone (logo included; no menu, no buttons), «اطبع أو احفظ PDF» is on the page, and the browser\'s print makes a real PDF from it', printed.sheet && printed.logo && !printed.buttons && !printed.menu && printed.button && bytes.subarray(0, 5).toString('latin1') === '%PDF-' && bytes.length > 3000, JSON.stringify({ ...printed, pdfBytes: bytes.length }));

  // ---- a cashier with no right to give a discount: the customer's 5% still applies, and it is not the cashier's to change
  await signIn(acc.cashier);
  await go('/app/erp/pos');
  await pick('item_0', 'خلاط');
  await pick('customerId', 'عميل دايم'); await sleep(400);
  const c = await p.eval(`(() => { const f = ${SALE}; return { disc: !!f.elements.disc_0, total: f.querySelector('.sale-total strong').innerText }; })()`);
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const sheet2 = n(await p.eval(`document.querySelector('.doc-sheet')?.innerText.replace(/\\s+/g, ' ') || ''`));
  await check('the cashier has no discount field of their own, and the same customer still pays 950', !c.disc && /950/.test(n(c.total)) && /الإجمالي 950 جنيه/.test(sheet2) && /خصم العميل الثابت 5٪/.test(sheet2), JSON.stringify(c));
  await go('/app/customers');
  const view = await p.eval(`({ field: !!document.querySelector('table input[name=percent]'), text: document.querySelector('table tbody tr').innerText.replace(/\\s+/g, ' ') })`);
  await check('the cashier sees the customer\'s 5% but cannot change it', !view.field && /5/.test(n(view.text)), JSON.stringify(view));
  await go('/app/settings/company');
  const cl = await p.eval(`({ file: !!${LOGO}?.querySelector('input[type=file]'), img: !!${LOGO}?.querySelector('img') })`).catch(() => null);
  await check('the cashier cannot change the logo', !cl || (cl.file === false), JSON.stringify(cl));

  // ---- the books, and the first receipt is still what it was after the discount is changed
  await signIn(acc);
  await go('/app/customers');
  await p.eval(`${D}.focus()`); await sleep(200); await p.eval(`${D}.select()`); await typeKeys('10');
  await submit(`${D}.form.requestSubmit()`);
  await go(receipt);
  const old = await main();
  await go('/app/erp/reports');
  const pl = (await p.eval(`[...document.querySelectorAll('main table')[0].rows].map((r) => [...r.cells].map((c) => c.innerText.trim()).join(' = '))`)).map(n);
  await check('after the customer\'s discount becomes 10%, the earlier receipt still says 5% and 950; revenue is 1900 for the two sales', /خصم العميل الثابت 5٪/.test(old) && /الإجمالي 950 جنيه/.test(old) && pl.some((r) => r.includes('إيرادات المبيعات') && /= 1900 /.test(r)), pl.join(' | ').slice(0, 260));
} catch (e) {
  await check('the journey ran to the end', false, 'threw: ' + e.message.split('\n')[0]);
}
await b.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
