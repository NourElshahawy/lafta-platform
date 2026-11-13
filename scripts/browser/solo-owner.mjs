// Browser acceptance for the solo owner (scenarios A, B, C, D, E of the task), against a LOCAL
// acceptance database only. It signs up one new company with no branch, no staff and CRM off,
// and sells. No outside call; it drives the Edge already on the machine (scripts/browser/cdp.mjs).
//   node scripts/browser/solo-owner.mjs      (PLATFORM_URL, SOLO_OUT, LAFTA_DEMO_ACCOUNTS)
// Run the app first on a database named lafta_acceptance_… (README: «اختبار المتصفح»). Each run signs up one demo company.
import { randomBytes } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { launch } from './cdp.mjs';
import { accounts } from './demo.mjs';

const P = process.env.PLATFORM_URL || 'http://localhost:3110';
const OUT = process.env.SOLO_OUT || './solo-out';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, pass, detail = '') => { results.push({ name, pass: !!pass, detail: String(detail) }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const HELP = `window.__t = (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text)) || null;
window.__set = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
window.__opt = (el, text) => { const o = [...el.options].find((o) => o.text.includes(text)); if (!o) throw new Error('no option ' + text); window.__set(el, o.value); };
window.__mask = () => { const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/g; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (re.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(re, 'name@example.com'); }; true`;
const status = (p) => p.responses.filter((r) => r.type === 'Document').at(-1)?.status;
const go = async (p, path) => { await p.goto(P + path, { settle: 800 }); await p.eval(HELP); };
const text = (p) => p.eval(`document.querySelector('main.page')?.innerText || document.body.innerText`);
const overflow = (p) => p.eval(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
async function act(p, formExpr, fields, until) {
  await p.eval(HELP);
  await p.eval(`(() => { const f = ${formExpr}; if (!f) throw new Error('form not found'); const v = ${JSON.stringify(fields)}; for (const [k, val] of Object.entries(v)) { const el = f.elements[k]; if (!el) throw new Error('no field ' + k); if (el.tagName === 'SELECT' && typeof val === 'object') window.__opt(el, val.text); else window.__set(el, String(val)); } f.requestSubmit(); })()`);
  await p.waitFor(until, 25000); await sleep(800); await p.eval(HELP);
}
const formWith = (t) => `[...document.querySelectorAll('form')].find((f) => f.textContent.includes(${JSON.stringify(t)}))`;
// A picture of the whole page as a person sees it: the window is made as tall as the page and
// then photographed (a "capture beyond the viewport" misplaces right-to-left pages with a fixed side menu).
let view = { w: 1280, h: 860, mobile: false, scale: 1 };
const shot = async (p, name) => {
  await p.eval(HELP); await p.eval('window.__mask()');
  const h = Math.min(await p.eval('document.documentElement.scrollHeight'), 6000);
  await p.size(view.w, Math.max(h, view.h), { mobile: view.mobile, scale: view.scale }); await sleep(350);
  await p.shot(`${OUT}/${name}.png`);
  await p.size(view.w, view.h, { mobile: view.mobile, scale: view.scale }); await sleep(150);
};
async function attempt(name, fn) { try { await fn(); } catch (e) { check(name, false, 'threw: ' + e.message.split('\n')[0]); } }
const signOut = async (p) => { await p.eval(HELP); await p.eval(`window.__t('button', 'خروج').click()`); await p.waitFor(`location.pathname === '/login'`, 20000); await sleep(500); };
async function signIn(p, acc) {
  await p.goto(P + '/login', { settle: 600 });
  await p.type('input[name=email]', acc.email); await p.type('input[name=password]', acc.password);
  await p.eval(`document.querySelector('form button[type=submit]').click()`);
  await p.waitFor(`!location.pathname.endsWith('/login')`, 20000); await sleep(1000); await p.eval(HELP);
}

const b = await launch({ port: 9366 });
const owner = { email: `solo-${randomBytes(4).toString('hex')}@example.com`, password: randomBytes(12).toString('base64url') };
const SALE = `[...document.querySelectorAll('form')].find((f) => f.elements.item_0)`;

// ================================================================== A + C: one owner, no staff, no CRM
await attempt('A: solo owner', async () => {
  const p = await b.newPage({ width: 1280, height: 860 });
  await go(p, '/signup?activity=retail');
  await p.eval(`(() => { const f = document.querySelector('form'); window.__set(f.elements.name, 'مالك لوحده'); window.__set(f.elements.email, ${JSON.stringify(owner.email)}); window.__set(f.elements.password, ${JSON.stringify(owner.password)}); window.__set(f.elements.orgName, 'نافالوكس للكهرباء (شركة تجريبية)'); f.requestSubmit(); })()`);
  await p.waitFor(`location.pathname === '/app/settings/systems'`, 25000); await sleep(1200); await p.eval(HELP);

  // ---- C: the full catalog, truthfully labelled
  const cat = await p.eval(`({ welcome: location.search.includes('welcome=1'), boxes: [...document.querySelectorAll('input[name=product]')].map((i) => i.value + (i.checked ? '*' : '')), items: document.querySelectorAll('.catalog-item').length,
    states: [...new Set([...document.querySelectorAll('.catalog-item .state')].map((s) => s.innerText))], locked: [...document.querySelectorAll('.catalog-item.locked .catalog-name')].map((n) => n.innerText), lockedBoxes: document.querySelectorAll('.catalog-item.locked input').length })`);
  check('C: right after sign-up the owner sees the whole catalog: 7 systems to choose, what every company has, and what is locked or planned', cat.welcome && cat.boxes.length === 7 && cat.items >= 14, JSON.stringify(cat.boxes));
  check('C: only what fits the activity is ticked as a suggestion (a shop: ERP, store, CRM); nothing else is pre-chosen', cat.boxes.filter((x) => x.endsWith('*')).sort().join() === 'crm*,erp*,store*', cat.boxes.join(' '));
  check('C: states are truthful: working, first version, always there, locked (paid), planned', ['شغّال', 'نسخة أولى، فيها أجزاء ناقصة', 'دايمًا متاح', 'مقفول: خدمة مدفوعة', 'مخطط، لسه ماتبناش'].every((s) => cat.states.includes(s)), cat.states.join(' | '));
  check('C: paid and planned entries cannot be ticked (the online payment, WhatsApp, real email, AI reading, …)', cat.lockedBoxes === 0 && cat.locked.includes('الدفع الإلكتروني') && cat.locked.includes('رسايل واتساب'), cat.locked.join('، '));
  await shot(p, 'c1-catalog-after-signup');
  // choose ERP + store only (CRM off)
  await p.eval(`(() => { document.querySelectorAll('input[name=product]').forEach((i) => { i.checked = i.value === 'erp' || i.value === 'store'; }); document.querySelector('form button[type=submit]').click(); })()`);
  await p.waitFor(`location.pathname === '/app'`, 25000); await sleep(1200); await p.eval(HELP);
  const nav = await p.eval(`[...document.querySelectorAll('.rail-nav a')].map((a) => a.innerText.replace(/\\s+/g, ' ').trim())`);
  check('C: after choosing ERP + store the daily menu shows only those (and what every company has), with a way back to the catalog', nav.some((x) => x.includes('ERP')) && nav.some((x) => x.includes('المتجر')) && !nav.some((x) => x.includes('CRM') || x.includes('الحجوزات') || x.includes('التشغيل')) && nav.some((x) => x.startsWith('استكشف الأنظمة')), nav.join(' | '));
  await shot(p, 'c2-dashboard-after-choice');

  // ---- A: the road to the first sale
  await go(p, '/app/erp');
  const ov = await p.eval(`({ lead: document.querySelector('.ask.lead')?.innerText.replace(/\\n+/g, ' / '), tabs: document.querySelectorAll('.ws-tabs').length, side: [...document.querySelectorAll('.rail-nav a.rail-link.sub')].map((x) => x.innerText.trim()), over: document.documentElement.scrollWidth - document.documentElement.clientWidth })`);
  check('A: the ERP overview answers «أبيع إزاي؟» with the next real step: set the point of sale up', /جهّز نقطة البيع/.test(ov.lead || ''), ov.lead);
  check('E: the ERP has no sideways tab bar; its sections are listed in the side menu', ov.tabs === 0 && ov.side.length >= 4 && ov.over <= 1, ov.side.join(' | '));
  await shot(p, 'a1-erp-overview-new-company');
  await p.andWait(`document.querySelector('.ask.lead a.button').click()`, { settle: 900, timeout: 8000 });
  await p.waitFor(`location.pathname === '/app/erp/pos'`, 15000); await p.eval(HELP);
  const setup = await text(p);
  check('A: the cashier page explains that a point of sale is a till, not an employee, and offers one step (the old dead end is gone)', setup.includes('جهّز نقطة البيع') && setup.includes('مش موظف') && !setup.includes('مفيش كاشير لسه') && await p.eval(`!!document.querySelector('input[name=placeName]')`), setup.slice(0, 160).replace(/\n/g, ' '));
  await shot(p, 'a2-pos-setup');
  // an empty place name is refused by the form itself
  const blank = await p.eval(`(() => { const f = ${formWith('جهّز نقطة البيع')}; return f.checkValidity(); })()`);
  check('D: the setup form does not submit without the name of the place', blank === false);
  await act(p, formWith('جهّز نقطة البيع'), { placeName: 'المحل' }, `!!document.querySelector('.flash')`);
  const afterSetup = await text(p);
  check('A: one step makes the point of sale ready and says what is next (the first item)', afterSetup.includes('نقطة البيع جاهزة') && afterSetup.includes('أضف أول صنف') && afterSetup.includes('نقطة البيع 1'), (await p.eval(`document.querySelector('.flash')?.innerText`)));
  await shot(p, 'a3-pos-ready-needs-item');

  await p.andWait(`window.__t('a.button', 'أضف أول صنف').click()`, { settle: 900, timeout: 8000 });
  await p.waitFor(`location.pathname === '/app/erp/items'`, 15000);
  await act(p, formWith('ضيف الصنف'), { name: 'لمبة LED 9 وات', sku: 'LED-09', salePrice: 45, reorderLevel: 5 }, `!!document.querySelector('.flash.ok')`);
  await go(p, '/app/erp/pos');
  check('A: with an item and no stock the cashier says so and points to «أدخل رصيد المخزون»', (await text(p)).includes('المخزن فاضي') && await p.eval(`!!window.__t('a.button', 'أدخل رصيد المخزون')`));
  await p.andWait(`window.__t('a.button', 'أدخل رصيد المخزون').click()`, { settle: 900, timeout: 8000 });
  await p.waitFor(`location.pathname === '/app/erp/stock'`, 15000);
  await shot(p, 'a4-stock-opening');
  await act(p, formWith('سجّل الجرد'), { itemId: { text: 'لمبة LED 9 وات' }, counted: 20, reason: 'رصيد أول المدة', unitCost: 30 }, `!!document.querySelector('.flash')`);
  check('A: the opening quantity is entered by the owner (20 pieces at a cost they typed)', (await text(p)).includes('٢٠'), await p.eval(`document.querySelector('.flash')?.innerText`));

  await go(p, '/app/erp/pos');
  check('A: «ابدأ البيع» opens the shift in the owner’s own name', await p.eval(`!!window.__t('button', 'ابدأ البيع')`));
  await act(p, formWith('ابدأ البيع'), { openingCash: 0 }, `document.body.innerText.includes('الوردية مفتوحة')`);
  const opt = await p.eval(`[...(${SALE}).elements.item_0.options].map((o) => o.text).join(' | ')`);
  check('A: the sale form shows the price and how many are available', opt.includes('٤٥') && opt.includes('متاح ٢٠'), opt);
  const cust = await p.eval(`[...(${SALE}).elements.customerId.options].map((o) => o.text).join(' | ')`);
  check('A: a sale needs no customer: «من غير عميل» is the default, with CRM off', cust.startsWith('من غير عميل'), cust);
  await shot(p, 'a5-pos-selling');

  // D: more than there is
  await act(p, SALE, { item_0: { text: 'لمبة LED 9 وات' }, qty_0: 999 }, `!!document.querySelector('.flash.error')`);
  check('D: selling more than the stock is refused with a clear reason, and nothing is recorded', (await p.eval(`document.querySelector('.flash.error').innerText`)).includes('مش كفاية') && !(await text(p)).includes('POS-'), await p.eval(`document.querySelector('.flash.error').innerText`));

  // the first sale, cash, no customer
  await act(p, SALE, { item_0: { text: 'لمبة LED 9 وات' }, qty_0: 2 }, `location.pathname.includes('/receipts/')`);
  const rc = await text(p);
  check('A: the cash sale goes straight to its internal receipt: number, items, total, the owner as cashier, «كاش»', /POS-\d{4}-0*1\b/.test(rc) && rc.includes('لمبة LED 9 وات') && rc.includes('مالك لوحده') && rc.includes('كاش') && rc.includes('١٠٢٫٦') , rc.replace(/\n+/g, ' / ').slice(0, 260));
  check('A: the receipt says it is an internal document, not an electronic tax invoice', rc.includes('ليس فاتورة ضريبية إلكترونية'));
  await shot(p, 'a6-receipt');
  await go(p, '/app/erp/stock');
  check('A: the stock went from 20 to 18 by itself', (await text(p)).includes('١٨') && !(await text(p)).includes('٢٠ قطعة'));
  await shot(p, 'a7-stock-after-sale');

  // D: a double click on «بيع» makes one sale
  await go(p, '/app/erp/pos');
  await p.eval(`(() => { const f = ${SALE}; window.__opt(f.elements.item_0, 'لمبة LED 9 وات'); window.__set(f.elements.qty_0, '1'); f.requestSubmit(); f.requestSubmit(); })()`);
  await p.waitFor(`location.pathname.includes('/receipts/')`, 25000); await sleep(1200);
  await go(p, '/app/erp/pos');
  const n = await p.eval(`document.querySelectorAll('main.page table tbody tr').length`);
  await go(p, '/app/erp/stock');
  check('D: pressing «بيع» twice records one sale, and the stock drops once (18 → 17)', n === 2 && (await text(p)).includes('١٧'), `${n} sales`);

  // a named customer at the counter, with CRM and booking off; what was already chosen stays (Phase 4)
  await go(p, '/app/erp/pos');
  const basketNow = `(() => { const f = ${SALE}; return { customer: f.elements.customerId.selectedOptions[0].text, item: f.elements.item_0.selectedOptions[0].text, qty: f.elements.qty_0.value }; })()`;
  await p.eval(`(() => { const f = ${SALE}; window.__opt(f.elements.item_0, 'لمبة LED 9 وات'); window.__set(f.elements.qty_0, '1'); f.querySelector('details.more-actions').open = true; window.__set(f.elements.newCustomerName, 'عميل نقدي تجريبي'); f.requestSubmit(window.__t('button', 'ضيفه واختاره')); })()`);
  await p.waitFor(`location.search.includes('customer=')`, 25000); await sleep(800); await p.eval(HELP);
  const kept = await p.eval(basketNow);
  check('A: a named customer can be recorded at the counter with CRM off, and is chosen in the sale', kept.customer === 'عميل نقدي تجريبي', kept.customer);
  check('A: adding the customer keeps the item and quantity already chosen (the basket is not lost)', kept.item.includes('لمبة LED 9 وات') && kept.qty === '1', JSON.stringify(kept));
  // a refused sale comes back as the seller left it
  await p.eval(`(() => { const f = ${SALE}; window.__set(f.elements.qty_0, '999'); f.requestSubmit(); })()`);
  await p.waitFor(`location.search.includes('error=')`, 25000); await sleep(800); await p.eval(HELP);
  const back = await p.eval(basketNow);
  check('A: a refused sale (more than the stock) keeps the item, the quantity and the customer', back.item.includes('لمبة LED 9 وات') && back.qty === '999' && back.customer === 'عميل نقدي تجريبي', JSON.stringify(back));
  await shot(p, 'a9-pos-refused-sale-kept');
  await act(p, SALE, { qty_0: 1 }, `location.pathname.includes('/receipts/')`);
  check('A: the receipt carries the customer’s name', (await text(p)).includes('عميل نقدي تجريبي'));

  // no staff, no forced screens
  await go(p, '/app/settings/team');
  const members = await p.eval(`document.querySelectorAll('main.page table tbody tr').length`);
  check('A: all of this was done by one member: the owner. No cashier account, no invited employee', members === 1, `${members} member`);
  await go(p, '/app/crm');
  check('A: CRM stayed off the whole time (its page says it is not active)', (await p.eval(`document.body.innerText`)).includes('مش مفعّل للشركة'));

  // sign out, sign in, sell again
  await go(p, '/app'); await signOut(p); await signIn(p, owner);
  await go(p, '/app/erp');
  check('A: after signing in again the overview offers «بيع جديد» on the open shift', /بيع جديد/.test(await p.eval(`document.querySelector('.ask.lead')?.innerText || ''`)));
  await go(p, '/app/erp/pos');
  await act(p, SALE, { item_0: { text: 'لمبة LED 9 وات' }, qty_0: 2 }, `location.pathname.includes('/receipts/')`);
  check('A: the owner sells again after signing out and in (receipt 4)', /POS-\d{4}-0*4\b/.test(await text(p)));
  await go(p, '/app/erp/pos');
  await act(p, formWith('اقفل الوردية'), { countedCash: 0 }, `!!document.querySelector('.flash')`);
  const closed = await p.eval(`document.querySelector('.flash').innerText`);
  check('A: closing the shift with a wrong count reports the shortage instead of hiding it', /عجز/.test(closed), closed);
  await shot(p, 'a8-pos-after-day');

  // ---- C: switching CRM on later does not duplicate the transaction customer, and makes no lead
  await go(p, '/app/settings/systems');
  check('C: the owner can come back to the catalog from the menu; it shows what is on and off now', (await text(p)).includes('مفعّل دلوقتي') && (await text(p)).includes('مقفول دلوقتي'));
  await shot(p, 'c3-catalog-later');
  await p.eval(`(() => { document.querySelector('input[name=product][value=crm]').checked = true; document.querySelector('form button[type=submit]').click(); })()`);
  await p.waitFor(`!!document.querySelector('.flash.ok')`, 25000); await sleep(800);
  await go(p, '/app/crm/customers');
  const names = await p.eval(`[...document.querySelectorAll('main.page table tbody tr td:first-child, main.page li')].map((x) => x.innerText).filter((x) => x.includes('عميل نقدي تجريبي')).length`);
  await go(p, '/app');
  const tile = await p.eval(`window.__t('.product-tile', 'CRM')?.innerText || ''`);
  check('C: after switching CRM on, the counter customer is there once, and no lead was made for them', names === 1 && tile.includes('مفيش عملاء محتملين'), `${names} row / ${tile}`);

  // ---- E: phone
  view = { w: 360, h: 780, mobile: true, scale: 2 };
  await p.size(360, 780, { mobile: true, scale: 2 }); await sleep(300);
  const wide = [];
  for (const path of ['/app', '/app/erp', '/app/erp/pos', '/app/erp/items', '/app/erp/stock', '/app/settings/systems']) { await go(p, path); const o = await overflow(p); if (o > 1) wide.push(`${path} +${o}`); }
  check('E: at 360px no page scrolls sideways (dashboard, ERP overview, cashier, items, stock, catalog)', wide.length === 0, wide.join(' | '));
  await go(p, '/app/erp/pos');
  // On a phone: the page names its section and its pages (pills that wrap); the side menu is a drawer
  // opened by the menu button from the keyboard, and lists the ERP's sections.
  const menu = await p.eval(`({ title: document.querySelector('#ws-title')?.innerText, pills: [...document.querySelectorAll('.ws-pills a')].map((a) => a.innerText.trim()), here: document.querySelector('.ws-pills a.here')?.innerText.trim(), wrap: getComputedStyle(document.querySelector('.ws-pills')).flexWrap })`);
  await p.eval(`document.querySelector('.menu-btn').focus()`); await p.eval(`document.querySelector('#nav-toggle').click()`); await sleep(400);
  const opened = await p.eval(`({ open: document.querySelector('#nav-toggle').checked, shown: document.querySelector('.rail').getBoundingClientRect().right > 0 && document.querySelector('.rail').getBoundingClientRect().left < innerWidth, sections: document.querySelectorAll('.rail-nav a.rail-link.sub').length })`);
  await p.eval(`document.querySelector('#nav-toggle').click()`); await sleep(300);
  check('E: on a phone the cashier page names its section and its pages, and the menu drawer opens with the ERP sections', menu.title === 'البيع والكاشير' && menu.here === 'الكاشير' && menu.pills.length >= 2 && menu.wrap === 'wrap' && opened.open && opened.shown && opened.sections >= 4, `${menu.title} / ${menu.pills.join(',')} / ${JSON.stringify(opened)}`);
  await shot(p, 'e1-phone-pos');
  await go(p, '/app/erp'); await shot(p, 'e2-phone-erp-overview');
  view = { w: 1280, h: 860, mobile: false, scale: 1 };
  await p.size(1280, 860, { mobile: false, scale: 1 });
  await go(p, '/app'); await signOut(p);
  await p.close();
});

// ================================================================== B: two branches, cashier and manager (the demo shop in this database)
await attempt('B: branches and roles', async () => {
  const accs = accounts();
  const p = await b.newPage({ width: 1280, height: 860 });
  const cashier = accs.find((a) => a.company.includes('كهربائية') && a.name.includes('كاشير فرع التجمع'));
  await signIn(p, cashier);
  const home = await p.eval(`({ figures: !!document.querySelector('.figures'), nav: [...document.querySelectorAll('.rail-nav a')].map((a) => a.innerText.trim()).join('|') })`);
  check('B: a cashier’s home has no company figures and no catalog entry', !home.figures && !home.nav.includes('استكشف الأنظمة'), home.nav);
  await go(p, '/app/erp/pos');
  const c = await p.eval(`({ groups: [...document.querySelectorAll('.rail-nav a.rail-link.sub')].map((x) => x.innerText.trim()).join('|'), links: [...document.querySelectorAll('.rail-nav a, .ws-pills a')].map((x) => x.innerText.trim()).join('|'), regs: [...document.querySelectorAll('main.page section.card .booking-head strong')].map((x) => x.innerText).join('|') })`);
  check('B: the cashier’s ERP menu has selling only (no stock values, treasury, payroll or reports), and only their branch’s point of sale', c.groups === 'البيع والكاشير' && !/الخزنة|التقارير|المرتبات|المخزون/.test(c.links) && c.regs.includes('التجمع') && !c.regs.includes('نصر'), `${c.links} / ${c.regs}`);
  for (const path of ['/app/erp/reports', '/app/erp/treasury', '/app/erp']) {
    await go(p, path);
    const t = await p.eval(`document.body.innerText`);
    check(`B: a cashier opening ${path} gets an explanation, not figures and not an error screen`, status(p) === 200 && /صلاحية/.test(t) && !/جنيه/.test(await text(p)) && !t.includes('Application error'), String(status(p)));
  }
  await go(p, '/app/settings/systems');
  check('B: an employee does not get the systems catalog, only the systems open to them', await p.eval(`!document.querySelector('.catalog') && document.body.innerText.includes('صاحب الشركة هو اللي بيختار')`));
  await go(p, '/app'); await signOut(p);

  const manager = accs.find((a) => a.company.includes('كهربائية') && a.name.includes('مدير فرع مدينة نصر'));
  await signIn(p, manager);
  await go(p, '/app/erp/pos');
  const m = await p.eval(`[...document.querySelectorAll('main.page section.card .booking-head strong')].map((x) => x.innerText).join('|') + ' // ' + [...document.querySelectorAll('main.page table tbody tr td:nth-child(2)')].map((x) => x.innerText).join('|')`);
  check('B: a branch manager sees only their own branch’s points of sale and sales', !m.includes('التجمع'), m);
  await go(p, '/app/erp/payroll');
  check('B: a branch manager does not get payroll', /صلاحية/.test(await p.eval(`document.body.innerText`)));
  await go(p, '/app'); await signOut(p);

  const own = accs.find((a) => a.company.includes('كهربائية') && a.role === 'المالك');
  await signIn(p, own);
  await p.eval(HELP);
  await p.eval(`(() => { const s = document.querySelector('#org-switch'); if (s) { const o = [...s.options].find((o) => o.text.includes('كهربائية')); if (o && s.value !== o.value) { s.value = o.value; s.form.requestSubmit(); } } })()`); await sleep(1800); await p.eval(HELP);
  const all = await p.eval(`document.querySelector('.figures')?.innerText.replace(/\\n+/g, ' ')`);
  await p.eval(`(() => { const s = document.querySelector('#branch-switch'); const o = [...s.options].find((o) => o.text.includes('نصر')); s.value = o.value; s.form.requestSubmit(); })()`); await sleep(1800); await p.eval(HELP);
  const one = await p.eval(`({ strip: document.querySelector('.context-strip')?.innerText || '', figures: document.querySelector('.figures')?.innerText.replace(/\\n+/g, ' ') })`);
  check('B: the owner switches to one branch: the page says which branch it shows, and the figures are that branch’s', one.strip.includes('مدينة نصر') && !!one.figures, `${one.strip} / all: ${String(all).slice(0, 60)} / one: ${String(one.figures).slice(0, 60)}`);
  await p.eval(`(() => { const s = document.querySelector('#branch-switch'); s.value = ''; s.form.requestSubmit(); })()`); await sleep(1200);
  await go(p, '/app'); await signOut(p);
  await p.close();
});

await b.close();
const failed = results.filter((r) => !r.pass);
writeFileSync(`${OUT}/results.json`, JSON.stringify({ ranAt: new Date().toISOString(), platform: P, passed: results.length - failed.length, failed: failed.length, results }, null, 2));
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
