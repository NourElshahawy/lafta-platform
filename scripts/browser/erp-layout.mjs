// Layout audit of EVERY ERP page (founder direction 2026-11-17, second review): not only «no button on
// a field», but what an owner would see as cramped, cut or unbalanced. A company with real operations is
// made through the screens first (items with stock, a received and billed purchase, a cash sale, a sale
// on credit, a collection, a return, an import file), so the forms that only appear with data are there.
//
//   PLATFORM_URL=http://localhost:<port> CHECKS_DATABASE_URL=<app role url of lafta_acceptance_checks…> LAYOUT_OUT=<dir> node scripts/browser/erp-layout.mjs
//   LAYOUT_VIEWS=desktop,phone   (optional: a subset of the views)
//
// Per page and view, every visible form is measured (folded sections opened):
//   touch      a button and a field, two fields, or two buttons closer than 8px (6px for buttons)
//   overlap    any of them on top of another
//   misalign   fields side by side whose boxes do not share a bottom line (± 2px)
//   cut        a select's chosen text or a field's placeholder wider than the field
//   wrap       a button's text on more than one line; a label of more than 2 lines; a heading of more than 3
//   tiny       a select narrower than 140px or a text field narrower than 90px (not in a table)
//   narrow     an operational form narrower than 92% of the space it sits in (desktop and tablet)
//   outside    a form or a field beyond its container or the page; the page scrolling sideways
//   crushed    text on four lines or more in a box under 70px wide (a word broken into letters, a squeezed cell)
//   flush      a form closer than 10px to the block before or after it (a filter glued to its table)
//   stretched  a field of a short line (a filter) wider than 420px on a wide screen (a sentence field, label.full: 720px)
// A finding names the page, the view, the form (its heading) and the elements. Screenshots of every page
// in every view are kept for the visual review.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { launch } from './cdp.mjs';

