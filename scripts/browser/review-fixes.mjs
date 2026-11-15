// Browser check of the fixes after the independent review of ERP phase 2, on a LOCAL isolated
// database only (lafta_acceptance_checks…):
//   PLATFORM_URL=http://localhost:<port> CHECKS_DATABASE_URL=<app role url> CHECKS_OWNER_DATABASE_URL=<owner role url> node scripts/browser/review-fixes.mjs
// A prepared ERP-only shop (scripts/browser/check-company.ts --cashier --returns-policy; the
// return policy is switched on by a fixture marked as such and approves nothing for a real company).
//   - a sale saved as a draft sells nothing, is resumed and confirmed once, and is its seller's own;
//   - an invoice and a receipt say what was money and what was not;
//   - a wrong collection is reversed by a linked reversal, once, and the receipt stays;
//   - an invoice is reduced in value with the goods at the customer (stock untouched), and another
//     is cancelled with the goods still in the shop (stock back);
//   - an old document keeps the logo it was issued with after the logo changes, and a credit note has one;
//   - a cash refund is refused when the till has no open shift or its drawer is short;
//   - an approval is void after two prices move in opposite directions and leave the total unchanged;
//   - a cashier has none of the correction buttons.
// No pictures unless a check fails. It signs nobody up and deletes nothing.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';

const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');
const P = process.env.PLATFORM_URL || 'http://localhost:3420';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
if (!process.env.CHECKS_DATABASE_URL || !process.env.CHECKS_OWNER_DATABASE_URL) throw new Error('CHECKS_DATABASE_URL and CHECKS_OWNER_DATABASE_URL are needed (the checks database)');
const OUT = process.env.SHOP_OUT || './review-fixes-out';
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
/** The figures of the settlement block on an invoice or a receipt page, as numbers of pounds (null: the line is not shown). */
const settlement = () => p.eval(`Object.fromEntries(['received', 'credit', 'notes', 'due'].map((k) => [k, document.querySelector('[data-settlement=' + k + ']')?.innerText ?? null]))`)
  .then((o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === null ? null : /مفيش/.test(v) ? 0 : Number(n(v).replace(/[^0-9.]/g, ''))])));
const logoSrc = () => p.eval(`document.querySelector('.doc-sheet .doc-logo')?.getAttribute('src') ?? null`);
const rep = async () => { const r = await p.eval(`(() => { const tables = [...document.querySelectorAll('main table')]; const rows = (t) => [...t.rows].map((r) => [...r.cells].map((c) => c.innerText.trim()).join(' = ')); return { pl: rows(tables[0]), bs: rows(tables[1]), balanced: document.querySelector('main').innerText.includes('الميزانية متوازنة.') }; })()`); return { pl: r.pl.map(n), bs: r.bs.map(n), balanced: r.balanced }; };
const has = (rs, name, re) => rs.some((x) => x.includes(name) && re.test(x));
const addItem = (name, cost, price) => submit(`(() => { const f = document.querySelector('form.item-form'); window.__set(f.elements.name, ${JSON.stringify(name)}); window.__set(f.elements.refCost, '${cost}'); window.__set(f.elements.salePrice, '${price}'); window.__set(f.elements.openingQty, '20'); f.requestSubmit(); })()`);
const setLogo = async (b64) => {
  await go('/app/settings/company');
  await p.eval(`window.__file(document.querySelector('form.logo-form input[type=file]'), ${JSON.stringify(b64)}, 'logo.png', 'image/png')`); await sleep(500);
  await submit(`window.__t('form.logo-form button', 'احفظ اللوجو').click()`);
};
const changePrice = async (item, price) => {
  await go('/app/erp/items');
  await p.eval(`[...document.querySelectorAll('main table tr')].find((r) => r.innerText.includes(${JSON.stringify(item)})).querySelector('a[href^="/app/erp/items/"]').click()`);
  await p.waitFor(`/\\/app\\/erp\\/items\\/[0-9a-f-]{36}/.test(location.pathname)`, 20000); await sleep(1200); await p.eval(HELP);
  await submit(`(() => { const f = [...document.querySelectorAll('form')].find((f) => f.elements.newPrice); window.__set(f.elements.newPrice, '${price}'); window.__set(f.elements.reason, 'تغيير سعر للفحص'); window.__t('button', 'غيّر السعر').click(); })()`);
};
// Two real 1×1 PNG pictures that differ.
const LOGO_A = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const LOGO_B = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const SRC_A = 'data:image/png;base64,' + LOGO_A, SRC_B = 'data:image/png;base64,' + LOGO_B;

