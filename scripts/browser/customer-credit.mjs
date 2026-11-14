// Browser check of ERP phase 2, slice C: a customer's purchase credit, on a LOCAL isolated
// database only (lafta_acceptance_checks…):
//   PLATFORM_URL=http://localhost:<port> CHECKS_DATABASE_URL=<app role url> node scripts/browser/customer-credit.mjs
// As the owner of a prepared ERP-only shop: a customer owes 500 and pays ٦٠٠. The 100 is kept as
// purchase credit only after the customer's agreement is ticked. On a later cash sale of 100 the
// credit is suggested, not applied; ٤٠ of it is used on purpose: 60 in cash, 60 of credit left.
// No pictures unless a check fails. It signs nobody up and deletes nothing.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';

const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');
const P = process.env.PLATFORM_URL || 'http://localhost:3420';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
if (!process.env.CHECKS_DATABASE_URL) throw new Error('CHECKS_DATABASE_URL is needed (the app role url of the checks database)');
const OUT = process.env.SHOP_OUT || './customer-credit-out';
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
window.__set = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };`;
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
const COLLECT = `document.querySelector('form.collect-form')`;
const pick = (form, field, text) => p.eval(`(() => { const f = ${form}; const el = f.elements.${field}; const o = [...el.options].find((o) => o.text.includes(${JSON.stringify(text)})); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, o.value); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const ready = () => p.eval(`!(${COLLECT}).querySelector('button.primary').disabled`);

const shop = `محل رصيد ${Math.random().toString(16).slice(2, 8)}`;
const acc = JSON.parse(execFileSync(process.execPath, [tsxCli, 'scripts/browser/check-company.ts', shop, '--cashier'], { env: { ...process.env, DATABASE_URL: process.env.CHECKS_DATABASE_URL }, encoding: 'utf8' }).trim().split('\n').at(-1));
const b = await launch({ port: 9500 + Math.floor(Math.random() * 200) });
try {
  p = await b.newPage({ width: 1280, height: 900 });
  await p.s('Emulation.setFocusEmulationEnabled', { enabled: true });
  await signIn(acc);

  // ---- an item at 100, an open shift, and a customer who owes 500
  await go('/app/erp/items');
  await submit(`(() => { const f = document.querySelector('form.item-form'); window.__set(f.elements.name, 'مروحة'); window.__set(f.elements.refCost, '60'); window.__set(f.elements.salePrice, '100'); window.__set(f.elements.openingQty, '50'); f.requestSubmit(); })()`);
  await go('/app/erp/pos');
  await submit(`window.__t('.vat-answers button', 'لا، مش مسجّل').click()`);
  await p.eval(`document.querySelector('input[name=openingCash]').focus()`); await sleep(200); await typeKeys('٠');
  await submit(`window.__t('button', 'ابدأ البيع').click()`);
  await submit(`(() => { const f = ${SALE}; f.querySelector('.new-customer').open = true; window.__set(f.elements.newCustomerName, 'عميل الرصيد'); window.__set(f.elements.newCustomerPhone, '01000000004'); window.__t('button', 'ضيفه واختاره').click(); })()`);
  const noCredit = await p.eval(`!!(${SALE}).querySelector('.sale-credit')`);
  await pick(SALE, 'item_0', 'مروحة');
  await p.eval(`window.__set((${SALE}).elements.qty_0, '5')`);
  await pick(SALE, 'method', 'آجل'); await sleep(300);
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  await check('a customer with no purchase credit sees nothing about credit on the sale form; they now owe 500', !noCredit && /الباقي على العميل ٥٠٠/.test((await flash()).ok || ''), JSON.stringify(await flash()));

  // ---- paying 600 against 500: the excess needs the customer's word
  await go('/app/erp/collections');
  await p.eval(`window.__t('a.button', 'حصّل').click()`); await p.waitFor(`/customer=/.test(location.search)`, 20000); await sleep(1200); await p.eval(HELP);
  await p.eval(`(${COLLECT}).elements.amount.focus()`); await sleep(200); await typeKeys('٦٠٠');
  const box = await p.eval(`(() => { const f = ${COLLECT}; const e = f.querySelector('.excess'); return { text: e ? e.innerText.replace(/\\s+/g, ' ') : '', tick: !!f.elements.customerAgreed, checked: f.elements.customerAgreed?.checked, part: f.querySelector('tbody input').value }; })()`);
  await check('٦٠٠ against a debt of 500: the 100 excess is named, the invoice takes its 500 only, the two choices are spelled out, and the agreement is not ticked for them', /100/.test(n(box.text)) && /مش موافق/.test(box.text) && /رصيد مشتريات/.test(box.text) && box.tick && box.checked === false && box.part === '500' && !(await ready()), JSON.stringify(box));
  // not agreed: only the amount owed can be recorded
  // The button is off. A form sent anyway (by code) reaches the server, which refuses it: no receipt, no credit.
  await submit(`(${COLLECT}).requestSubmit()`);
  const refused = await flash();
  const none = n(await p.eval(`document.querySelector('main').innerText.replace(/\\s+/g, ' ')`));
  await check('without the agreement the button is off, and a form sent anyway is refused by the server: no receipt and no credit, and the 600 is still on the form', !!refused.error && !refused.ok && !/REC-/.test(none) && !/عملاء ليهم رصيد مشتريات/.test(none) && (await p.eval(`(${COLLECT}).elements.amount.value`)) === '600' && !(await ready()), JSON.stringify(refused));
  await p.eval(`(${COLLECT}).elements.customerAgreed.click()`); await sleep(200);
  const agreed = await ready();
  await p.eval(`(${COLLECT}).elements.amount.focus()`); await sleep(200); await p.eval(`(${COLLECT}).elements.amount.select()`); await typeKeys('٦٥٠');
  const reset = await p.eval(`(${COLLECT}).elements.customerAgreed.checked`);
  await p.eval(`(${COLLECT}).elements.amount.select()`); await typeKeys('٦٠٠');
  await check('ticking the agreement enables the receipt; changing the amount withdraws an agreement given for another amount', agreed && reset === false && !(await ready()), JSON.stringify({ agreed, reset }));
  await p.eval(`(${COLLECT}).elements.customerAgreed.click()`); await sleep(200);
  await submit(`(() => { const b = window.__t('button', 'تأكيد التحصيل'); b.click(); b.click(); })()`);
  const sheet = n(await p.eval(`document.querySelector('.doc-sheet')?.innerText.replace(/\\s+/g, ' ') || ''`));
  await check('the receipt: 600 received, 500 settled the invoice, 100 is the customer\'s purchase credit, with the words they agreed to', /المبلغ المستلم 600 جنيه/.test(sheet) && /اتسدّد بيه فواتير 500 جنيه/.test(sheet) && /رصيد مشتريات للعميل 100 جنيه/.test(sheet) && /العميل وافق إن الزيادة تفضل رصيد مشتريات/.test(sheet) && /رصيد مشتريات/.test((await flash()).ok || ''), sheet.slice(-330));
  await go('/app/erp/collections');
  const page = n(await p.eval(`document.querySelector('main').innerText.replace(/\\s+/g, ' ')`));
  await check('collections: nobody owes anything, one receipt of 600, and the customer is listed with 100 of purchase credit (not income)', /مفيش عميل عليه فلوس/.test(page) && /عملاء ليهم رصيد مشتريات/.test(page) && /عميل الرصيد · 100 جنيه/.test(page) && (page.match(/REC-/g) || []).length === 1, page.slice(0, 300));

  // ---- a later sale: the credit is suggested, never applied by itself
  await go('/app/erp/pos');
  await pick(SALE, 'item_0', 'مروحة');
  const before = await p.eval(`!!(${SALE}).querySelector('.sale-credit')`);
  await pick(SALE, 'customerId', 'عميل الرصيد'); await sleep(400);
  const offer = await p.eval(`(() => { const f = ${SALE}; const c = f.querySelector('.sale-credit'); return { text: c ? c.innerText.replace(/\\s+/g, ' ') : '', value: f.elements.useCredit?.value, button: !!window.__t('.sale-credit button', 'المقترح') }; })()`);
  await check('choosing the customer shows their 100 of purchase credit and a suggestion; the field is empty: nothing is applied until someone asks', !before && /للعميل رصيد مشتريات 100 جنيه/.test(n(offer.text)) && offer.value === '' && offer.button, JSON.stringify(offer));
  await p.eval(`(${SALE}).elements.useCredit.focus()`); await sleep(200); await typeKeys('٤٠');
  const preview = n(await p.eval(`(${SALE}).querySelector('.sale-credit .sale-owed')?.innerText.replace(/\\s+/g, ' ') || ''`));
  await check('typing ٤٠: 40 will come from the credit, 60 is due from the customer now, 60 of credit will be left', /هيتخصم من الرصيد 40 جنيه/.test(preview) && /المطلوب من العميل دلوقتي 60 جنيه/.test(preview) && /هيفضل له رصيد 60 جنيه/.test(preview), preview);
  // wrong amounts
  const CR = `(${SALE}).elements.useCredit`;
  const st = () => p.eval(`(() => { const e = ${CR}; return { value: e.value, valid: e.validity.valid, msg: e.validationMessage }; })()`);
  await p.eval(`${CR}.select()`); await typeKeys('-40');
  const minus = await st();
  await p.eval(`${CR}.select()`); await typeKeys('150');
  const tooMuch = await st();
  await p.eval(`window.__href = location.href; window.__t('button', 'تأكيد البيع').click()`); await sleep(1300);
  const stayed = await p.eval(`location.href === window.__href`);
  await check('«-40» stays «-40» and is refused; 150 against 100 of credit is refused on the field; no sale is recorded from either', minus.value === '-40' && !minus.valid && /بالسالب/.test(minus.msg) && tooMuch.value === '150' && !tooMuch.valid && /أكبر قيمة مسموحة/.test(tooMuch.msg) && stayed, JSON.stringify({ minus, tooMuch, stayed }));
  await p.eval(`${CR}.select()`); await typeKeys('٤٠');
  await submit(`(() => { const b = window.__t('button', 'تأكيد البيع'); b.click(); b.click(); })()`);
  const said = n((await flash()).ok || '');
  const rec = n(await p.eval(`document.querySelector('.doc-sheet')?.innerText.replace(/\\s+/g, ' ') || ''`));
  await check('the sale of 100: 40 from the customer\'s purchase credit, 60 paid in cash, 60 of credit left; it is a paid sale, not a debt', /اتخصم 40 جنيه من رصيد مشتريات العميل \(فاضل له 60 جنيه\)/.test(said) && /من رصيد مشتريات العميل - 40 جنيه/.test(rec) && /المدفوع كاش 60 جنيه/.test(rec) && !(await p.eval(`!!document.querySelector('.card.debt')`)), rec.slice(-260));

  // ---- the books
  await go('/app/erp/reports');
  const rep = await p.eval(`(() => { const tables = [...document.querySelectorAll('main table')]; const rows = (t) => [...t.rows].map((r) => [...r.cells].map((c) => c.innerText.trim()).join(' = ')); return { pl: rows(tables[0]), bs: rows(tables[1]), balanced: document.querySelector('main').innerText.includes('الميزانية متوازنة.') }; })()`);
  const pl = rep.pl.map(n), bs = rep.bs.map(n);
  const has = (rs, name, re) => rs.some((r) => r.includes(name) && re.test(r));
  await check('the books: revenue 600 (the two sales; the excess was never income), cash 660, nobody owes, the shop owes the customer 60 in purchases, and it balances', has(pl, 'إيرادات المبيعات', /= 600 /) && has(bs, 'الصندوق', /= 660 /) && !bs.some((r) => r.includes('1201')) && has(bs, 'رصيد مشتريات للعملاء', /= 60 /) && rep.balanced, [...pl, ...bs].join(' | ').slice(0, 420));
  await go('/app/erp/pos');
  const shift = n(await p.eval(`document.querySelector('main').innerText`));
  await check('the shift: 40 came from customers\' credit, and the drawer should hold 660 (600 collected + 60 cash)', /من رصيد العملاء 40 جنيه/.test(shift) && /المفروض في الدرج: 660 جنيه/.test(shift), shift.match(/عملية[^\n]*/)?.[0] || '');
  // another customer's sale never sees this credit
  await pick(SALE, 'customerId', 'من غير عميل'); await sleep(300);
  await check('a sale with no customer shows no credit at all', !(await p.eval(`!!(${SALE}).querySelector('.sale-credit')`)));

  // ---- the cashier (collects by the role) may use the rest; the suggestion fills it
  await signIn(acc.cashier);
  await go('/app/erp/pos');
  await pick(SALE, 'item_0', 'مروحة');
  await pick(SALE, 'customerId', 'عميل الرصيد'); await sleep(400);
  await p.eval(`window.__t('.sale-credit button', 'المقترح').click()`); await sleep(300);
  const filled = await p.eval(`(${SALE}).elements.useCredit.value`);
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const rec2 = n(await p.eval(`document.querySelector('.doc-sheet')?.innerText.replace(/\\s+/g, ' ') || ''`));
  await check('the cashier uses the suggested 60: the sale of 100 takes 60 from the credit and 40 in cash, and no credit is left', filled === '60' && /من رصيد مشتريات العميل - 60 جنيه/.test(rec2) && /المدفوع كاش 40 جنيه/.test(rec2) && /فاضل له 0 جنيه/.test(n((await flash()).ok || '')), rec2.slice(-220));
  await go('/app/erp/pos');
  await pick(SALE, 'customerId', 'عميل الرصيد'); await sleep(400);
  await check('once it is used up the sale form says nothing about credit for that customer', !(await p.eval(`!!(${SALE}).querySelector('.sale-credit')`)));
} catch (e) {
  await check('the journey ran to the end', false, 'threw: ' + e.message.split('\n')[0]);
}
await b.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
