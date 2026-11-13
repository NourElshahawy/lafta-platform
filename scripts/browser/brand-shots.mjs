// Evidence for the logo and the page scrollbar (2026-11-13): the logo where it appears (side menu open
// and collapsed, phone menu, sign-in) and the page's own scrollbar, in light and dark, with scrollbars
// visible. Read-only; LOCAL acceptance database only; accounts from the git-ignored .lafta-demo file.
//   PLATFORM_URL=http://localhost:3150 SHOTS_OUT=./brand-out node scripts/browser/brand-shots.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch } from './cdp.mjs';
import { accounts } from './demo.mjs';

const P = process.env.PLATFORM_URL || 'http://localhost:3150';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('local app only');
const OUT = process.env.SHOTS_OUT || './brand-shots-out';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = [];
const b = await launch({ port: 9379, scrollbars: true });
const p = await b.newPage({ width: 1440, height: 900 });
const prefs = (theme, rail) => p.eval(`(() => { try { localStorage.setItem('lafta-theme', ${JSON.stringify(theme)}); localStorage.setItem('lafta-rail', ${JSON.stringify(rail)}); } catch (e) {} return true; })()`);
const go = (path) => p.goto(P + path, { settle: 1000 });
async function clip(name, sel, pad = 8) {
  const r = await p.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })()`);
  if (!r) { rows.push({ name, missing: sel }); console.log('missing', name, sel); return; }
  await p.shot(`${OUT}/${name}.png`, { selector: sel, pad });
  const logo = await p.eval(`(() => [...document.querySelectorAll('img')].filter((i) => i.getBoundingClientRect().width > 0 && /brand|logo/.test(i.src)).map((i) => ({ src: i.src.split('/').pop(), w: Math.round(i.getBoundingClientRect().width), h: Math.round(i.getBoundingClientRect().height), alt: i.alt })))()`);
  rows.push({ name, logo });
  console.log('ok', name, JSON.stringify(logo));
}
// Whole-window pictures (to show the page's own scrollbar) are taken in a second tab of the same browser:
// a crop with captureBeyondViewport in a tab stops that tab from painting its scrollbars afterwards.
let q = null;
async function view(name, [w, h, mobile, scale], path, scrollTo = 'half') {
  q ??= await b.newPage({ width: w, height: h, mobile, scale });
  await q.size(w, h, { mobile, scale });
  await q.goto(P + path, { settle: 1000 });
  if (scrollTo === 'half') await q.eval(`window.scrollTo(0, Math.round((document.documentElement.scrollHeight - innerHeight) / 2))`);
  await sleep(500);
  await q.shot(`${OUT}/${name}.png`); rows.push({ name, path }); console.log('ok', name);
}
const DESK = [1440, 900, false, 1];
const PHONE = [390, 844, true, 2];
const acc = accounts().find((a) => a.company.includes('كهربائية') && a.role === 'المالك');

try {
  for (const theme of ['light', 'dark']) {
    await p.size(1440, 900, { mobile: false, scale: 1 });
    await go('/login'); await prefs(theme, 'expanded'); await go('/login');
    await clip(`${theme}-login-logo`, '.auth-brand', 16);
    await p.size(390, 844, { mobile: true, scale: 2 }); await go('/login');
    await clip(`${theme}-login-logo-phone`, '.auth-brand', 12);
    await p.size(1440, 900, { mobile: false, scale: 1 });
    if (theme === 'light') {
      await p.type('input[name=email]', acc.email); await p.type('input[name=password]', acc.password);
      await p.eval(`document.querySelector('form button[type=submit]').click()`);
      await p.waitFor(`!location.pathname.endsWith('/login')`, 20000); await sleep(900);
      await p.eval(`(() => { const s = document.querySelector('#org-switch'); if (!s) return; const o = [...s.options].find((o) => o.text.includes('كهربائية')); if (o && s.value !== o.value) { s.value = o.value; s.form.requestSubmit(); } })()`); await sleep(1600);
    }
    await prefs(theme, 'expanded');
    await go('/app/erp/reports');
    await clip(`${theme}-sidebar-top-expanded`, '.rail-head', 6);
    // The page scrollbar: halfway down a long page, the window only, scrollbars visible
    await view(`${theme}-page-scrollbar-desktop`, DESK, '/app/erp/reports');
    await prefs(theme, 'collapsed'); await go('/app/erp/reports');
    await clip(`${theme}-sidebar-top-collapsed`, '.rail-head', 6);
    await view(`${theme}-collapsed-desktop`, DESK, '/app/erp/reports', 'top');
    await prefs(theme, 'expanded');
    await p.size(390, 844, { mobile: true, scale: 2 }); await go('/app');
    await p.eval(`document.querySelector('#nav-toggle').checked = true`); await sleep(500);
    await clip(`${theme}-phone-menu-logo`, '.rail-head', 6);
    await p.eval(`document.querySelector('#nav-toggle').checked = false`);
    await view(`${theme}-page-scrollbar-phone`, PHONE, '/app/erp/reports');
    const icons = await p.eval(`[...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')].map((l) => l.rel + ' ' + l.getAttribute('href') + ' ' + (l.sizes?.value || ''))`);
    rows.push({ name: `${theme}-icons`, icons });
    console.log('icons', JSON.stringify(icons));
  }
} finally {
  await b.close();
  writeFileSync(`${OUT}/results.json`, JSON.stringify({ ranAt: new Date().toISOString(), platform: P, rows }, null, 2));
}
