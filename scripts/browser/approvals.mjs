// Browser check of ERP phase 2, slice D: the two rights and a manager's approval of one sale,
// on a LOCAL isolated database only (lafta_acceptance_checks…):
//   PLATFORM_URL=http://localhost:<port> CHECKS_DATABASE_URL=<app role url> node scripts/browser/approvals.mjs
// A prepared ERP-only shop with a cashier. The owner takes the cashier's collecting right away
// (each right has its own box). The cashier prepares 1000 on credit with ٣٠٠ paid now, and asks.
// The owner approves from their own account. The cashier runs it once: invoice 1000, 300 in the
// till, 700 owed. A refused request keeps the draft. Then the owner gives both rights with the
// shortcut, and the cashier sells on credit alone.
// No pictures unless a check fails. It signs nobody up and deletes nothing.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';

const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');
const P = process.env.PLATFORM_URL || 'http://localhost:3420';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
if (!process.env.CHECKS_DATABASE_URL) throw new Error('CHECKS_DATABASE_URL is needed (the app role url of the checks database)');
const OUT = process.env.SHOP_OUT || './approvals-out';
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
const main = () => p.eval(`document.querySelector('main').innerText.replace(/\\s+/g, ' ')`).then(n);
/** As the cashier: 1 fridge on credit to the customer with `paid` typed as the first payment, then ask a manager. */
const ask = async (paid) => {
  await go('/app/erp/pos');
  await pick('item_0', 'تلاجة');
  await pick('customerId', 'عميل الموافقة');
  await pick('method', 'آجل'); await sleep(400);
  if (paid) { await p.eval(`(${SALE}).elements.paidNow.focus()`); await sleep(200); await typeKeys(paid); await sleep(200); }
  const box = await p.eval(`(${SALE}).querySelector('.needs-approval')?.innerText.replace(/\\s+/g, ' ') || ''`);
  await submit(`window.__t('button', 'اطلب موافقة المدير على العملية دي').click()`);
  return { box, flash: await flash() };
};
const rights = async (memberName, { credit, collect, both }) => {
  await go('/app/settings/team');
  await p.eval(`window.__t('a', ${JSON.stringify(memberName)}).click()`); await p.waitFor(`/\\/app\\/settings\\/team\\/[0-9a-f-]{36}/.test(location.pathname)`, 20000); await sleep(1200); await p.eval(HELP);
  const F = `document.querySelector('form.selling-rights')`;
  const before = await p.eval(`({ credit: ${F}.elements.credit.checked, collect: ${F}.elements.collect.checked })`);
  if (both) await p.eval(`window.__t('form.selling-rights button', 'فعّل الاتنين').click()`);
  else await p.eval(`(() => { const f = ${F}; if (f.elements.credit.checked !== ${credit}) f.elements.credit.click(); if (f.elements.collect.checked !== ${collect}) f.elements.collect.click(); })()`);
  await sleep(250);
  const ticked = await p.eval(`({ credit: ${F}.elements.credit.checked, collect: ${F}.elements.collect.checked })`);
  await submit(`window.__t('form.selling-rights button', 'احفظ الصلاحيتين').click()`);
  const after = await p.eval(`({ credit: ${F}.elements.credit.checked, collect: ${F}.elements.collect.checked })`);
  return { before, ticked, after, flash: await flash() };
};