const P = process.env.PLATFORM_URL || 'http://localhost:3450';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('this check only talks to a local app');
if (!process.env.CHECKS_DATABASE_URL) throw new Error('CHECKS_DATABASE_URL is needed');
const OUT = process.env.LAYOUT_OUT || './layout-out';
const SHOTS = process.env.LAYOUT_SHOTS !== '0';
mkdirSync(OUT, { recursive: true });
const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, pass, detail = '') => { results.push({ name, pass: !!pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + String(detail).slice(0, 900) : ''}`); };
const HELP = `window.__set = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
window.__t = (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.innerText.includes(text)); true`;
const acc = JSON.parse(execFileSync(process.execPath, [tsxCli, 'scripts/browser/check-company.ts', `محل المراجعة ${Math.random().toString(16).slice(2, 8)}`], { env: { ...process.env, DATABASE_URL: process.env.CHECKS_DATABASE_URL }, encoding: 'utf8' }).trim().split('\n').at(-1));

const ALL_VIEWS = [
  { name: 'desktop', w: 1280, h: 900, scale: 1, mobile: false },
  { name: 'tablet', w: 820, h: 1180, scale: 2, mobile: true },
  { name: 'phone', w: 390, h: 844, scale: 3, mobile: true },
  { name: 'zoom125', w: 1024, h: 720, scale: 1.25, mobile: false },
  { name: 'zoom150', w: 853, h: 600, scale: 1.5, mobile: false },
];
const VIEWS = process.env.LAYOUT_VIEWS ? ALL_VIEWS.filter((v) => process.env.LAYOUT_VIEWS.split(',').includes(v.name)) : ALL_VIEWS;

/** Measures every form of the page. Runs in the page. */
const MEASURE = `(() => {
  document.querySelectorAll('main details').forEach((d) => { d.open = true; });
  const R = (e) => e.getBoundingClientRect();
  const visible = (e) => { const b = R(e); if (b.width < 2 || b.height < 2) return false; for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x); if (s.display === 'none' || s.visibility === 'hidden') return false; } return true; };
  const inTable = (e) => !!e.closest('table, .collect-table');
  const main = document.querySelector('main') || document.body;
  const M = R(main);
  const ctx = document.createElement('canvas').getContext('2d');
  const textW = (el, text) => { const s = getComputedStyle(el); ctx.font = s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily; return ctx.measureText(text).width; };
  const lines = (el) => { const fs = parseFloat(getComputedStyle(el).fontSize); const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const tops = []; let n; while ((n = w.nextNode())) { if (!n.textContent.trim()) continue; const r = document.createRange(); r.selectNodeContents(n); for (const x of r.getClientRects()) if (x.width > 1) tops.push(x.top); } tops.sort((a, b) => a - b); let count = 0, last = -1e9; for (const t of tops) { if (t - last > fs * 0.8) { count++; last = t; } } return Math.max(1, count); };
  const name = (e) => (e.name || e.getAttribute('aria-label') || e.innerText || e.tagName).trim().replace(/\\s+/g, ' ').slice(0, 28);
  const found = [];
  const add = (kind, form, what, n) => found.push({ kind, form, what, n });
  const gapOf = (A, B) => Math.max(B.left - A.right, A.left - B.right, B.top - A.bottom, A.top - B.bottom);
  const forms = [...document.querySelectorAll('main form')].filter(visible);
  for (const f of forms) {
    const title = (f.querySelector('h3,h2,legend')?.innerText || f.closest('section,.card')?.querySelector('h2,h3')?.innerText || f.getAttribute('class') || 'form').trim().slice(0, 34);
    const fields = [...f.querySelectorAll('input:not([type=hidden]):not([type=radio]):not([type=checkbox]), select, textarea')].filter(visible);
    const buttons = [...f.querySelectorAll('button, a.button')].filter(visible);
    for (const b of buttons) for (const x of fields) { const g = gapOf(R(b), R(x)); if (g < 0) add('overlap', title, name(b) + ' / ' + name(x), Math.round(g)); else if (g < 8) add('touch', title, name(b) + ' / ' + name(x), Math.round(g)); }
    for (let i = 0; i < fields.length; i++) for (let j = i + 1; j < fields.length; j++) {
      const A = R(fields[i]), B = R(fields[j]); const g = gapOf(A, B);
      if (g < 0) add('overlap', title, name(fields[i]) + ' / ' + name(fields[j]), Math.round(g)); else if (g < 8) add('touch', title, name(fields[i]) + ' / ' + name(fields[j]), Math.round(g));
      // side by side (overlapping vertically): the boxes share their bottom line
      const vOverlap = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
      if (vOverlap > 8 && !inTable(fields[i]) && Math.abs(A.bottom - B.bottom) > 2 && Math.abs(A.height - B.height) < 6) add('misalign', title, name(fields[i]) + ' / ' + name(fields[j]), Math.round(A.bottom - B.bottom));
    }
    for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) { const g = gapOf(R(buttons[i]), R(buttons[j])); if (g < 6) add(g < 0 ? 'overlap' : 'touch', title, name(buttons[i]) + ' / ' + name(buttons[j]), Math.round(g)); }
    for (const x of fields) {
      const B = R(x);
      if (x.tagName === 'SELECT') {
        const t = x.selectedOptions[0]?.text || '';
        if (t && textW(x, t) + 44 > x.clientWidth + 1) add('cut', title, 'select ' + name(x) + ': «' + t.slice(0, 24) + '»', Math.round(textW(x, t) + 44 - x.clientWidth));
        if (!inTable(x) && B.width < 140) add('tiny', title, 'select ' + name(x), Math.round(B.width));
      } else {
        const ph = x.getAttribute('placeholder');
        const s = getComputedStyle(x);
        if (ph && !x.value && x.type !== 'date' && textW(x, ph) + parseFloat(s.paddingLeft) + parseFloat(s.paddingRight) > x.clientWidth + 1) add('cut', title, 'placeholder «' + ph.slice(0, 26) + '»', Math.round(textW(x, ph) + parseFloat(s.paddingLeft) + parseFloat(s.paddingRight) - x.clientWidth));
        if (!inTable(x) && x.type !== 'file' && B.width < 90) add('tiny', title, 'field ' + name(x), Math.round(B.width));
      }
      const host = x.closest('form') || main; const H = R(host);
      // a field in a table scrolls with its table (.table-wrap), not out of the page
      if (!x.closest('.table-wrap') && (B.right > H.right + 1 || B.left < H.left - 1)) add('outside', title, 'field ' + name(x), Math.round(Math.max(B.right - H.right, H.left - B.left)));
    }
    for (const b of buttons) if (lines(b) > 1 && !b.closest('table')) add('wrap', title, 'button «' + name(b) + '» on ' + lines(b) + ' lines', lines(b));
    for (const l of f.querySelectorAll('label')) {
      if (!visible(l)) continue;
      const own = [...l.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
      if (!own || own.length < 4) continue;
      const r = document.createRange(); const tn = [...l.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()); r.selectNodeContents(tn);
      const rects = [...r.getClientRects()].filter((x) => x.width > 1); const rows = new Set(rects.map((x) => Math.round(x.top))).size;
      if (rows > 2) add('wrap', title, 'label «' + own.slice(0, 26) + '» on ' + rows + ' lines', rows);
    }
    const FB = R(f);
    const sib = (e, dir) => { let x = e; while ((x = dir < 0 ? x.previousElementSibling : x.nextElementSibling)) if (visible(x) && !['INPUT', 'SCRIPT'].includes(x.tagName)) return x; return null; };
    for (const [dir, other] of [[-1, sib(f, -1)], [1, sib(f, 1)]]) { if (!other || f.closest('table, li, .row-actions, .booking-actions')) continue; const O = R(other); const g = dir < 0 ? FB.top - O.bottom : O.top - FB.bottom; if (g < 10 && Math.min(FB.right, O.right) - Math.max(FB.left, O.left) > 40) add('flush', title, (dir < 0 ? 'after ' : 'before ') + other.tagName.toLowerCase() + (other.className ? '.' + String(other.className).split(' ')[0] : ''), Math.round(g)); }
    if (!f.classList.contains('card') && f.classList.contains('inline-form') && window.innerWidth >= 700) for (const x of fields) if (R(x).width > (x.closest('label.full') ? 720 : 420)) add('stretched', title, 'field ' + name(x) + ' ' + Math.round(R(x).width) + 'px in a short line', Math.round(R(x).width));
    if (!f.closest('.table-wrap') && (FB.right > M.right + 1 || FB.left < M.left - 1)) add('outside', title, 'form', Math.round(Math.max(FB.right - M.right, M.left - FB.left)));
    // an operational form (two fields or more, a card or a stack) uses the space it is given
    const parent = f.parentElement; const PB = R(parent); const ps = getComputedStyle(parent);
    const room = PB.width - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight);
    const operational = fields.length >= 2 && (f.classList.contains('card') || f.classList.contains('stack') || f.classList.contains('sale-form')) && !f.closest('.settings-shell, main.auth, .choice-option, table');
    if (operational && window.innerWidth >= 700 && room > 500 && FB.width < room * 0.92) add('narrow', title, 'form ' + Math.round(FB.width) + 'px of ' + Math.round(room) + 'px', Math.round(FB.width / room * 100));
  }
  // text crushed into a narrow box: four lines or more at under 70px (a word broken into letters, a squeezed cell)
  for (const e of document.querySelectorAll('main p, main caption, main td, main th, main li, main label, main span, main a, main strong, main h1, main h2, main h3, main h4')) {
    if (!visible(e)) continue; const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
    if (own.length < 8) continue; const w = R(e).width; if (w >= 70) continue; const n = lines(e);
    if (n >= 4) add('crushed', 'page', e.tagName.toLowerCase() + ' «' + own.slice(0, 24) + '» ' + Math.round(w) + 'px on ' + n + ' lines', n);
  }
  for (const h of document.querySelectorAll('main h1, main h2, main h3')) { if (!visible(h)) continue; const n = lines(h); if (n > 3) add('wrap', 'page', 'heading «' + h.innerText.slice(0, 30) + '» on ' + n + ' lines', n); }
  const scroll = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (scroll > 1) add('outside', 'page', 'sideways scroll', scroll);
  return { found, forms: forms.length, title: document.querySelector('main h1')?.innerText?.slice(0, 40) || '', error: /مش قادرين نعرض الصفحة دي|Application error|Internal Server Error/.test(document.body.innerText) };
})()`;

const b = await launch({ port: 9800 + Math.floor(Math.random() * 150) });
let p;
const go = async (path) => { await p.goto(P + path, { settle: 900 }); await p.eval(HELP); };
const submit = async (expr) => { await p.andWait(expr, { settle: 1200, timeout: 45000 }); await p.eval(HELP); };
const here = () => p.eval('location.pathname');
const setup = [];
const step = async (name, fn) => { try { await fn(); setup.push([name, 'ok']); } catch (e) { setup.push([name, 'FAIL ' + e.message.split('\n')[0].slice(0, 160)]); } };
const found = { cashSale: null, creditInvoice: null, receipt: null, ret: null, item: null, batch: null };

try {
  p = await b.newPage({ width: 1280, height: 900 });
  await go('/login');
  await p.eval(`(() => { const f = document.querySelector('form'); window.__set(f.elements.email, ${JSON.stringify(acc.email)}); window.__set(f.elements.password, ${JSON.stringify(acc.password)}); })()`);
  await sleep(300); await p.eval(`document.querySelector('form button[type=submit]').click()`);
  await p.waitFor(`location.pathname === '/app'`, 40000); await sleep(800);

  // ---- a shop with real operations, through its own screens
  await step('two items with the stock the shop has', async () => {
    await go('/app/erp/items');
    for (const [n, cost, price] of [['لمبة LED 12 وات موفرة للطاقة', '30', '45'], ['شريط كهرباء عازل', '8', '15']]) {
      await submit(`(() => { const f = document.querySelector('form.item-form'); window.__set(f.elements.name, ${JSON.stringify(n)}); window.__set(f.elements.refCost, '${cost}'); window.__set(f.elements.salePrice, '${price}'); if (f.elements.openingQty) window.__set(f.elements.openingQty, '40'); f.requestSubmit(); })()`);
    }
    found.item = await p.eval(`[...document.querySelectorAll('a[href^="/app/erp/items/"]')].map((a) => a.getAttribute('href')).find((h) => /items\\/[0-9a-f-]{36}$/.test(h)) || null`);
  });
  await step('a second warehouse', async () => {
    await go('/app/erp/stock');
    await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.name && x.elements.branchId); window.__set(f.elements.name, 'المخزن التاني'); f.requestSubmit(); })()`);
  });
  await step('a supplier; an order approved, received and billed', async () => {
    await go('/app/erp/purchases');
    await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.name && x.elements.phone); window.__set(f.elements.name, 'شركة النور للتوريدات'); window.__set(f.elements.phone, '01055555555'); f.requestSubmit(); })()`);
    await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.supplierId); window.__set(f.elements.item_0, f.elements.item_0.options[1].value); window.__set(f.elements.qty_0, '5'); window.__set(f.elements.cost_0, '30'); f.requestSubmit(); })()`);
    await submit(`[...document.querySelectorAll('form')].find((x) => x.elements.poId && /اعتمد/.test(x.innerText)).requestSubmit()`);
    await submit(`[...document.querySelectorAll('form')].find((x) => x.elements.poId && /استلم/.test(x.innerText)).requestSubmit()`);
    await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.supplierRef); window.__set(f.elements.supplierRef, 'F-100'); f.requestSubmit(); })()`);
  });
  await step('a customer', async () => {
    await go('/app/customers');
    await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.name && x.elements.phone); window.__set(f.elements.name, 'منى عبد الرحمن'); window.__set(f.elements.phone, '01011112222'); f.requestSubmit(); })()`);
  });
  const SALE = `[...document.querySelectorAll('form')].find((f) => f.elements.item_0)`;
  await step('the tax answer, the drawer, a cash sale', async () => {
    await go('/app/erp/pos');
    if (await p.eval(`!!document.querySelector('.vat-answers')`)) await submit(`document.querySelector('.vat-answers button[value=not_registered]').click()`);
    if (await p.eval(`!!document.querySelector('input[name=openingCash]')`)) await submit(`(() => { const f = document.querySelector('input[name=openingCash]').form; window.__set(f.elements.openingCash, '100'); f.requestSubmit(); })()`);
    await p.eval(`(() => { const f = ${SALE}; window.__set(f.elements.item_0, f.elements.item_0.options[1].value); window.__set(f.elements.qty_0, '2'); })()`); await sleep(300);
    await submit(`window.__t('button', 'تأكيد البيع').click()`);
    found.cashSale = await here();
    if (!/receipts\//.test(found.cashSale)) throw new Error('no receipt after the sale: ' + found.cashSale);
  });
  await step('a sale on credit to the customer', async () => {
    await go('/app/erp/pos');
    await p.eval(`(() => { const f = ${SALE}; const c = [...f.elements.customerId.options].find((o) => o.text.includes('منى')); window.__set(f.elements.customerId, c.value); window.__set(f.elements.item_0, f.elements.item_0.options[1].value); window.__set(f.elements.method, 'credit'); })()`); await sleep(400);
    await submit(`window.__t('button', 'تأكيد البيع').click()`);
    found.creditInvoice = await p.eval(`document.querySelector('a[href^="/app/erp/invoices/"]')?.getAttribute('href') || null`);
  });
  await step('a collection from the customer', async () => {
    await go('/app/erp/collections');
    const pick = await p.eval(`document.querySelector('a[href*="/app/erp/collections?customer="]')?.getAttribute('href') || null`);
    if (!pick) throw new Error('no customer to collect from');
    found.collectFor = pick;
    await go(pick);
    const ok = await p.eval(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.amount && x.elements.customerId); if (!f) return false; if (f.elements.customerId.tagName === 'SELECT') { const c = [...f.elements.customerId.options].find((o) => o.text.includes('منى')); if (c) window.__set(f.elements.customerId, c.value); } return true; })()`);
    if (!ok) throw new Error('no collection form');
    await sleep(600);
    await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.amount && x.elements.customerId); window.__set(f.elements.amount, '10'); if (f.elements.method) window.__set(f.elements.method, 'cash'); const a = [...f.elements].find((e) => /^alloc_/.test(e.name)); if (a) window.__set(a, '10'); f.requestSubmit(); })()`);
    found.receipt = await p.eval(`document.querySelector('a[href^="/app/erp/collections/receipts/"]')?.getAttribute('href') || (location.pathname.includes('/receipts/') ? location.pathname : null)`);
  });
  await step('a return of the cash sale', async () => {
    const saleId = found.cashSale.split('/').pop().split('?')[0];
    await go(`/app/erp/returns/new?kind=pos_sale&source=${saleId}`);
    found.returnNew = `/app/erp/returns/new?kind=pos_sale&source=${saleId}`;
    await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.reason); [...f.elements].filter((e) => /^qty_/.test(e.name)).forEach((e) => window.__set(e, '1')); window.__set(f.elements.reason, 'العميل غيّر رأيه'); f.requestSubmit(); })()`);
    found.ret = await p.eval(`location.pathname.match(/returns\\/[0-9a-f-]{36}/) ? location.pathname : (document.querySelector('a[href^="/app/erp/returns/"]:not([href*="new"])')?.getAttribute('href') || null)`);
  });
  await step('an import file', async () => {
    await go('/app/erp/import');
    await p.eval(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.file); const dt = new DataTransfer(); dt.items.add(new File(['اسم الصنف,سعر البيع,باركود\\nشاي,10,0622100\\n'], 'أصناف.csv', { type: 'text/csv' })); f.elements.file.files = dt.files; })()`);
    await submit(`[...document.querySelectorAll('form')].find((x) => x.elements.file).requestSubmit()`);
    found.batch = await here();
  });
  for (const [n, s] of setup) check(`setup: ${n}`, s === 'ok', s === 'ok' ? '' : s);

  const PAGES = [
    '/app', '/app/erp', '/app/erp/items', found.item, '/app/erp/stock', '/app/erp/purchases', '/app/erp/pos', found.cashSale,
    '/app/erp/sales', found.creditInvoice, '/app/erp/collections', found.collectFor, found.receipt, '/app/erp/returns', found.returnNew, found.ret,
    '/app/erp/approvals', '/app/erp/expenses', '/app/erp/treasury', '/app/erp/reports', '/app/erp/payroll', '/app/erp/assets',
    '/app/erp/manufacturing', '/app/erp/import', found.batch, '/app/customers', '/app/settings/company', '/app/settings/team',
    '/app/settings/systems', '/app/notifications',
  ].filter(Boolean);
  const unique = [...new Set(PAGES)];
  const report = [];
  for (const v of VIEWS) {
    await p.size(v.w, v.h, { mobile: v.mobile, scale: v.scale });
    for (const path of unique) {
      await go(path);
      const m = await p.eval(MEASURE);
      const label = path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id');
      report.push({ view: v.name, page: label, forms: m.forms, title: m.title, found: m.found, error: m.error });
      const ok = m.found.length === 0 && !m.error;
      const kinds = [...new Set(m.found.map((x) => x.kind))].join(',');
      check(`${v.name} ${label}: ${m.forms} forms${ok ? '' : ' — ' + kinds}`, ok, ok ? '' : JSON.stringify(m.found.slice(0, 6)));
      if (SHOTS) {
        const h = Math.min(await p.eval('document.documentElement.scrollHeight'), 9000);
        await p.size(v.w, Math.max(h, v.h), { mobile: v.mobile, scale: Math.min(v.scale, 1.5) }); await sleep(300);
        await p.shot(`${OUT}/${v.name}--${label.replace(/^\/app\/?/, '').replace(/[/?=&:]+/g, '_') || 'home'}.png`);
        await p.size(v.w, v.h, { mobile: v.mobile, scale: v.scale });
      }
    }
  }
  writeFileSync(`${OUT}/report.json`, JSON.stringify({ pages: unique.map((x) => x.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')), setup, report }, null, 1));
} catch (e) {
  check('layout audit', false, 'threw: ' + e.message.split('\n')[0]);
} finally {
  await b.close();
}
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
