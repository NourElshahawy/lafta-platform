// Browser check of ERP phase 2, slice A: a cashier sale on credit with a first payment, on a
// LOCAL isolated database only (lafta_acceptance_checks…):
//   PLATFORM_URL=http://localhost:<port> CHECKS_DATABASE_URL=<app role url> node scripts/browser/credit-sale.mjs
// It prepares one ERP-only shop with a cashier (scripts/browser/check-company.ts), then, as the
// owner: an item at 1000 bought at 600, a sale of one on credit with ٣٠٠ paid now. As the cashier
// (no right to sell on credit): the choice is not offered, and the cash sale works as before.
// No pictures unless a check fails. It signs nobody up and deletes nothing.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';

const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');
const P = process.env.PLATFORM_URL || 'http://localhost:3420';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
if (!process.env.CHECKS_DATABASE_URL) throw new Error('CHECKS_DATABASE_URL is needed (the app role url of the checks database)');
const OUT = process.env.SHOP_OUT || './credit-sale-out';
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
const pick = (field, text) => p.eval(`(() => { const f = ${SALE}; const el = f.elements.${field}; const o = [...el.options].find((o) => o.text.includes(${JSON.stringify(text)})); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, o.value); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);

const shop = `محل آجل ${Math.random().toString(16).slice(2, 8)}`;
const acc = JSON.parse(execFileSync(process.execPath, [tsxCli, 'scripts/browser/check-company.ts', shop, '--cashier'], { env: { ...process.env, DATABASE_URL: process.env.CHECKS_DATABASE_URL }, encoding: 'utf8' }).trim().split('\n').at(-1));
const b = await launch({ port: 9500 + Math.floor(Math.random() * 200) });
try {
  p = await b.newPage({ width: 1280, height: 900 });
  await p.s('Emulation.setFocusEmulationEnabled', { enabled: true });
  await signIn(acc);

  // ---- an item worth selling on credit, and a customer
  await go('/app/erp/items');
  await submit(`(() => { const f = document.querySelector('form.item-form'); window.__set(f.elements.name, 'تلاجة'); window.__set(f.elements.refCost, '600'); window.__set(f.elements.salePrice, '1000'); window.__set(f.elements.openingQty, '5'); f.requestSubmit(); })()`);
  await check('the item is added: sold at 1000, bought at 600, 5 on hand', (await flash()).ok === 'اتضاف الصنف.', JSON.stringify(await flash()));

  await go('/app/erp/pos');
  await submit(`window.__t('.vat-answers button', 'لا، مش مسجّل').click()`);
  await p.eval(`document.querySelector('input[name=openingCash]').focus()`); await sleep(200); await typeKeys('٠');
  await submit(`window.__t('button', 'ابدأ البيع').click()`);

  // ---- the plain sale form is as light as before; credit shows its fields only when chosen
  const light = await p.eval(`(() => { const f = ${SALE}; return { methods: [...f.elements.method.options].map((o) => o.value), paid: !!f.elements.paidNow, due: !!f.elements.dueDate }; })()`);
  await check('the owner is offered cash, card and credit; with cash chosen there is no first payment or due date on the form', light.methods.join() === 'cash,card,credit' && !light.paid && !light.due, JSON.stringify(light));
  await pick('item_0', 'تلاجة');
  await pick('method', 'آجل');
  await sleep(300);
  const shown = await p.eval(`(() => { const f = ${SALE}; return { paid: !!f.elements.paidNow, due: !!f.elements.dueDate, owed: f.querySelector('.sale-owed')?.innerText.replace(/\\s+/g, ' ') }; })()`);
  await check('choosing credit shows «المدفوع دلوقتي», the optional due date, and the amount left on the customer (1000 before any payment)', shown.paid && shown.due && /1000/.test(n(shown.owed || '')), JSON.stringify(shown));

  // ---- credit needs a customer: refused in Arabic, and the basket and the terms come back
  await p.eval(`(${SALE}).elements.paidNow.focus()`); await sleep(200); await typeKeys('٣٠٠');
  const typed = await p.eval(`(() => { const f = ${SALE}; return { paid: f.elements.paidNow.value, owed: f.querySelector('.sale-owed').innerText.replace(/\\s+/g, ' ') }; })()`);
  await check('٣٠٠ typed in Arabic digits is 300 paid now, and the form shows 700 left on the customer before confirming', typed.paid === '300' && /300/.test(n(typed.owed)) && /700/.test(n(typed.owed)), JSON.stringify(typed));
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const noCustomer = await p.eval(`(() => { const f = ${SALE}; return { error: new URL(location.href).searchParams.get('error'), item: f.elements.item_0.selectedOptions[0].text, method: f.elements.method.value, paid: f.elements.paidNow?.value }; })()`);
  await check('a sale on credit with no customer is refused with a clear message; the item, «آجل» and the 300 are still on the form', /عميل معروف/.test(noCustomer.error || '') && noCustomer.item.includes('تلاجة') && noCustomer.method === 'credit' && noCustomer.paid === '300', JSON.stringify(noCustomer));

  // ---- wrong amounts in the first payment
  await submit(`(() => { const f = ${SALE}; f.querySelector('.new-customer').open = true; window.__set(f.elements.newCustomerName, 'عميل الآجل'); window.__set(f.elements.newCustomerPhone, '01000000002'); window.__t('button', 'ضيفه واختاره').click(); })()`);
  await pick('method', 'آجل'); await sleep(300);
  const PAID = `(${SALE}).elements.paidNow`;
  const st = () => p.eval(`(() => { const e = ${PAID}; return { value: e.value, valid: e.validity.valid, msg: e.validationMessage }; })()`);
  await p.eval(`${PAID}.focus()`); await sleep(200); await p.eval(`${PAID}.select()`); await typeKeys('-2');
  const minus = await st();
  await p.eval(`${PAID}.select()`); await typeKeys('12.3.4');
  const twoPoints = await st();
  await p.eval(`${PAID}.select()`); await typeKeys('12abc');
  const letters = await st();
  await p.eval(`window.__href = location.href; window.__t('button', 'تأكيد البيع').click()`); await sleep(1500);
  const stayed = await p.eval(`location.href === window.__href`);
  await check('«-2», «12.3.4» and «12abc» in the first payment stay as typed, are refused in Arabic, and no sale is recorded', minus.value === '-2' && !minus.valid && /بالسالب/.test(minus.msg) && twoPoints.value === '12.3.4' && !twoPoints.valid && letters.value === '12abc' && !letters.valid && /مش رقم صحيح/.test(letters.msg) && stayed, JSON.stringify({ minus, twoPoints, letters, stayed }));
  await p.eval(`${PAID}.select()`); await typeKeys('1000');
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  await check('a first payment that covers the whole sale is refused: that is a cash sale, not credit', /بيغطي البيعة كلها/.test((await flash()).error || ''), JSON.stringify(await flash()));

  // ---- the sale: 1000 on credit, 300 paid now (a double click sells once)
  await pick('method', 'آجل'); await sleep(300);
  await p.eval(`${PAID}.focus()`); await sleep(200); await p.eval(`${PAID}.select()`); await typeKeys('٣٠٠');
  await submit(`(() => { const b = window.__t('button', 'تأكيد البيع'); b.click(); b.click(); })()`);
  const said = (await flash()).ok || '';
  const sheet = n(await p.eval(`document.querySelector('.doc-sheet').innerText.replace(/\\s+/g, ' ')`));
  const debt = n(await p.eval(`document.querySelector('.card.debt')?.innerText.replace(/\\s+/g, ' ') || ''`));
  await check('the receipt: a sale on credit of 1000 to the named customer, 300 paid at the sale, 700 left; it is not shown as a paid cash sale', /آجل/.test(said) && /700/.test(n(said)) && /آجل \(على حساب العميل\)/.test(sheet) && sheet.includes('عميل الآجل') && /المدفوع وقت البيع 300/.test(sheet) && /الباقي على العميل وقت البيع 700/.test(sheet) && /من غير ميعاد محدد/.test(sheet), sheet.slice(-260));
  await check('under the receipt: the invoice of the debt, 300 collected so far, 700 still owed, and the sale can be returned from here', /INV-/.test(debt) && /فلوس اتقبضت \(كاش، كارت، تحويل\) 300/.test(debt) && /الباقي على العميل 700/.test(debt) && (await p.eval(`!!window.__t('a', 'اعمل مرتجع')`)), debt);
  await check('the document still says it is internal, not an official tax e-invoice', /وليس فاتورة ضريبية إلكترونية رسمية/.test(sheet));

  // ---- the books
  await go('/app/erp/sales');
  const rows = await p.eval(`[...document.querySelectorAll('.ws-main > .table-wrap tbody tr')].map((r) => r.innerText.replace(/\\s+/g, ' '))`);
  await check('«المبيعات» lists the sale once, as credit: 300 received, 700 left', rows.length === 1 && /آجل · اتقبض 300 جنيه · باقي 700 جنيه/.test(n(rows[0])), rows.join(' || '));
  await go('/app/erp/treasury');
  const cash = n(await p.eval(`[...document.querySelectorAll('.stat')].find((e) => e.innerText.includes('رصيد الخزنة'))?.querySelector('.value')?.innerText || ''`));
  await check('the treasury holds the 300 received, not the 1000 sold', /^300 /.test(cash), cash);
  await go('/app/erp/reports');
  const rep = await p.eval(`(() => { const tables = [...document.querySelectorAll('main table')]; const rows = (t) => [...t.rows].map((r) => [...r.cells].map((c) => c.innerText.trim()).join(' = ')); return { pl: rows(tables[0]), bs: rows(tables[1]), balanced: document.querySelector('main').innerText.includes('الميزانية متوازنة.'), tb: rows(tables[tables.length - 1]), ar: document.querySelector('main').innerText }; })()`);
  const pl = rep.pl.map(n), bs = rep.bs.map(n), tb = rep.tb.map(n);
  const has = (rs, name, re) => rs.some((r) => r.includes(name) && re.test(r));
  await check('income statement: revenue 1000 once, cost 600, profit 400', has(pl, 'إيرادات المبيعات', /= 1000 /) && has(pl, 'تكلفة البضاعة المباعة', /= 600 /) && has(pl, 'صافي الربح', /= 400 /), pl.join(' | '));
  await check('balance sheet: cash 300, the customer owes 700, stock 2400 (4 left), and it balances', has(bs, 'الصندوق', /= 300 /) && has(bs, 'العملاء', /= 700 /) && has(bs, 'المخزون', /= 2400 /) && rep.balanced, bs.join(' | '));
  await check('trial balance: «العملاء» was debited 1000 by the sale and credited 300 by the payment', tb.some((r) => r.includes('1201') && /= 1000 جنيه = 300 جنيه/.test(r)), tb.filter((r) => /1201|1101|4102/.test(r)).join(' | '));
  await check('the debts list shows the customer with 700', /عميل الآجل/.test(rep.ar) && /700/.test(n(rep.ar.split('ليك عند العملاء')[1] || '')));
  await go('/app/erp/pos');
  const shift = n(await p.eval(`document.querySelector('main').innerText`));
  await check('the open shift: 1000 sold on credit, 300 of it collected, and the drawer should hold 300', /آجل 1000 جنيه · تحصيل من عملاء في الوردية 300 جنيه/.test(shift) && /المفروض في الدرج: 300 جنيه/.test(shift), shift.match(/عملية[^\n]*/)?.[0] || '');

  // ---- a cashier with no right to sell on credit
  await signIn(acc.cashier);
  await go('/app/erp/pos');
  const c = await p.eval(`(() => { const f = ${SALE}; return f ? { methods: [...f.elements.method.options].map((o) => o.value + ':' + o.text), paid: !!f.elements.paidNow, ask: !!f.querySelector('.needs-approval') } : null; })()`);
  await check('the cashier sees the same open shift; credit is offered only as «محتاج موافقة مدير», and the plain form asks for no approval', !!c && c.methods.length === 3 && /credit:آجل \(محتاج موافقة مدير\)/.test(c.methods[2]) && !c.paid && !c.ask, JSON.stringify(c));
  await pick('item_0', 'تلاجة');
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const cashSheet = n(await p.eval(`document.querySelector('.doc-sheet')?.innerText.replace(/\\s+/g, ' ') || ''`));
  await check('the cashier\'s ordinary cash sale goes through as before: 1000 paid in cash, no debt', !(await flash()).error && /طريقة الدفع كاش/.test(cashSheet) && !/الباقي على العميل/.test(cashSheet) && !(await p.eval(`!!document.querySelector('.card.debt')`)), cashSheet.slice(0, 160));
  // Choosing credit: the form's own «تأكيد البيع» gives way to «اطلب موافقة المدير».
  await go('/app/erp/pos');
  await pick('item_0', 'تلاجة');
  await pick('customerId', 'عميل الآجل');
  await pick('method', 'آجل'); await sleep(400);
  const gate = await p.eval(`(() => { const f = ${SALE}; const b = window.__t('button', 'تأكيد البيع'); return { ask: f.querySelector('.needs-approval')?.innerText.replace(/\\s+/g, ' ') || '', confirmShown: !!b && b.offsetParent !== null }; })()`);
  await check('choosing credit without the right: the form says a manager must approve, offers the request, and hides «تأكيد البيع»', /محتاجة موافقة مدير/.test(gate.ask) && /البيع بالآجل/.test(gate.ask) && !gate.confirmShown, JSON.stringify(gate));
  // A forged form: the hidden «تأكيد البيع» is pressed anyway. The server refuses and records nothing.
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  await check('a forged «credit» sale from the cashier is refused by the server in Arabic, and the basket is kept', /مالكش صلاحية البيع بالآجل/.test((await flash()).error || '') && (await p.eval(`(${SALE}).elements.item_0.selectedOptions[0].text`)).includes('تلاجة'), JSON.stringify(await flash()));
} catch (e) {
  await check('the journey ran to the end', false, 'threw: ' + e.message.split('\n')[0]);
}
await b.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