const shop = `محل موافقات ${Math.random().toString(16).slice(2, 8)}`;
const acc = JSON.parse(execFileSync(process.execPath, [tsxCli, 'scripts/browser/check-company.ts', shop, '--cashier'], { env: { ...process.env, DATABASE_URL: process.env.CHECKS_DATABASE_URL }, encoding: 'utf8' }).trim().split('\n').at(-1));
const b = await launch({ port: 9500 + Math.floor(Math.random() * 200) });
try {
  p = await b.newPage({ width: 1280, height: 900 });
  await p.s('Emulation.setFocusEmulationEnabled', { enabled: true });
  await signIn(acc);

  // ---- the owner: stock, a shift, a customer; and the cashier's rights, each with its own box
  await go('/app/erp/items');
  await submit(`(() => { const f = document.querySelector('form.item-form'); window.__set(f.elements.name, 'تلاجة'); window.__set(f.elements.refCost, '600'); window.__set(f.elements.salePrice, '1000'); window.__set(f.elements.openingQty, '9'); f.requestSubmit(); })()`);
  await go('/app/erp/pos');
  await submit(`window.__t('.vat-answers button', 'لا، مش مسجّل').click()`);
  await p.eval(`document.querySelector('input[name=openingCash]').focus()`); await sleep(200); await typeKeys('٠');
  await submit(`window.__t('button', 'ابدأ البيع').click()`);
  await submit(`(() => { const f = ${SALE}; f.querySelector('.new-customer').open = true; window.__set(f.elements.newCustomerName, 'عميل الموافقة'); window.__set(f.elements.newCustomerPhone, '01000000005'); window.__t('button', 'ضيفه واختاره').click(); })()`);
  const r1 = await rights('كاشير الفحص', { credit: false, collect: false });
  await check('the cashier\'s page shows the two rights as two boxes (by the role: collects, does not sell on credit); taking collecting away leaves both off', r1.before.credit === false && r1.before.collect === true && r1.after.credit === false && r1.after.collect === false && /اتحفظت/.test(r1.flash.ok || ''), JSON.stringify(r1));

  // ---- the cashier prepares 1000 on credit with ٣٠٠ now, and asks
  await signIn(acc.cashier);
  const a1 = await ask('٣٠٠');
  const pos1 = await main();
  await check('the form names the two things that need a manager, and asking records nothing: no sale, the request waits under «طلباتي»', /البيع بالآجل \+ استلام الدفعة/.test(a1.box) && /اتبعت طلب الموافقة/.test(a1.flash.ok || '') && /طلباتي لموافقة المدير/.test(pos1) && /مستني موافقة المدير · العملية ماتسجّلتش/.test(pos1) && !/POS-/.test(pos1), JSON.stringify(a1.flash));
  await go('/app/erp/approvals');
  const closed = await main();
  await check('the cashier has no approvals inbox: the page says in place that it needs a right they do not hold, and shows no request', /موافقات المدير» محتاجة صلاحية مش عندك/.test(closed) && !/وافق على العملية دي/.test(closed) && !/عميل الموافقة/.test(closed), closed.slice(0, 200));

  // ---- the owner, on their own account, reads it and approves
  await signIn(acc);
  await go('/app/erp/approvals');
  const inbox = await main();
  await check('the manager\'s inbox shows who asked and exactly what: the customer, the item, 1000, 300 to take now, 700 to be owed, and both rights', /طلب من كاشير الفحص/.test(inbox) && /بيع بالآجل \+ تحصيل فلوس/.test(inbox) && /عميل الموافقة/.test(inbox) && /تلاجة × 1/.test(inbox) && /الإجمالي 1000 جنيه/.test(inbox) && /فلوس هتتاخد دلوقتي: 300 جنيه/.test(inbox) && /هيتسجّل على العميل 700 جنيه/.test(inbox), inbox.slice(0, 500));
  await submit(`window.__t('button', 'وافق على العملية دي').click()`);
  await go('/app/erp/sales');
  await check('approving posts nothing: there is still no sale', !/POS-/.test(await main()));

  // ---- the cashier runs it, once
  await signIn(acc.cashier);
  await go('/app/erp/pos');
  const ready = await main();
  await submit(`(() => { const b = window.__t('button', 'نفّذ البيع دلوقتي'); b.click(); b.click(); })()`);
  const sheet = n(await p.eval(`document.querySelector('.doc-sheet')?.innerText.replace(/\\s+/g, ' ') || ''`));
  await check('after the approval the cashier sees who approved and runs it: the receipt is a sale on credit of 1000, 300 paid at the sale, 700 left', /صاحب المحل وافق/.test(ready) && /بموافقة المدير/.test((await flash()).ok || '') && /آجل \(على حساب العميل\)/.test(sheet) && /المدفوع وقت البيع 300/.test(sheet) && /الباقي على العميل وقت البيع 700/.test(sheet), sheet.slice(-240));
  await go('/app/erp/pos');
  const after = await main();
  await check('it ran once (a double click): one sale in the list, and the request is no longer waiting', (after.match(/POS-\d{4}-\d{6}/g) || []).length === 1 && !/نفّذ البيع دلوقتي/.test(after) && !/مستني موافقة المدير/.test(after), after.slice(-300));

  // ---- a refusal keeps the draft
  const a2 = await ask('٥٠٠');
  await signIn(acc);
  await go('/app/erp/approvals');
  await p.eval(`window.__href = location.href; window.__t('button', 'ارفض').click()`); await sleep(1500); await p.eval(HELP);
  const noReason = await flash();
  await p.eval(`window.__set(document.querySelector('form input[name=note]'), 'العميل لازم يدفع نص المبلغ')`);
  await submit(`window.__t('button', 'ارفض').click()`);
  await signIn(acc.cashier);
  await go('/app/erp/pos');
  const refused = await main();
  await check('a refusal needs a reason; the cashier sees it, nothing was recorded, and the draft is still there', /اكتب سبب الرفض/.test(noReason.error || '') && /اترفض من صاحب المحل: العميل لازم يدفع نص المبلغ · مفيش حاجة اتسجّلت/.test(refused) && (refused.match(/POS-\d{4}-\d{6}/g) || []).length === 1 && /اتبعت طلب الموافقة/.test(a2.flash.ok || ''), refused.slice(-320));
  await submit(`window.__t('button', 'افتحها في الفورم علشان تعدّلها').click()`);
  const back = await p.eval(`(() => { const f = ${SALE}; return { item: f.elements.item_0.selectedOptions[0].text, customer: f.elements.customerId.selectedOptions[0].text, method: f.elements.method.value, paid: f.elements.paidNow?.value }; })()`);
  await check('opening it again fills the form with the same sale: the item, the customer, credit and the 500', back.item.includes('تلاجة') && back.customer.includes('عميل الموافقة') && back.method === 'credit' && back.paid === '500', JSON.stringify(back));

  // ---- the books after one approved sale
  await signIn(acc);
  await go('/app/erp/reports');
  const rep = await p.eval(`(() => { const tables = [...document.querySelectorAll('main table')]; const rows = (t) => [...t.rows].map((r) => [...r.cells].map((c) => c.innerText.trim()).join(' = ')); return { bs: rows(tables[1]), balanced: document.querySelector('main').innerText.includes('الميزانية متوازنة.') }; })()`);
  const bs = rep.bs.map(n);
  await check('the books hold exactly one sale: cash 300, the customer owes 700, and it balances', bs.some((r) => r.includes('الصندوق') && /= 300 /.test(r)) && bs.some((r) => r.includes('العملاء') && /= 700 /.test(r)) && rep.balanced, bs.join(' | ').slice(0, 300));

  // ---- the shortcut: both rights at once, still two separate rights
  const r2 = await rights('كاشير الفحص', { both: true });
  await check('«فعّل الاتنين» ticks both boxes, and saving gives both', r2.ticked.credit && r2.ticked.collect && r2.after.credit && r2.after.collect, JSON.stringify(r2));
  const r3 = await rights('كاشير الفحص', { credit: true, collect: false });
  await check('taking collecting back leaves selling on credit as it was', r3.after.credit === true && r3.after.collect === false, JSON.stringify(r3));
  await signIn(acc.cashier);
  await go('/app/erp/pos');
  await pick('item_0', 'تلاجة');
  await pick('customerId', 'عميل الموافقة');
  await pick('method', 'آجل'); await sleep(400);
  const own = await p.eval(`(() => { const f = ${SALE}; const b = window.__t('button', 'تأكيد البيع'); return { ask: !!f.querySelector('.needs-approval'), confirmShown: !!b && b.offsetParent !== null }; })()`);
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const sheet3 = n(await p.eval(`document.querySelector('.doc-sheet')?.innerText.replace(/\\s+/g, ' ') || ''`));
  await check('with the right to sell on credit the cashier sells on credit alone (no first payment): no approval is asked for', !own.ask && own.confirmShown && /الباقي على العميل وقت البيع 1000/.test(sheet3), JSON.stringify(own));
} catch (e) {
  await check('the journey ran to the end', false, 'threw: ' + e.message.split('\n')[0]);
}
await b.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
