// Browser check of ERP phase 2, slice E: a return of a sale that is still owed, on a LOCAL
// isolated database only (lafta_acceptance_checks…):
//   PLATFORM_URL=http://localhost:<port> CHECKS_DATABASE_URL=<app role url> CHECKS_OWNER_DATABASE_URL=<owner role url> node scripts/browser/returns-credit.mjs
// A prepared ERP-only shop whose return policy is switched on by a fixture marked as such
// (scripts/browser/check-company.ts --returns-policy; it approves nothing for a real company).
// The owner sells 10 chairs on credit (1000) with 300 paid. A return of 2 (200) takes 200 off the
// debt: 500 is owed and nothing is refunded. After 400 more is collected (100 owed), a return of
// 2 more settles the last 100 and owes the customer 100, paid back in cash on purpose.
// No pictures unless a check fails. It signs nobody up and deletes nothing.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';

const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');
const P = process.env.PLATFORM_URL || 'http://localhost:3420';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
if (!process.env.CHECKS_DATABASE_URL || !process.env.CHECKS_OWNER_DATABASE_URL) throw new Error('CHECKS_DATABASE_URL and CHECKS_OWNER_DATABASE_URL are needed (the checks database)');
const OUT = process.env.SHOP_OUT || './returns-credit-out';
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
const main = () => p.eval(`document.querySelector('main').innerText.replace(/\\s+/g, ' ')`).then(n);
/** From the sale's receipt page: a return of `qty` chairs in good condition, taken through review, approval and posting. */
const returnOf = async (receiptPath, qty) => {
  await go(receiptPath);
  await p.eval(`window.__t('a', 'اعمل مرتجع').click()`); await p.waitFor(`location.pathname === '/app/erp/returns/new'`, 20000); await sleep(1200); await p.eval(HELP);
  await p.eval(`(() => { const f = document.querySelector('main form'); const q = [...f.elements].find((e) => e.name && e.name.startsWith('qty_')); const c = [...f.elements].find((e) => e.name && e.name.startsWith('cond_')); window.__set(q, '${qty}'); window.__set(c, 'sellable'); window.__set(f.elements.reason, 'العميل رجّع كراسي زيادة'); })()`);
  await submit(`window.__t('button', 'اعمل المرتجع').click()`);
  const draft = await main();
  await submit(`window.__t('button', 'ابعت للمراجعة').click()`);
  await submit(`window.__t('button', 'اعتمد').click()`);
  await submit(`window.__t('button', 'رحّل للمخزون والحسابات').click()`);
  return { draft, posted: await main(), path: await p.eval(`location.pathname`), flash: await flash() };
};

