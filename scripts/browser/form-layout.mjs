// Browser check of the shared form layout (founder direction 2026-11-17): on every page with forms, at
// desktop, tablet, phone and browser zoom 125% / 150%, no button overlaps or touches a field, every
// form stays inside the content (no sideways scroll), and screenshots are kept for review.
//   PLATFORM_URL=http://localhost:<port> CHECKS_DATABASE_URL=<app role url of lafta_acceptance_checks…> LAYOUT_OUT=<dir> node scripts/browser/form-layout.mjs
// The company is made by check-company.ts; one item and a second warehouse are added through the forms.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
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
const check = (name, pass, detail = '') => { results.push({ name, pass: !!pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + String(detail).slice(0, 400) : ''}`); };
const HELP = `window.__set = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }; true`;
const acc = JSON.parse(execFileSync(process.execPath, [tsxCli, 'scripts/browser/check-company.ts', `محل تنسيق ${Math.random().toString(16).slice(2, 8)}`], { env: { ...process.env, DATABASE_URL: process.env.CHECKS_DATABASE_URL }, encoding: 'utf8' }).trim().split('\n').at(-1));

// Desktop, tablet, phone, and a 1280px desktop at browser zoom 125% and 150% (fewer CSS pixels, scaled).
const VIEWS = [
  { name: 'desktop', w: 1280, h: 900, scale: 1, mobile: false },
  { name: 'tablet', w: 820, h: 1180, scale: 2, mobile: true },
  { name: 'phone', w: 390, h: 844, scale: 3, mobile: true },
  { name: 'zoom125', w: 1024, h: 720, scale: 1.25, mobile: false },
  { name: 'zoom150', w: 853, h: 600, scale: 1.5, mobile: false },
];
const PAGES = ['/app/erp/stock', '/app/erp/items', '/app/erp/purchases', '/app/erp/pos', '/app/erp/sales', '/app/erp/collections', '/app/erp/treasury', '/app/customers', '/app/erp/import'];

/** Every form on the page: its buttons against its fields (overlap, or closer than 8px), and the page width. */
const MEASURE = `(() => {
  // Folded sections («تفاصيل أكتر», «إعدادات متقدمة») are opened, so their fields are measured too.
  document.querySelectorAll('main details').forEach((d) => { d.open = true; });
  const r = (e) => e.getBoundingClientRect();
  const visible = (e) => { const b = r(e); const s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const problems = [];
  for (const f of document.querySelectorAll('main form')) {
    const fields = [...f.querySelectorAll('input:not([type=hidden]):not([type=radio]):not([type=checkbox]), select, textarea')].filter(visible);
    const buttons = [...f.querySelectorAll('button, a.button')].filter(visible);
    for (const b of buttons) for (const x of fields) {
      const A = r(b), B = r(x);
      const gapX = Math.max(B.left - A.right, A.left - B.right), gapY = Math.max(B.top - A.bottom, A.top - B.bottom);
      const gap = Math.max(gapX, gapY);
      if (gap < 8) problems.push({ form: (f.querySelector('h3,h2')?.innerText || f.getAttribute('action') || f.className).slice(0, 40), button: b.innerText.trim().slice(0, 30), field: (x.name || x.tagName), gap: Math.round(gap) });
    }
    const fb = r(f), main = document.querySelector('main') || document.body;
    if (fb.right > r(main).right + 1 || fb.left < r(main).left - 1) problems.push({ form: f.className, overflow: Math.round(Math.max(fb.right - r(main).right, r(main).left - fb.left)) });
  }
  return { problems, scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth, forms: document.querySelectorAll('main form').length };
})()`;

const b = await launch({ port: 9800 + Math.floor(Math.random() * 150) });
let p;
const go = async (path) => { await p.goto(P + path, { settle: 900 }); await p.eval(HELP); };
const submit = async (expr) => { await p.andWait(expr, { settle: 1200, timeout: 60000 }); await p.eval(HELP); };
try {
  p = await b.newPage({ width: 1280, height: 900 });
  await go('/login');
  await p.eval(`(() => { const f = document.querySelector('form'); window.__set(f.elements.email, ${JSON.stringify(acc.email)}); window.__set(f.elements.password, ${JSON.stringify(acc.password)}); })()`);
  await sleep(300); await p.eval(`document.querySelector('form button[type=submit]').click()`);
  await p.waitFor(`location.pathname === '/app'`, 40000); await sleep(800);
  // One item and a second warehouse, so every stock form (opening stock, count, transfer) is shown.
  await go('/app/erp/items');
  await submit(`(() => { const f = document.querySelector('form.item-form'); window.__set(f.elements.name, 'لمبة LED 12 وات'); window.__set(f.elements.salePrice, '45'); window.__set(f.elements.refCost, '30'); f.requestSubmit(); })()`);
  await go('/app/erp/stock');
  await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.name && x.elements.branchId); window.__set(f.elements.name, 'المخزن التاني'); f.requestSubmit(); })()`);
  // Opening stock, so the cashier can sell; a supplier and an approved purchase order, so the order,
  // receive and bill forms are shown; the tax answer and an open drawer, so the cashier's sale form is shown.
  await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.unitCost && x.elements.qty); window.__set(f.elements.qty, '20'); window.__set(f.elements.unitCost, '30'); f.requestSubmit(); })()`);
  await go('/app/erp/purchases');
  await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.name && x.elements.phone); window.__set(f.elements.name, 'مورد التنسيق'); f.requestSubmit(); })()`);
  await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.supplierId); window.__set(f.elements.item_0, f.elements.item_0.options[1].value); window.__set(f.elements.qty_0, '5'); window.__set(f.elements.cost_0, '30'); f.requestSubmit(); })()`);
  await submit(`[...document.querySelectorAll('form')].find((x) => x.elements.poId && /اعتمد/.test(x.innerText)).requestSubmit()`);
  await go('/app/erp/pos');
  await submit(`document.querySelector('form.vat-answers button[value=not_registered]').click()`);
  await go('/app/erp/pos');
  await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.openingCash); window.__set(f.elements.openingCash, '0'); f.requestSubmit(); })()`);
  const ready = await p.eval(`({ sale: document.querySelectorAll('main form').length })`);
  check('setup: stock, a supplier with an approved order, and an open drawer', ready.sale > 0, JSON.stringify(ready));
  for (const v of VIEWS) {
    await p.size(v.w, v.h, { mobile: v.mobile, scale: v.scale });
    for (const path of PAGES) {
      await go(path);
      const m = await p.eval(MEASURE);
      const ok = m.problems.length === 0 && m.scroll <= 1;
      check(`${v.name} ${path}: ${m.forms} forms, no button on or touching a field, no sideways scroll`, ok, ok ? '' : JSON.stringify({ scroll: m.scroll, problems: m.problems.slice(0, 4) }));
      if (SHOTS && (path === '/app/erp/stock' || path === '/app/erp/import' || path === '/app/erp/pos' || path === '/app/erp/purchases')) {
        const h = Math.min(await p.eval('document.documentElement.scrollHeight'), 9000);
        await p.size(v.w, Math.max(h, v.h), { mobile: v.mobile, scale: Math.min(v.scale, 1.5) }); await sleep(300);
        await p.shot(`${OUT}/${v.name}-${path.split('/').pop()}.png`);
        await p.size(v.w, v.h, { mobile: v.mobile, scale: v.scale });
      }
    }
  }
} catch (e) {
  check('form layout', false, 'threw: ' + e.message.split('\n')[0]);
} finally {
  await b.close();
}
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
