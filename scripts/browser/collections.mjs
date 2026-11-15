// Browser check of ERP phase 2, slice B: collecting from a customer, split over their invoices,
// on a LOCAL isolated database only (lafta_acceptance_checks…):
//   PLATFORM_URL=http://localhost:<port> CHECKS_DATABASE_URL=<app role url> node scripts/browser/collections.mjs
// As the owner of a prepared ERP-only shop: two sales on credit to one customer (500 with no due
// date, 700 due later), then one payment of ٨٠٠ split as suggested, then the rest with a split
// changed by hand. No pictures unless a check fails. It signs nobody up and deletes nothing.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';

const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');
const P = process.env.PLATFORM_URL || 'http://localhost:3420';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
if (!process.env.CHECKS_DATABASE_URL) throw new Error('CHECKS_DATABASE_URL is needed (the app role url of the checks database)');
const OUT = process.env.SHOP_OUT || './collections-out';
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
const pick = (form, field, text) => p.eval(`(() => { const f = ${form}; const el = f.elements.${field}; const o = [...el.options].find((o) => o.text.includes(${JSON.stringify(text)})); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, o.value); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
/** One sale on credit of `qty` units (100 each) to the customer, with nothing paid now. */
const creditSale = async (qty, dueDate) => {
  await go('/app/erp/pos');
  await pick(SALE, 'item_0', 'كرسي');
  await p.eval(`window.__set((${SALE}).elements.qty_0, '${qty}')`);
  await pick(SALE, 'customerId', 'عميل التحصيل');
  await pick(SALE, 'method', 'آجل'); await sleep(300);
  if (dueDate) await p.eval(`window.__set((${SALE}).elements.dueDate, '${dueDate}')`);
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  return flash();
};
const COLLECT = `document.querySelector('form.collect-form')`;
const form = () => p.eval(`(() => { const f = ${COLLECT}; const rows = [...f.querySelectorAll('tbody tr')].map((r) => ({ inv: r.cells[0].innerText.trim().split(/\\s+/)[0], due: r.cells[3].innerText, part: r.querySelector('input').value, left: r.cells[5].innerText })); return { amount: f.elements.amount.value, rows, sum: f.querySelector('.collect-sum').innerText.replace(/\\s+/g, ' '), ready: !f.querySelector('button.primary').disabled, ok: f.querySelector('.collect-sum').classList.contains('ok') }; })()`);

const shop = `محل تحصيل ${Math.random().toString(16).slice(2, 8)}`;
const acc = JSON.parse(execFileSync(process.execPath, [tsxCli, 'scripts/browser/check-company.ts', shop, '--cashier'], { env: { ...process.env, DATABASE_URL: process.env.CHECKS_DATABASE_URL }, encoding: 'utf8' }).trim().split('\n').at(-1));
const b = await launch({ port: 9500 + Math.floor(Math.random() * 200) });
try {
  p = await b.newPage({ width: 1280, height: 900 });
  await p.s('Emulation.setFocusEmulationEnabled', { enabled: true });
  await signIn(acc);

  // ---- an item at 100, a customer, an open shift, and two debts
  await go('/app/erp/items');
  await submit(`(() => { const f = document.querySelector('form.item-form'); window.__set(f.elements.name, 'كرسي'); window.__set(f.elements.refCost, '60'); window.__set(f.elements.salePrice, '100'); window.__set(f.elements.openingQty, '50'); f.requestSubmit(); })()`);
  await go('/app/erp/pos');
  await submit(`window.__t('.vat-answers button', 'لا، مش مسجّل').click()`);
  await p.eval(`document.querySelector('input[name=openingCash]').focus()`); await sleep(200); await typeKeys('٠');
  await submit(`window.__t('button', 'ابدأ البيع').click()`);
  await submit(`(() => { const f = ${SALE}; f.querySelector('.new-customer').open = true; window.__set(f.elements.newCustomerName, 'عميل التحصيل'); window.__set(f.elements.newCustomerPhone, '01000000003'); window.__t('button', 'ضيفه واختاره').click(); })()`);
  const s1 = await creditSale(5, null);            // 500, no due date
  const s2 = await creditSale(7, '2099-01-10');    // 700, due later
  await check('two sales on credit are recorded for the customer: 500 with no due date and 700 due on 2099-01-10', /آجل/.test(s1.ok || '') && /آجل/.test(s2.ok || '') && !s1.error && !s2.error, JSON.stringify([s1, s2]));

  // ---- the collections page
  await go('/app');
  const menu = await p.eval(`[...document.querySelectorAll('.rail a')].map((a) => a.getAttribute('href'))`);
  await go('/app/erp/collections');
  const list = n(await p.eval(`document.querySelector('main').innerText.replace(/\\s+/g, ' ')`));
  await check('«التحصيل من العملاء» is reachable, and lists the customer with 1200 owed in 2 invoices', /عميل التحصيل/.test(list) && /الإجمالي 1200 جنيه/.test(list) && (menu.includes('/app/erp/collections') || !!(await p.eval(`!!document.querySelector('a[href="/app/erp/collections"]')`))), list.slice(0, 220));
  await p.eval(`window.__t('a.button', 'حصّل').click()`); await p.waitFor(`/customer=/.test(location.search)`, 20000); await sleep(1200); await p.eval(HELP);
  const start = await form();
  await check('the customer\'s invoices are listed in the suggested order: the one with no due date (counted from its issue date) before the one due in 2099', start.rows.length === 2 && /500/.test(n(start.rows[0].due)) && /700/.test(n(start.rows[1].due)) && !start.ready, JSON.stringify(start.rows));

  // ---- typing the amount fills the suggestion
  await p.eval(`(${COLLECT}).elements.amount.focus()`); await sleep(200); await typeKeys('٨٠٠');
  const sug = await form();
  await check('typing ٨٠٠ suggests 500 on the first invoice and 300 on the second, shows 400 left, and the split adds up', sug.amount === '800' && sug.rows[0].part === '500' && sug.rows[1].part === '300' && /400/.test(n(sug.rows[1].left)) && sug.ready && sug.ok && /التوزيع مظبوط/.test(sug.sum), JSON.stringify(sug));

  // ---- changing the split by hand, wrong numbers, and going back to the suggestion
  const part = (i) => `(${COLLECT}).querySelectorAll('tbody input')[${i}]`;
  await p.eval(`${part(0)}.focus()`); await sleep(200); await p.eval(`${part(0)}.select()`); await typeKeys('٤٠٠');
  const short = await form();
  await check('lowering one part to 400 leaves 100 unassigned: the page says so and «تأكيد التحصيل» is off', short.rows[0].part === '400' && /لسه ماتوزّعش 100/.test(n(short.sum)) && !short.ready, short.sum);
  await p.eval(`${part(0)}.select()`); await typeKeys('٦٠٠');
  const tooMuch = await form();
  const tooMuchField = await p.eval(`(() => { const e = ${part(0)}; return { valid: e.validity.valid, msg: e.validationMessage }; })()`);
  await check('putting 600 on an invoice that is owed 500 is refused: «أكتر من الباقي», an Arabic message on the field, and the button stays off', /أكتر من الباقي/.test(tooMuch.rows[0].left) && !tooMuch.ready && !tooMuchField.valid && /أكبر قيمة مسموحة/.test(tooMuchField.msg), JSON.stringify({ left: tooMuch.rows[0].left, tooMuchField }));
  await p.eval(`${part(0)}.select()`); await typeKeys('-5');
  const minus = await p.eval(`(() => { const e = ${part(0)}; return { value: e.value, valid: e.validity.valid, msg: e.validationMessage }; })()`);
  await check('«-5» in a part stays «-5» and is refused in Arabic (never 5)', minus.value === '-5' && !minus.valid && /بالسالب/.test(minus.msg) && !(await form()).ready, JSON.stringify(minus));
  await p.eval(`window.__t('button', 'رجّع الاقتراح').click()`); await sleep(300);
  const back = await form();
  await check('«رجّع الاقتراح» restores 500 and 300', back.rows[0].part === '500' && back.rows[1].part === '300' && back.ready, JSON.stringify(back.rows));

  // ---- more than everything owed is not taken
  await p.eval(`(${COLLECT}).elements.amount.focus()`); await sleep(200); await p.eval(`(${COLLECT}).elements.amount.select()`); await typeKeys('1500');
  const excess = await p.eval(`(() => { const f = document.querySelector('form.collect-form'); const e = f.querySelector('.excess'); return { warn: e ? e.innerText.replace(/\s+/g, ' ') : '', ticked: f.elements.customerAgreed?.checked, parts: [...f.querySelectorAll('tbody input')].map((i) => i.value), ready: !f.querySelector('button.primary').disabled }; })()`);
  await check('1500 against a debt of 1200: the 300 excess is named and put on no invoice (they take 500 and 700), and with no agreement ticked the receipt cannot be confirmed', /300/.test(n(excess.warn)) && /الزيادة مابتتسجّلش على أي فاتورة/.test(excess.warn) && excess.ticked === false && excess.parts.join() === '500,700' && !excess.ready, JSON.stringify(excess));
  await p.eval(`(${COLLECT}).elements.amount.select()`); await typeKeys('٨٠٠');

  // ---- confirm (a double click records once)
  await submit(`(() => { const b = window.__t('button', 'تأكيد التحصيل'); b.click(); b.click(); })()`);
  const said = (await flash()).ok || '';
  const sheet = n(await p.eval(`document.querySelector('.doc-sheet')?.innerText.replace(/\\s+/g, ' ') || ''`));
  await check('the collection receipt: REC number, the customer, 800 received in cash, 500 on one invoice (now settled) and 300 on the other (400 left)', /REC-/.test(said) && /إيصال تحصيل/.test(sheet) && sheet.includes('عميل التحصيل') && /المبلغ المستلم 800 جنيه/.test(sheet) && /500 جنيه 500 جنيه 500 جنيه اتسدّدت/.test(sheet) && /700 جنيه 300 جنيه 300 جنيه 400 جنيه/.test(sheet) && /كاش/.test(sheet), sheet.slice(0, 420));
  await go('/app/erp/collections');
  const after = n(await p.eval(`document.querySelector('main').innerText.replace(/\\s+/g, ' ')`));
  await check('after it: the customer owes 400 in 1 invoice, and exactly one receipt of 800 is listed', /الإجمالي 400 جنيه/.test(after) && (after.match(/REC-/g) || []).length === 1 && /800 جنيه/.test(after), after.slice(0, 260));

  // ---- the books
  await go('/app/erp/reports');
  const rep = await p.eval(`(() => { const tables = [...document.querySelectorAll('main table')]; const rows = (t) => [...t.rows].map((r) => [...r.cells].map((c) => c.innerText.trim()).join(' = ')); return { pl: rows(tables[0]), bs: rows(tables[1]), balanced: document.querySelector('main').innerText.includes('الميزانية متوازنة.'), tb: rows(tables[tables.length - 1]) }; })()`);
  const pl = rep.pl.map(n), bs = rep.bs.map(n), tb = rep.tb.map(n);
  const has = (rs, name, re) => rs.some((r) => r.includes(name) && re.test(r));
  await check('the books: revenue is still 1200 (collecting is not income), cash 800, the customer owes 400, and the balance sheet balances', has(pl, 'إيرادات المبيعات', /= 1200 /) && has(bs, 'الصندوق', /= 800 /) && has(bs, 'العملاء', /= 400 /) && rep.balanced && tb.some((r) => r.includes('1201') && /= 1200 جنيه = 800 جنيه/.test(r)), [...pl, ...bs].join(' | ').slice(0, 400));
  await go('/app/erp/pos');
  const shift = n(await p.eval(`document.querySelector('main').innerText`));
  await check('the cash went into the open shift\'s drawer: it should hold 800', /المفروض في الدرج: 800 جنيه/.test(shift), shift.match(/المفروض في الدرج[^\n]*/)?.[0] || '');
  await go('/app/erp/sales');
  const rows = (await p.eval(`[...document.querySelectorAll('.ws-main > .table-wrap tbody tr')].map((r) => r.innerText.replace(/\\s+/g, ' '))`)).map(n);
  await check('«المبيعات»: the 500 sale is settled with money, the 700 sale shows 300 received and 400 left', rows.some((r) => /500 جنيه آجل · اتسدّدت/.test(r)) && rows.some((r) => /آجل · اتقبض 300 جنيه · باقي 400 جنيه/.test(r)), rows.join(' || '));

  // ---- the cashier collects the rest (the role collects; it does not sell on credit)
  await signIn(acc.cashier);
  await go('/app/erp/collections');
  await p.eval(`window.__t('a.button', 'حصّل').click()`); await p.waitFor(`/customer=/.test(location.search)`, 20000); await sleep(1200); await p.eval(HELP);
  await p.eval(`(${COLLECT}).elements.amount.focus()`); await sleep(200); await typeKeys('400');
  await pick(COLLECT, 'method', 'تحويل');
  await submit(`window.__t('button', 'تأكيد التحصيل').click()`);
  const sheet2 = n(await p.eval(`document.querySelector('.doc-sheet')?.innerText.replace(/\\s+/g, ' ') || ''`));
  await check('the cashier collects the last 400 by transfer: a second receipt in their name, and the invoice is settled', /REC-/.test((await flash()).ok || '') && /كاشير الفحص/.test(sheet2) && /تحويل/.test(sheet2) && /اتسدّدت/.test(sheet2), sheet2.slice(0, 300));
  await go('/app/erp/collections');
  const done = await p.eval(`document.querySelector('main').innerText.replace(/\\s+/g, ' ')`);
  await check('nobody owes anything now, and the page says so', /مفيش عميل عليه فلوس دلوقتي/.test(done) && (done.match(/REC-/g) || []).length === 2);
} catch (e) {
  await check('the journey ran to the end', false, 'threw: ' + e.message.split('\n')[0]);
}
await b.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