const shop = `محل مرتجعات ${Math.random().toString(16).slice(2, 8)}`;
const acc = JSON.parse(execFileSync(process.execPath, [tsxCli, 'scripts/browser/check-company.ts', shop, '--cashier', '--returns-policy'], { env: { ...process.env, DATABASE_URL: process.env.CHECKS_DATABASE_URL }, encoding: 'utf8' }).trim().split('\n').at(-1));
const b = await launch({ port: 9500 + Math.floor(Math.random() * 200) });
try {
  p = await b.newPage({ width: 1280, height: 900 });
  await p.s('Emulation.setFocusEmulationEnabled', { enabled: true });
  await signIn(acc);

  // ---- 10 chairs at 100 on credit, 300 paid
  await go('/app/erp/items');
  await submit(`(() => { const f = document.querySelector('form.item-form'); window.__set(f.elements.name, 'كرسي'); window.__set(f.elements.refCost, '60'); window.__set(f.elements.salePrice, '100'); window.__set(f.elements.openingQty, '20'); f.requestSubmit(); })()`);
  await go('/app/erp/pos');
  await submit(`window.__t('.vat-answers button', 'لا، مش مسجّل').click()`);
  await p.eval(`document.querySelector('input[name=openingCash]').focus()`); await sleep(200); await typeKeys('٠');
  await submit(`window.__t('button', 'ابدأ البيع').click()`);
  await submit(`(() => { const f = ${SALE}; f.querySelector('.new-customer').open = true; window.__set(f.elements.newCustomerName, 'عميل المرتجع'); window.__set(f.elements.newCustomerPhone, '01000000006'); window.__t('button', 'ضيفه واختاره').click(); })()`);
  await pick(SALE, 'item_0', 'كرسي');
  await p.eval(`window.__set((${SALE}).elements.qty_0, '10')`);
  await pick(SALE, 'method', 'آجل'); await sleep(300);
  await p.eval(`(${SALE}).elements.paidNow.focus()`); await sleep(200); await typeKeys('٣٠٠');
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const receipt = await p.eval(`location.pathname`);
  await check('10 chairs sold on credit for 1000 with 300 paid: 700 is owed', /الباقي على العميل ٧٠٠/.test((await flash()).ok || ''), JSON.stringify(await flash()));

  // ---- a return of 2 (200): off the debt, nothing refunded
  const r1 = await returnOf(receipt, 2);
  await check('the return starts as a draft linked to the sale and says the debt is settled first', /مسودة|draft/i.test(r1.draft) || /لو الفاتورة لسه عليها مبلغ، المرتجع بيتخصم منه الأول/.test(r1.draft), r1.draft.slice(0, 200));
  await check('after a manager approves and posts it: 200 came off what the customer owes, nothing is owed back, and there is no refund form', /اتخصم من اللي على العميل في الفاتورة: 200 جنيه/.test(r1.posted) && /مفيش مبلغ مستحق للعميل عن المرتجع ده/.test(r1.posted) && !(await p.eval(`!!window.__t('button', 'سجّل الرد')`)) && !(await p.eval(`!!document.querySelector('form.return-credit')`)), r1.posted.slice(0, 420));
  await go(receipt);
  const debt1 = await main();
  await check('the sale\'s receipt is unchanged (1000, 300 at the sale) and now shows 500 owed', /الإجمالي 1000 جنيه/.test(debt1) && /المدفوع وقت البيع 300/.test(debt1) && /الباقي على العميل 500 جنيه/.test(debt1), debt1.slice(-330));
  await go('/app/erp/reports');
  const rep = async () => { const r = await p.eval(`(() => { const tables = [...document.querySelectorAll('main table')]; const rows = (t) => [...t.rows].map((r) => [...r.cells].map((c) => c.innerText.trim()).join(' = ')); return { pl: rows(tables[0]), bs: rows(tables[1]), balanced: document.querySelector('main').innerText.includes('الميزانية متوازنة.') }; })()`); return { pl: r.pl.map(n), bs: r.bs.map(n), balanced: r.balanced }; };
  const has = (rs, name, re) => rs.some((x) => x.includes(name) && re.test(x));
  const b1 = await rep();
  await check('the books: cash still 300, the customer owes 500, sales returns 200, stock 720 (12 chairs), and it balances', has(b1.bs, 'الصندوق', /= 300 /) && has(b1.bs, 'العملاء', /= 500 /) && has(b1.bs, 'المخزون', /= 720 /) && b1.pl.some((x) => x.includes('مردودات المبيعات') && /200/.test(x)) && b1.balanced, [...b1.pl, ...b1.bs].join(' | ').slice(0, 420));

  // ---- 400 more is collected (100 owed), then 2 more come back: the last 100 is settled, 100 is owed back
  await go('/app/erp/collections');
  await p.eval(`window.__t('a.button', 'حصّل').click()`); await p.waitFor(`/customer=/.test(location.search)`, 20000); await sleep(1200); await p.eval(HELP);
  await p.eval(`document.querySelector('form.collect-form').elements.amount.focus()`); await sleep(200); await typeKeys('400');
  await submit(`window.__t('button', 'تأكيد التحصيل').click()`);
  const r2 = await returnOf(receipt, 2);
  const owed = await p.eval(`({ refund: !!window.__t('button', 'سجّل الرد'), credit: !!document.querySelector('form.return-credit'), agreed: document.querySelector('form.return-credit')?.elements.customerAgreed.checked, amount: document.querySelector('form.return-credit')?.elements.amount.value })`);
  const way = await p.eval(`({ form: !!document.querySelector('form.return-refund'), picker: !!document.querySelector('form.return-refund [name=method]'), ways: [...document.querySelectorAll('form.return-refund .back-sources li')].map((e) => e.dataset.way), text: document.querySelector('form.return-refund .back-sources')?.innerText || '' })`);
  await check('the refund form offers no choice of cash, card or transfer: it says the 100 goes back in cash to the drawer it was put in', way.form && !way.picker && way.ways.join() === 'cash' && /بيرجع كاش من نفس الدرج/.test(way.text), JSON.stringify(way));
  await check('the second return of 200 settles the last 100 owed and owes the customer 100: a refund is offered, and purchase credit only with the customer\'s agreement, which is not ticked for them', /اتخصم من اللي على العميل في الفاتورة: 100 جنيه/.test(r2.posted) && /لسه مستحق للعميل: 100 جنيه/.test(r2.posted) && owed.refund && owed.credit && owed.agreed === false && owed.amount === '100', JSON.stringify(owed));
  // purchase credit without the tick is refused by the form itself
  await p.eval(`window.__href = location.href; window.__t('button', 'سجّله رصيد مشتريات').click()`); await sleep(1300);
  const tick = await p.eval(`({ same: location.href === window.__href, msg: document.querySelector('form.return-credit').elements.customerAgreed.validationMessage })`);
  await check('«رصيد مشتريات» without the customer\'s agreement is stopped with an Arabic message; nothing is recorded', tick.same && /[؀-ۿ]/.test(tick.msg), JSON.stringify(tick));
  await submit(`(() => { const b = window.__t('button', 'سجّل الرد'); b.click(); })()`);
  const after = await main();
  await check('the 100 is paid back in cash on purpose; nothing is left owed to the customer', /اتسجّل رد 100 جنيه/.test(n((await flash()).ok || '')) && /اترد 100 جنيه · المتبقي 0 جنيه/.test(after) && !(await p.eval(`!!window.__t('button', 'سجّل الرد')`)), after.slice(0, 380));
  await go('/app/erp/reports');
  const b2 = await rep();
  await check('the books at the end: cash 600 (300 + 400 − 100), nobody owes, nothing is owed back, returns 400, stock 840 (14 chairs), and it balances', has(b2.bs, 'الصندوق', /= 600 /) && !b2.bs.some((x) => x.includes('1201')) && !b2.bs.some((x) => x.includes('2103')) && b2.pl.some((x) => x.includes('مردودات المبيعات') && /400/.test(x)) && has(b2.bs, 'المخزون', /= 840 /) && b2.balanced, [...b2.pl, ...b2.bs].join(' | ').slice(0, 420));
  await go('/app/erp/invoices/' + (await (async () => { await go(receipt); return p.eval(`document.querySelector('.card.debt a[href^="/app/erp/invoices/"]').getAttribute('href').split('/').pop()`); })()));
  const inv = await main();
  await check('the invoice still says 1000 and says what was money and what was not: 700 received, 300 settled by the two credit notes, nothing owed; it is never called «paid 1000»', /الإجمالي 1000 جنيه/.test(inv) && (inv.match(/مرتجع \(إشعار دائن، من غير فلوس\)/g) || []).length === 2 && /فلوس اتقبضت \(كاش، كارت، تحويل\) 700 جنيه/.test(inv) && /اتسوّى بإشعارات دائنة[^0-9]*300 جنيه/.test(inv) && /الفاتورة اتسوّت بالكامل/.test(inv) && !/اتدفعت بالكامل|المدفوع لحد دلوقتي/.test(inv), inv.slice(-420));

  const figures = await p.eval(`Object.fromEntries(['received', 'back-cash', 'back-bank', 'net', 'notes', 'owed-back', 'due'].map((k) => [k, document.querySelector('[data-settlement=' + k + ']')?.innerText ?? null]))`);
  await go('/app/erp/sales');
  const listed = await p.eval(`(() => { const e = document.querySelector('[data-standing][data-back]:not([data-back="0"])'); return e ? { received: e.dataset.received, back: e.dataset.back, net: e.dataset.net, noncash: e.dataset.noncash, owed: e.dataset.owedBack, due: e.dataset.due, text: e.innerText } : null; })()`);
  await check('the invoice says the money that went back: 700 received, 100 of it paid back in cash from the drawer, 600 kept, 300 settled by credit notes, nothing owed either way; the sales list says the same figures',
    n(figures.received || '').includes('700') && n(figures['back-cash'] || '').includes('100') && figures['back-bank'] === null && n(figures.net || '').includes('600') && n(figures.notes || '').includes('300') && figures['owed-back'] === null
      && listed && listed.received === '70000' && listed.back === '10000' && listed.net === '60000' && listed.noncash === '30000' && listed.owed === '0' && listed.due === '0' && /اترد للعميل منهم 100/.test(n(listed.text)) && /صافي الفلوس 600/.test(n(listed.text)),
    JSON.stringify({ figures, listed }));

  // ---- a sale paid by card: its return is not paid back in cash out of the drawer
  await go('/app/erp/pos');
  const drawer = () => p.eval(`[...document.querySelectorAll('main p')].find((e) => e.innerText.includes('المفروض في الدرج'))?.innerText || ''`).then((t) => n(t).match(/المفروض في الدرج: ([0-9.]+)/)?.[1]);
  const drawerBefore = await drawer();
  await pick(SALE, 'item_0', 'كرسي');
  await pick(SALE, 'method', 'كارت'); await sleep(300);
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const cardReceipt = await p.eval(`location.pathname`);
  const r3 = await returnOf(cardReceipt, 1);
  const cardWay = await p.eval(`({ picker: !!document.querySelector('form.return-refund [name=method]'), ways: [...document.querySelectorAll('form.return-refund .back-sources li')].map((e) => e.dataset.way), text: document.querySelector('form.return-refund .back-sources')?.innerText || '' })`);
  await submit(`window.__t('button', 'سجّل الرد').click()`);
  const refused = await flash();
  const still = await main();
  await go('/app/erp/pos');
  const drawerAfter = await drawer();
  await go('/app/erp/reports');
  const b3 = await rep();
  await check('a chair sold by card and returned: the page says the card money cannot go back from here and offers no cash; pressing refund is refused whole in Arabic, 100 is still owed to the customer, nothing was paid, the drawer is untouched and the books balance',
    !cardWay.picker && cardWay.ways.join() === 'provider' && /مزوّد الدفع/.test(cardWay.text) && /مزوّد الدفع/.test(refused.error || '') && !refused.ok && /اترد 0 جنيه · المتبقي 100 جنيه/.test(still)
      && Number(drawerBefore) > 0 && drawerAfter === drawerBefore && has(b3.bs, 'الصندوق', /= 600 /) && b3.balanced,
    JSON.stringify({ cardWay: cardWay.ways, error: (refused.error || '').slice(0, 80), still: still.match(/اترد[^·]*· المتبقي [^ ]+ جنيه/)?.[0], drawerBefore, drawerAfter, r3: r3.path.slice(0, 20) }));

  // ---- a sale collected by transfer: the transfer back needs its reference, and a reference is recorded once
  await go('/app/erp/pos');
  await pick(SALE, 'item_0', 'كرسي');
  await p.eval(`window.__set((${SALE}).elements.qty_0, '2')`);
  await pick(SALE, 'customerId', 'عميل المرتجع');
  await pick(SALE, 'method', 'آجل'); await sleep(300);
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const transferReceipt = await p.eval(`location.pathname`);
  await go('/app/erp/collections');
  await p.eval(`window.__t('a.button', 'حصّل').click()`); await p.waitFor(`/customer=/.test(location.search)`, 20000); await sleep(1200); await p.eval(HELP);
  const COLLECT = `document.querySelector('form.collect-form')`;
  await p.eval(`(${COLLECT}).elements.amount.focus()`); await sleep(200); await typeKeys('200');
  await pick(COLLECT, 'method', 'تحويل');
  await submit(`window.__t('button', 'تأكيد التحصيل').click()`);
  const t1 = await returnOf(transferReceipt, 1);
  const REFUND = `document.querySelector('form.return-refund')`;
  const asked = await p.eval(`({ ways: [...document.querySelectorAll('form.return-refund .back-sources li')].map((e) => e.dataset.way), sent: !!(${REFUND}).elements.transferSent, ref: !!(${REFUND}).elements.transferRef, picker: !!(${REFUND}).elements.method })`);
  await submit(`window.__t('button', 'سجّل الرد').click()`);
  const noProof = await flash();
  await submit(`(() => { const f = ${REFUND}; f.elements.transferSent.checked = true; window.__set(f.elements.transferRef, 'TRX-55'); window.__t('button', 'سجّل الرد').click(); })()`);
  const firstTransfer = await flash();
  const t2 = await returnOf(transferReceipt, 1);
  await submit(`(() => { const f = ${REFUND}; f.elements.transferSent.checked = true; window.__set(f.elements.transferRef, ' trx-55 '); window.__t('button', 'سجّل الرد').click(); })()`);
  const reused = await flash();
  const stillOwed = await main();
  // The same reference with a soft hyphen (U+00AD) after the dash: the form itself flags it, and the server would refuse it too.
  const hidden = await p.eval(`(() => { const f = ${REFUND}; window.__set(f.elements.transferRef, 'TRX-\u00AD55'); return { mismatch: f.elements.transferRef.validity.patternMismatch, valid: f.checkValidity(), hint: !!f.elements.transferRef.title }; })()`);
  await submit(`(() => { const f = ${REFUND}; f.elements.transferSent.checked = true; window.__set(f.elements.transferRef, 'TRX-56'); window.__t('button', 'سجّل الرد').click(); })()`);
  const secondTransfer = await flash();
  await go('/app/erp/reports');
  const b4 = await rep();
  await check('two chairs collected by transfer (200) and returned one at a time: the refund asks for the confirmation and the bank reference and offers no other way; without them it is refused; with TRX-55 the first 100 is recorded; the same reference on the second return (other spelling) is refused in Arabic and its 100 stays owed; with its own reference it is recorded; the bank moved twice, not three times, and the books balance',
    asked.ways.join() === 'transfer' && asked.sent && asked.ref && !asked.picker && /علّم على التأكيد واكتب رقم التحويل/.test(noProof.error || '') && /اتسجّل رد 100 جنيه/.test(n(firstTransfer.ok || ''))
      && /رقم التحويل ده متسجّل قبل كده/.test(reused.error || '') && !reused.ok && /اترد 0 جنيه · المتبقي 100 جنيه/.test(stillOwed) && /اتسجّل رد 100 جنيه/.test(n(secondTransfer.ok || ''))
      && hidden.mismatch && !hidden.valid && hidden.hint
      && !b4.bs.some((x) => x.includes('البنك') && !/= 100 /.test(x)) && has(b4.bs, 'الصندوق', /= 600 /) && b4.balanced,
    JSON.stringify({ asked, noProof: (noProof.error || '').slice(0, 60), first: firstTransfer.ok, reused: (reused.error || '').slice(0, 60), second: secondTransfer.ok, hidden, bank: b4.bs.filter((x) => x.includes('البنك')), t: [t1.path.length, t2.path.length] }));

  // ---- a cashier may start a return, not approve or post it
  await signIn(acc.cashier);
  await go(r2.path);
  const cashierView = await p.eval(`({ approve: !!window.__t('button', 'اعتمد'), post: !!window.__t('button', 'رحّل'), refund: !!window.__t('button', 'سجّل الرد') })`);
  await check('the cashier sees the return but has no approve, post or refund button', !cashierView.approve && !cashierView.post && !cashierView.refund, JSON.stringify(cashierView));
} catch (e) {
  await check('the journey ran to the end', false, 'threw: ' + e.message.split('\n')[0]);
}
await b.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