const shop = `محل المراجعة ${Math.random().toString(16).slice(2, 8)}`;
const acc = JSON.parse(execFileSync(process.execPath, [tsxCli, 'scripts/browser/check-company.ts', shop, '--cashier', '--returns-policy'], { env: { ...process.env, DATABASE_URL: process.env.CHECKS_DATABASE_URL }, encoding: 'utf8' }).trim().split('\n').at(-1));
const b = await launch({ port: 9500 + Math.floor(Math.random() * 200) });
try {
  p = await b.newPage({ width: 1280, height: 900 });
  await p.s('Emulation.setFocusEmulationEnabled', { enabled: true });
  await signIn(acc);

  // ---- the shop: two items, logo A, an open shift with an empty drawer, a customer
  await go('/app/erp/items');
  await addItem('كرسي', 60, 100);
  await addItem('ترابيزة', 30, 50);
  await setLogo(LOGO_A);
  await go('/app/erp/pos');
  await submit(`window.__t('.vat-answers button', 'لا، مش مسجّل').click()`);
  await p.eval(`document.querySelector('input[name=openingCash]').focus()`); await sleep(200); await typeKeys('٠');
  await submit(`window.__t('button', 'ابدأ البيع').click()`);
  await submit(`(() => { const f = ${SALE}; f.querySelector('.new-customer').open = true; window.__set(f.elements.newCustomerName, 'عميل المراجعة'); window.__set(f.elements.newCustomerPhone, '01000000007'); window.__t('button', 'ضيفه واختاره').click(); })()`);

  // ---- 7. a sale saved as a draft
  await go('/app/erp/pos');
  await pick('item_0', 'كرسي');
  await p.eval(`window.__set((${SALE}).elements.qty_0, '2')`);
  await submit(`document.querySelector('[data-save-draft]').click()`);
  const saved = await main();
  await check('«احفظها مسودة» sells nothing: the page says so, lists it under «مسوداتي» with its total of 200, and there is no sale number', /اتحفظت المسودة بإجمالي 200/.test(n((await flash()).ok || '')) && /مسوداتي/.test(saved) && /كرسي × 2/.test(saved) && !/POS-\d{4}/.test(saved), saved.slice(-260));
  await go('/app/erp/reports');
  const b0 = await rep();
  await check('the books did not move: the stock is still 1800 (20 chairs and 20 tables), there is no cash and no sale', has(b0.bs, 'المخزون', /= 1800 /) && !b0.bs.some((x) => x.includes('الصندوق') && /= [1-9]/.test(x)) && b0.balanced, b0.bs.join(' | ').slice(0, 300));
  await go('/app/erp/pos');
  await submit(`window.__t('#drafts button', 'كمّلها').click()`);
  const resumed = await p.eval(`(() => { const f = ${SALE}; return { item: f.elements.item_0.selectedOptions[0].text, qty: f.elements.qty_0.value, note: !!document.querySelector('[data-continuing-draft]'), draft: !!f.elements.draftId?.value }; })()`);
  await check('«كمّلها» fills the form with the same sale and says a saved draft is being continued, not a sale', resumed.item.includes('كرسي') && resumed.qty === '2' && resumed.note && resumed.draft, JSON.stringify(resumed));
  await submit(`(() => { const b = window.__t('button', 'تأكيد البيع'); b.click(); b.click(); })()`);
  const cashReceipt = await p.eval(`location.pathname`);
  const firstLogo = await logoSrc();
  await go('/app/erp/pos');
  const afterDraft = await main();
  await check('confirming it makes ONE sale of 200 (a double click), and the draft is gone', /\/app\/erp\/pos\/receipts\//.test(cashReceipt) && (afterDraft.match(/POS-\d{4}-\d{6}/g) || []).length === 1 && !/مسوداتي/.test(afterDraft), afterDraft.slice(-240));

  // ---- 4. what was money and what was not; 6. a wrong collection reversed
  await pick('item_0', 'كرسي');
  await p.eval(`window.__set((${SALE}).elements.qty_0, '10')`);
  await pick('customerId', 'عميل المراجعة');
  await pick('method', 'آجل'); await sleep(300);
  await p.eval(`(${SALE}).elements.paidNow.focus()`); await sleep(200); await typeKeys('٣٠٠');
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const creditReceipt = await p.eval(`location.pathname`);
  const invoice = await p.eval(`document.querySelector('.card.debt a[href^="/app/erp/invoices/"]').getAttribute('href')`);
  const s0 = await settlement();
  await check('the receipt of a sale on credit of 1000 with 300 paid: 300 money received, 700 owed', s0.received === 300 && s0.due === 700 && s0.notes === null, JSON.stringify(s0));
  await go('/app/erp/collections');
  await p.eval(`window.__t('a.button', 'حصّل').click()`); await p.waitFor(`/customer=/.test(location.search)`, 20000); await sleep(1200); await p.eval(HELP);
  await p.eval(`document.querySelector('form.collect-form').elements.amount.focus()`); await sleep(200); await typeKeys('500');
  await submit(`window.__t('button', 'تأكيد التحصيل').click()`);
  const wrong = await p.eval(`location.pathname`);
  const canReverse = await p.eval(`!!document.querySelector('details.reverse-receipt')`);
  await p.eval(`(() => { const d = document.querySelector('details.reverse-receipt'); d.open = true; window.__href = location.href; window.__t('details.reverse-receipt button', 'اعكس الإيصال').click(); })()`); await sleep(1300);
  const noReason = await p.eval(`({ same: location.href === window.__href, msg: document.querySelector('details.reverse-receipt input[name=reason]').validationMessage })`);
  await p.eval(`window.__set(document.querySelector('details.reverse-receipt input[name=reason]'), 'المبلغ اتكتب 500 بدل 50')`);
  await submit(`window.__t('details.reverse-receipt button', 'اعكس الإيصال').click()`);
  const reversed = await main();
  await check('a collection of 500 recorded by mistake: the owner reverses it with a reason (none is refused in Arabic); the receipt stays and says it was reversed, and the reversal cannot be done twice', canReverse && noReason.same && /[؀-ۿ]/.test(noReason.msg) && /اتعكس الإيصال/.test((await flash()).ok || '') && /الإيصال ده اتعكس بإشعار العكس REV-/.test(reversed) && /المبلغ اتكتب 500 بدل 50/.test(reversed) && !(await p.eval(`!!document.querySelector('details.reverse-receipt')`)), reversed.slice(0, 330));
  await go(invoice);
  const s1 = await settlement();
  const inv1 = await main();
  await check('the invoice is owed 700 again, counts only the 300 as money, and lists the reversed collection as not counted', s1.received === 300 && s1.due === 700 && /500 جنيه · التحصيل ده اتعكس ومش محسوب/.test(inv1), JSON.stringify(s1));

  // ---- 1. the amount was wrong, the goods are with the customer: the value is reduced, the shelf is not touched
  await p.eval(`document.querySelector('details.adjust-invoice').open = true`);
  await submit(`(() => { const f = document.querySelector('form.adjust-value'); window.__set(f.elements.amount, '200'); window.__set(f.elements.reason, 'السعر اتكتب أعلى من المتفق عليه'); f.querySelector('button').click(); })()`);
  const note1 = await main();
  const adj1 = await p.eval(`({ path: location.pathname, goods: document.querySelector('[data-adjust=goods]')?.innerText, settled: document.querySelector('[data-adjust=settled]')?.innerText })`);
  await check('a value correction of 200 is a credit note of its own, titled as a correction without goods; it takes 200 off the debt, says the stock did not change, and carries the logo', /\/adjustments\//.test(adj1.path) && /إشعار دائن: تصحيح قيمة فاتورة \(من غير مرتجع بضاعة\)/.test(note1) && /ICN-\d{4}-\d{6}/.test(note1) && /200/.test(n(adj1.settled || '')) && /عند العميل: المخزون ماتغيّرش/.test(adj1.goods || '') && (await logoSrc()) === SRC_A && /وليس فاتورة ضريبية إلكترونية رسمية/.test(note1), note1.slice(0, 300));
  await go(invoice);
  const s2 = await settlement();
  await check('the invoice: 300 money received, 200 by a credit note (no money), 500 owed; it is not called paid', s2.received === 300 && s2.notes === 200 && s2.due === 500 && !/اتدفعت بالكامل|المدفوع لحد دلوقتي/.test(await main()), JSON.stringify(s2));

  // ---- round 3 (P2-R3-02): the sales list says the same three figures, and never «paid 500»
  await go('/app/erp/sales');
  const listed = (await p.eval(`[...document.querySelectorAll('.ws-main > .table-wrap tbody tr')].map((r) => r.innerText.replace(/\\s+/g, ' '))`)).map(n);
  const standing = await p.eval(`[...document.querySelectorAll('[data-standing]')].map((e) => ({ state: e.dataset.standing, received: Number(e.dataset.received) / 100, nonCash: Number(e.dataset.noncash) / 100, due: Number(e.dataset.due) / 100 }))`);
  await check('«المبيعات»: the sale of 1000 reads «اتقبض 300 · تسويات من غير فلوس 200 · باقي 500»; no row calls the 500 «مدفوع»', listed.some((r) => /آجل · اتقبض 300 جنيه · تسويات من غير فلوس 200 جنيه · باقي 500 جنيه/.test(r)) && !listed.some((r) => /مدفوع [0-9]/.test(r)) && standing.some((x) => x.state === 'part' && x.received === 300 && x.nonCash === 200 && x.due === 500), listed.join(' || ').slice(0, 400));

  // ---- 1. issued by mistake, the goods never left: cancelled, and the goods are on the shelf again
  await go('/app/erp/pos');
  await pick('item_0', 'ترابيزة');
  await p.eval(`window.__set((${SALE}).elements.qty_0, '3')`);
  await pick('customerId', 'عميل المراجعة');
  await pick('method', 'آجل'); await sleep(300);
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const mistaken = await p.eval(`document.querySelector('.card.debt a[href^="/app/erp/invoices/"]').getAttribute('href')`);
  await go(mistaken);
  await p.eval(`document.querySelector('details.adjust-invoice').open = true`);
  await p.eval(`(() => { const f = document.querySelector('form.adjust-cancel'); window.__set(f.elements.reason, 'الفاتورة اتعملت مرتين لنفس الطلب'); window.__href = location.href; f.querySelector('button').click(); })()`); await sleep(1300);
  const unticked = await p.eval(`({ same: location.href === window.__href, msg: document.querySelector('form.adjust-cancel').elements.goodsInShop.validationMessage })`);
  await submit(`(() => { const f = document.querySelector('form.adjust-cancel'); f.elements.goodsInShop.click(); f.querySelector('button').click(); })()`);
  const note2 = await main();
  const goods2 = await p.eval(`document.querySelector('[data-adjust=goods]')?.innerText || ''`);
  await check('cancelling needs the person to confirm the goods are in the shop (Arabic message without it); then the credit note says the invoice was issued by mistake and the goods went back to stock at their cost of 90', unticked.same && /[؀-ۿ]/.test(unticked.msg) && /إشعار دائن: إلغاء فاتورة صدرت بالغلط/.test(note2) && /رجعت للمخزون بتكلفتها 90/.test(n(goods2)), n(goods2));
  await go(mistaken);
  const s3 = await settlement();
  const inv3 = await main();
  await check('the cancelled invoice is still there, says it was cancelled, shows 150 settled by a credit note and no money, and offers no further correction', /الفاتورة دي اتلغت/.test(inv3) && s3.received === 0 && s3.notes === 150 && s3.due === 0 && /اتسوّت بالكامل/.test(inv3) && !(await p.eval(`!!document.querySelector('details.adjust-invoice')`)), JSON.stringify(s3));
  await go('/app/erp/reports');
  const b1 = await rep();
  await check('the books: cash 500 (200 + 300; the reversed 500 is out), the customer owes 500, stock 1080 (8 chairs at 60 and all 20 tables at 30), and it balances', has(b1.bs, 'الصندوق', /= 500 /) && has(b1.bs, 'العملاء', /= 500 /) && has(b1.bs, 'المخزون', /= 1080 /) && b1.balanced, [...b1.pl, ...b1.bs].join(' | ').slice(0, 460));

  // ---- round 3 (P2-R3-01): 20 collected by card is not paid back out of the cash drawer
  await go('/app/erp/pos');
  const drawer = () => p.eval(`[...document.querySelectorAll('main p')].find((e) => e.innerText.includes('المفروض في الدرج'))?.innerText || ''`).then((t) => n(t).match(/المفروض في الدرج: ([0-9.]+)/)?.[1]);
  const drawerBefore = await drawer();
  await pick('item_0', 'ترابيزة');
  await pick('customerId', 'عميل المراجعة');
  await pick('method', 'آجل'); await sleep(300);
  await p.eval(`(${SALE}).elements.paidNow.focus()`); await sleep(200); await typeKeys('20');
  await pick('paidMethod', 'كارت');
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const byCard = await p.eval(`document.querySelector('.card.debt a[href^="/app/erp/invoices/"]').getAttribute('href')`);
  await go(byCard);
  await p.eval(`document.querySelector('details.adjust-invoice').open = true`);
  const choice = await p.eval(`(() => { const f = document.querySelector('form.adjust-cancel'); return { ways: [...f.querySelectorAll('input[name=backAs]')].map((e) => e.value), sources: [...f.querySelectorAll('.back-sources li')].map((e) => e.dataset.way), said: f.querySelector('.back-choice').innerText.replace(/\\s+/g, ' ') }; })()`);
  await submit(`(() => { const f = document.querySelector('form.adjust-cancel'); window.__set(f.elements.reason, 'الفاتورة اتعملت بالغلط للعميل ده'); f.elements.goodsInShop.click(); f.querySelector('button').click(); })()`);
  const refused = await flash();
  const s4 = await settlement();
  const inv4 = await main();
  await go('/app/erp/pos');
  const drawerAfter = await drawer();
  await check('a sale of 50 with 20 by card: the correction form offers no cash and no transfer, says the card money cannot go back from here, and cancelling is refused whole in Arabic; the invoice still stands with 20 received and 30 owed, and the drawer is untouched', choice.ways.join() === 'original,customer_credit' && choice.sources.join() === 'provider' && /مزوّد الدفع/.test(choice.said) && /مزوّد الدفع/.test(refused.error || '') && /مفيش قيد ولا فلوس ولا بضاعة اتحركت/.test(refused.error || '') && s4.received === 20 && s4.due === 30 && !/الفاتورة دي اتلغت/.test(inv4) && Number(drawerBefore) > 0 && drawerAfter === drawerBefore, JSON.stringify({ choice: { ways: choice.ways, sources: choice.sources }, error: (refused.error || '').slice(0, 90), s4, drawerBefore, drawerAfter }));

  // ---- 5. the logo changes: old documents keep theirs, new ones carry the new one, and a credit note has one
  await setLogo(LOGO_B);
  await go(cashReceipt);
  const oldLogo = await logoSrc();
  const legacy = await p.eval(`!!document.querySelector('[data-legacy-logo]')`);
  await go('/app/erp/pos');
  await pick('item_0', 'كرسي');
  await submit(`window.__t('button', 'تأكيد البيع').click()`);
  const newLogo = await logoSrc();
  await check('after the owner changes the logo, the first receipt still shows the logo it was issued with, a new receipt shows the new one, and neither claims to be a pre-record document', firstLogo === SRC_A && oldLogo === SRC_A && newLogo === SRC_B && !legacy, JSON.stringify({ old: oldLogo?.slice(-24), now: newLogo?.slice(-24) }));
  await go(cashReceipt);
  await p.eval(`window.__t('a', 'اعمل مرتجع').click()`); await p.waitFor(`location.pathname === '/app/erp/returns/new'`, 20000); await sleep(1200); await p.eval(HELP);
  await p.eval(`(() => { const f = document.querySelector('main form'); const q = [...f.elements].find((e) => e.name && e.name.startsWith('qty_')); const c = [...f.elements].find((e) => e.name && e.name.startsWith('cond_')); window.__set(q, '1'); window.__set(c, 'sellable'); window.__set(f.elements.reason, 'العميل رجّع كرسي'); })()`);
  await submit(`window.__t('button', 'اعمل المرتجع').click()`);
  await submit(`window.__t('button', 'ابعت للمراجعة').click()`);
  await submit(`window.__t('button', 'اعتمد').click()`);
  await submit(`window.__t('button', 'رحّل للمخزون والحسابات').click()`);
  const returnPath = await p.eval(`location.pathname`);
  await check('the credit note of a return carries the shop\'s logo (the one in use when it was issued)', (await logoSrc()) === SRC_B && /لسه مستحق للعميل|المتبقي 100/.test(await main()), (await main()).slice(0, 260));

  // ---- 2. a cash refund comes out of the till's own drawer
  await go('/app/erp/pos');
  const expected = n(await p.eval(`[...document.querySelectorAll('main p')].find((e) => e.innerText.includes('المفروض في الدرج'))?.innerText || ''`)).match(/المفروض في الدرج: ([0-9.]+)/)?.[1];
  await p.eval(`document.querySelector('input[name=countedCash]').focus()`); await sleep(200); await typeKeys(String(expected));
  await submit(`window.__t('button', 'اقفل الوردية').click()`);
  await go(returnPath);
  await submit(`window.__t('button', 'سجّل الرد').click()`);
  const closedShift = await flash();
  await go('/app/erp/pos');
  await p.eval(`document.querySelector('input[name=openingCash]').focus()`); await sleep(200); await typeKeys('٠');
  await submit(`window.__t('button', 'ابدأ البيع').click()`);
  await go(returnPath);
  await submit(`window.__t('button', 'سجّل الرد').click()`);
  const emptyDrawer = await flash();
  await go('/app/erp/reports');
  const b2 = await rep();
  await check('the drawer held ' + expected + ' and was counted: with the shift closed the cash refund of 100 is refused, and with a new shift on an empty drawer it is refused too, though the company\'s cash is far more; nothing was paid', Number(expected) >= 300 && /مفيش عليه وردية مفتوحة/.test(closedShift.error || '') && /الدرج بتاع الكاشير ده مفيهوش المبلغ/.test(emptyDrawer.error || '') && has(b2.bs, 'الصندوق', /= 600 /) && b2.balanced, JSON.stringify({ closedShift, emptyDrawer }).slice(0, 300));

  // ---- 3. an approval is bound to each line: +10 on one item and −10 on the other voids it
  await go('/app/erp/pos');
  await pick('item_0', 'ترابيزة');
  await submit(`document.querySelector('[data-save-draft]').click()`); // the owner's own draft, for the cashier's page below
  await go('/app/erp/collections');
  await p.eval(`window.__t('a.button', 'حصّل').click()`); await p.waitFor(`/customer=/.test(location.search)`, 20000); await sleep(1200); await p.eval(HELP);
  await p.eval(`document.querySelector('form.collect-form').elements.amount.focus()`); await sleep(200); await typeKeys('50');
  await submit(`window.__t('button', 'تأكيد التحصيل').click()`);
  const rightReceipt = await p.eval(`location.pathname`);
  await signIn(acc.cashier);
  await go('/app/erp/pos');
  const cashierPos = await main();
  await pick('item_0', 'كرسي');
  await p.eval(`document.querySelector('button.sale-add').click()`); await sleep(400);
  await pick('item_1', 'ترابيزة');
  await pick('customerId', 'عميل المراجعة');
  await pick('method', 'آجل'); await sleep(400);
  await submit(`window.__t('button', 'اطلب موافقة المدير على العملية دي').click()`);
  const asked = await flash();
  await go(rightReceipt);
  const cashierReceipt = await p.eval(`({ shown: !!document.querySelector('.doc-sheet'), reverse: !!document.querySelector('details.reverse-receipt') })`);
  await go(invoice);
  // The invoice page is closed to a cashier in place (it is not in their menu); either way there is no correction form.
  const cashierInvoice = await p.eval(`({ shown: !!document.querySelector('.doc-sheet'), closed: document.querySelector('main').innerText.includes('محتاجة صلاحية مش عندك'), adjust: !!document.querySelector('details.adjust-invoice') })`);
  await check('the cashier sees the collection receipt but has no «اعكسه»; the invoice is closed to them in place, or shown with no «الغيها أو صحّح قيمتها»; and they do not see the saved draft of the owner', cashierReceipt.shown && !cashierReceipt.reverse && (cashierInvoice.shown || cashierInvoice.closed) && !cashierInvoice.adjust && !/مسوداتي/.test(cashierPos), JSON.stringify({ cashierReceipt, cashierInvoice }));
  await signIn(acc);
  await go('/app/erp/approvals');
  const inbox = await main();
  await submit(`window.__t('button', 'وافق على العملية دي').click()`);
  await check('the manager reads each line with its price before approving: a chair at 100 and a table at 50, 150 in all', /اتبعت طلب الموافقة/.test(asked.ok || '') && /كرسي × 1 · السعر 100\.00/.test(inbox) && /ترابيزة × 1 · السعر 50\.00/.test(inbox) && /الإجمالي 150 جنيه/.test(inbox), inbox.slice(0, 420));
  await changePrice('كرسي', 110);
  await changePrice('ترابيزة', 40);
  await signIn(acc.cashier);
  await go('/app/erp/pos');
  const salesBefore = ((await main()).match(/POS-\d{4}-\d{6}/g) || []).length;
  await submit(`window.__t('button', 'نفّذ البيع دلوقتي').click()`);
  const stale = await flash();
  await go('/app/erp/pos');
  const salesAfter = ((await main()).match(/POS-\d{4}-\d{6}/g) || []).length;
  await check('the chair went to 110 and the table to 40: the sale still comes to 150, and the approval is void; nothing is sold', /الموافقة مابقتش صالحة/.test(stale.error || '') && /مفيش حاجة اتسجّلت/.test(stale.error || '') && salesAfter === salesBefore, JSON.stringify(stale));
} catch (e) {
  await check('the journey ran to the end', false, 'threw: ' + e.message.split('\n')[0]);
}
await b.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
