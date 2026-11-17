// Browser check of the import (ERP phase 3, wave 1), on a local app and its isolated checks database.
//   PLATFORM_URL=http://localhost:<port> CHECKS_DATABASE_URL=<app role url of lafta_acceptance_checks…> node scripts/browser/import.mjs
// Two companies are made by check-company.ts (no sign-up). Screenshots go to IMPORT_OUT.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { crc32, deflateRawSync } from 'node:zlib';
import { launch } from './cdp.mjs';

const P = process.env.PLATFORM_URL || 'http://localhost:3440';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(P)) throw new Error('this check only talks to a local app');
if (!process.env.CHECKS_DATABASE_URL) throw new Error('CHECKS_DATABASE_URL is needed (the app role url of the checks database)');
const OUT = process.env.IMPORT_OUT || './import-out';
mkdirSync(OUT, { recursive: true });
const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, pass, detail = '') => { results.push({ name, pass: !!pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + String(detail).slice(0, 300) : ''}`); };
const HELP = `window.__t = (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.textContent.includes(text)) || null;
window.__set = (el, v) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
window.__mask = () => { const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}/g; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (re.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(re, 'name@example.com'); }; true`;
const company = (name, extra = []) => JSON.parse(execFileSync(process.execPath, [tsxCli, 'scripts/browser/check-company.ts', name, ...extra], { env: { ...process.env, DATABASE_URL: process.env.CHECKS_DATABASE_URL }, encoding: 'utf8' }).trim().split('\n').at(-1));

// A minimal XLSX (a ZIP of XML parts), as Excel writes it, for the check only.
function xlsx(rowsOrSheets) {
  const sheets = Array.isArray(rowsOrSheets) ? [{ name: 'العملاء', rows: rowsOrSheets }] : rowsOrSheets.sheets;
  const shared = [];
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const col = (i) => String.fromCharCode(65 + i);
  const sheetXml = (rows) => `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
    if (c === null) return '';
    if (typeof c === 'number') return `<c r="${col(ci)}${ri + 1}"><v>${c}</v></c>`;
    let i = shared.indexOf(c); if (i === -1) { shared.push(c); i = shared.length - 1; }
    return `<c r="${col(ci)}${ri + 1}" t="s"><v>${i}</v></c>`;
  }).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const sheetParts = sheets.map((sh, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sh.rows)]);
  const parts = [
    ['[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],
    ['xl/workbook.xml', `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sh, i) => `<sheet name="${esc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`],
    ['xl/sharedStrings.xml', `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared.map((t) => `<si><t>${esc(t)}</t></si>`).join('')}</sst>`],
    ...sheetParts,
  ];
  const locals = [], centrals = []; let off = 0;
  for (const [n, d] of parts) {
    const raw = Buffer.from(d, 'utf8'), body = deflateRawSync(raw), name = Buffer.from(n, 'utf8');
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc32(raw), 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc32(raw), 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, name, body); centrals.push(ch, name); off += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(parts.length, 8); end.writeUInt16LE(parts.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

const A = company(`محل استيراد ${Math.random().toString(16).slice(2, 8)}`, ['--cashier']);
const B = company(`محل تاني ${Math.random().toString(16).slice(2, 8)}`);
const b = await launch({ port: 9700 + Math.floor(Math.random() * 200) });
let p;
const go = async (path) => { await p.goto(P + path, { settle: 900 }); await p.eval(HELP); };
const text = () => p.eval(`document.querySelector('main')?.innerText || document.body.innerText`);
const latin = (s) => (s == null ? s : String(s).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)));
const flash = async () => { const f = await p.eval(`({ ok: document.querySelector('.flash.ok')?.innerText || null, error: document.querySelector('.flash.error:not([role=status])')?.innerText || null })`); return { ok: latin(f.ok), error: latin(f.error) }; };
const submit = async (expr) => { await p.andWait(expr, { settle: 1200, timeout: 60000 }); await p.eval(HELP); };
const shot = async (name) => { await p.eval(HELP); await p.eval('window.__mask()'); const h = Math.min(await p.eval('document.documentElement.scrollHeight'), 7000); await p.size(1280, Math.max(h, 900)); await sleep(300); await p.shot(`${OUT}/${name}.png`); await p.size(1280, 900); };
const signIn = async (acc) => {
  await p.s('Network.clearBrowserCookies', {});
  await go('/login');
  await p.eval(`(() => { const f = document.querySelector('form'); window.__set(f.elements.email, ${JSON.stringify(acc.email)}); window.__set(f.elements.password, ${JSON.stringify(acc.password)}); })()`);
  await sleep(300);
  await p.eval(`document.querySelector('form button[type=submit]').click()`);
  await p.waitFor(`location.pathname === '/app'`, 40000); await sleep(1000); await p.eval(HELP);
};
/** Puts bytes into the upload form's file input (as a person picking a file would) and submits. */
const uploadFile = async (name, bytes, type) => {
  await go('/app/erp/import');
  await p.eval(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.file);
    const bin = Uint8Array.from(atob(${JSON.stringify(Buffer.from(bytes).toString('base64'))}), (c) => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([bin], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} })); f.elements.file.files = dt.files; })()`);
  await submit(`[...document.querySelectorAll('form')].find((x) => x.elements.file).requestSubmit()`);
};
const decide = (action) => submit(`(() => { const i = [...document.querySelectorAll('input[name=action]')].find((x) => x.value === ${JSON.stringify(action)}); i.form.requestSubmit(); })()`);
const batchId = () => p.eval(`location.pathname.split('/').pop()`);

const ITEMS = '﻿الاسم,الكود,السعر,الكمية,باركود,وحدة الباركود,باركود 2,وحدة الباركود 2\n' +
  'شاي العروسة,T-001,25.50,40,0622100,قطعة,0622199,كرتونة\n' +
  ',X-2,10,1,,,,\n' +
  'سكر,S-3,1,250,5,,,,\n' +
  '"=HYPERLINK(""http://x"",""خطر"")",F-9,3,0,,,,\n' +
  'مكرونة,M-5,0,7,,,,\n';

try {
  p = await b.newPage({ width: 1280, height: 900 });
  await signIn(A);

  // ---- the page, the menu, and a file of items
  await go('/app/erp/items');
  check('the items section offers «استيراد من ملف» to the owner', await p.eval(`!![...document.querySelectorAll('a')].find((a) => a.getAttribute('href') === '/app/erp/import' && a.textContent.includes('استيراد'))`));
  await uploadFile('أصناف.csv', Buffer.from(ITEMS, 'utf8'), 'text/csv');
  const f1 = await flash();
  check('a CSV of items is uploaded and opens on its own page with the columns suggested', /\/app\/erp\/import\/[0-9a-f-]{36}$/.test(await p.eval('location.pathname')) && /اترفع 5 سطر/.test(f1.ok || ''), JSON.stringify(f1));
  const itemsBatch = await batchId();
  const suggested = await p.eval(`Object.fromEntries([...document.querySelectorAll('select[name^="map."]')].map((s) => [s.name.slice(4), s.value]))`);
  check('the columns are suggested from their Arabic names (name, code, price, barcodes and their units)', suggested.name === '0' && suggested.sku === '1' && suggested.salePrice === '2' && suggested.barcode1 === '4' && suggested.barcodeUnit1 === '5' && suggested.barcode2 === '6', JSON.stringify(suggested));
  check('a quantity column is named as NOT imported (wave 1 imports no stock or balances)', /الكمية/.test((await p.eval(`document.querySelector('.flash.error[role=status]')?.innerText || ''`))));
  const kindShown = await p.eval(`({ value: document.querySelector('select[name=kind]')?.value, why: document.querySelector('select[name=kind]')?.closest('form')?.innerText || '' })`);
  check('the kind is SUGGESTED from the column names (items), said as a suggestion, and the person can change it before any check', kindShown.value === 'items' && /اقتراح|مقترح|اقترحنا/.test(kindShown.why) && (f1.ok || '').length > 0, JSON.stringify({ value: kindShown.value, flash: f1.ok }));
  await submit(`document.querySelector('select[name="map.name"]').form.requestSubmit()`);
  const f2 = await flash();
  check('checking the file counts 3 new and 2 refused', /3 جديد/.test(f2.ok || '') && /2 مرفوض/.test(f2.ok || ''), JSON.stringify(f2));
  await go(`/app/erp/import/${itemsBatch}?show=invalid`);
  const inv = await text();
  check('the refused rows say why, by line: an empty name, and a shifted row («1,250» without quotes)', /اسم الصنف/.test(inv) && /اتزحزحت/.test(inv), inv.split('\n').filter((l) => /^\d/.test(l)).slice(0, 3).join(' | '));
  await shot('01-items-refused');
  await decide('createAllNew');
  check('approving every new row is recorded, nothing created yet', /3/.test((await flash()).ok || ''), JSON.stringify(await flash()));
  await submit(`[...document.querySelectorAll('form')].find((f) => f.querySelector('input[name=batchId]') && /نفّذ|كمّل/.test(f.innerText)).requestSubmit()`);
  const f3 = await flash();
  check('running the decisions adds the 3 items', /اتنفّذ 3 سطر/.test(f3.ok || ''), JSON.stringify(f3));
  await go('/app/erp/items');
  const list = await text();
  check('the items page lists them, the formula-looking name as plain text', /شاي العروسة/.test(list) && /مكرونة/.test(list) && /=HYPERLINK/.test(list), '');
  const teaHref = await p.eval(`[...document.querySelectorAll('tr')].find((tr) => tr.textContent.includes('شاي العروسة'))?.querySelector('a[href^="/app/erp/items/"]')?.getAttribute('href')`);
  if (teaHref) {
    await go(teaHref);
    const t = await text();
    check('the item shows its two barcodes, each with its unit, and says a unit is only a label', /0622100\s*·\s*قطعة/.test(t) && /0622199\s*·\s*كرتونة/.test(t) && /مفيش تحويل/.test(t), t.split('\n').filter((l) => /0622/.test(l)).join(' | '));
    await shot('02-item-barcodes');
  } else check('the item shows its two barcodes', false, 'no link to the item');
  const rep = await p.eval(`fetch('/app/erp/import/${itemsBatch}/report').then(async (r) => ({ status: r.status, type: r.headers.get('content-type'), body: await r.text() }))`);
  check('the report downloads: every line with its outcome, and the formula is defused', rep.status === 200 && /text\/csv/.test(rep.type) && /"2","اتضاف"/.test(rep.body) && /"3","مرفوض/.test(rep.body) && /"'=HYPERLINK/.test(rep.body), `${rep.status} ${rep.type}`);

  // ---- the same file again: nothing is added twice
  await uploadFile('أصناف.csv', Buffer.from(ITEMS, 'utf8'), 'text/csv');
  check('the same file again is recognised', /اترفع قبل كده/.test((await flash()).ok || ''), JSON.stringify(await flash()));
  await submit(`document.querySelector('select[name="map.name"]').form.requestSubmit()`);
  const f4 = await flash();
  check('checking it again finds the 3 items already there (0 new): nothing would be duplicated', /0 جديد/.test(f4.ok || '') && /3 موجود/.test(f4.ok || ''), JSON.stringify(f4));

  // ---- customers from Excel: a similar name is asked, never merged
  await go('/app/customers');
  await submit(`(() => { const f = [...document.querySelectorAll('form')].find((x) => x.elements.name && x.elements.phone); window.__set(f.elements.name, 'محمد على'); window.__set(f.elements.phone, '01012345678'); f.requestSubmit(); })()`);
  await uploadFile('عملاء.xlsx', xlsx([['اسم العميل', 'الموبايل'], ['محمد علي', '+20 101 234 5678'], ['منى سامي', '01099999999']]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  await submit(`document.querySelector('select[name="map.name"]').form.requestSubmit()`);
  const f5 = await flash();
  check('an Excel file of customers: one new, one similar to an existing customer (same phone)', /1 جديد/.test(f5.ok || '') && /1 متشابه/.test(f5.ok || ''), JSON.stringify(f5));
  const custBatch = await batchId();
  await go(`/app/erp/import/${custBatch}?show=possible`);
  const poss = await text();
  check('the similar row offers «same», «different» and «later»', /نفس «محمد على/.test(poss) && /مختلف/.test(poss) && /بعدين/.test(poss), '');
  await shot('03-customers-similar');
  await decide('different');
  await decide('createAllNew');
  await submit(`[...document.querySelectorAll('form')].find((f) => f.querySelector('input[name=batchId]') && /نفّذ|كمّل/.test(f.innerText)).requestSubmit()`);
  check('after «different» both rows are added as new customers', /اتنفّذ 2 سطر/.test((await flash()).ok || ''), JSON.stringify(await flash()));

  // ---- a file whose kind is unclear: no kind is assumed; the person chooses, sees that kind's fields, then checks
  await uploadFile('أسماء.csv', Buffer.from('الاسم,التليفون\nشركة النور,01055555555\n', 'utf8'), 'text/csv');
  const unclear = await p.eval(`({ value: document.querySelector('select[name=kind]')?.value, required: document.querySelector('select[name=kind]')?.required, fields: document.querySelectorAll('select[name^="map."]').length })`);
  check('an unclear file (only a name and a phone) gets no kind: the choice is empty and required, no fields yet', unclear.value === '' && unclear.required === true && unclear.fields === 0, JSON.stringify(unclear));
  await submit(`(() => { const s = document.querySelector('select[name=kind]'); window.__set(s, 'suppliers'); s.form.requestSubmit(); })()`);
  const k1 = await flash();
  const supFields = await p.eval(`Object.fromEntries([...document.querySelectorAll('select[name^="map."]')].map((s) => [s.name.slice(4), s.value]))`);
  check('choosing «موردين» shows the supplier fields first, nothing checked yet', /النوع بقى/.test(k1.ok || '') && supFields.name === '0' && supFields.phone === '1', JSON.stringify({ k1, supFields }));
  await submit(`document.querySelector('select[name="map.name"]').form.requestSubmit()`);
  check('then «احفظ وافحص» checks it as suppliers: 1 new', /1 جديد/.test((await flash()).ok || ''), JSON.stringify(await flash()));

  // ---- a CSV saved by Windows in Arabic (1256): the encoding is asked with the real first rows of each, never guessed
  const cp = (...parts) => Buffer.concat(parts.map((x) => (typeof x === 'string' ? Buffer.from(x) : Buffer.from(x))));
  // «اسم العميل,phone\nمحمد,01011111111\n» in Windows-1256
  await uploadFile('عملاء-ويندوز.csv', cp([0xc7, 0xd3, 0xe3, 0x20, 0xc7, 0xe1, 0xda, 0xe3, 0xed, 0xe1, 0x2c], 'phone\n', [0xe3, 0xcd, 0xe3, 0xcf, 0x2c], '01011111111\n'), 'text/csv');
  const enc = await p.eval(`({ radios: [...document.querySelectorAll('input[type=radio][name=encoding]')].map((r) => r.value), text: document.querySelector('main').innerText, map: document.querySelectorAll('select[name^="map."]').length })`);
  check('a Windows-Arabic CSV asks for the encoding: both offered, with their first rows (Arabic letters only under 1256), nothing read yet', enc.radios.join() === 'utf-8,windows-1256' && /اسم العميل/.test(enc.text) && /محمد/.test(enc.text) && /مش سليمة/.test(enc.text) && enc.map === 0, JSON.stringify({ radios: enc.radios, map: enc.map }));
  await shot('04-encoding-choice');
  await submit(`(() => { const r = document.querySelector('input[type=radio][name=encoding][value="windows-1256"]'); r.checked = true; r.form.requestSubmit(); })()`);
  const e1 = await flash();
  const encKind = await p.eval(`document.querySelector('select[name=kind]')?.value`);
  check('choosing 1256 reads the file as written: 1 row, kind suggested customers', /اتقرا 1 سطر/.test(e1.ok || '') && encKind === 'customers', JSON.stringify({ e1, encKind }));
  await submit(`document.querySelector('select[name="map.name"]').form.requestSubmit()`);
  await go(`/app/erp/import/${await batchId()}?show=new`);
  check('the Arabic name arrives intact', /محمد/.test(await text()));

  // ---- a workbook with several sheets: their real names are listed and none is assumed
  const book = xlsx({ sheets: [{ name: 'ملاحظات', rows: [] }, { name: 'أصناف المحل', rows: [['اسم الصنف', 'سعر البيع'], ['أرز', 30]] }, { name: 'الموردين', rows: [['اسم المورد', 'التليفون'], ['النور للتوريدات', '01066666666'], ['الأمل', '01077777777']] }] });
  await uploadFile('دفتر.xlsx', book, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const sh = await p.eval(`({ radios: [...document.querySelectorAll('input[type=radio][name=sheet]')].map((r) => ({ v: r.value, checked: r.checked, off: r.closest('fieldset')?.disabled })), text: document.querySelector('main').innerText })`);
  check('a workbook with two sheets of data lists every sheet by its real name, the empty one closed, none chosen', sh.radios.map((r) => r.v).join('|') === 'ملاحظات|أصناف المحل|الموردين' && sh.radios[0].off === true && sh.radios.every((r) => !r.checked) && /النور للتوريدات/.test(sh.text) && /أرز/.test(sh.text), JSON.stringify(sh.radios));
  await shot('05-sheet-choice');
  await submit(`(() => { const r = document.querySelector('input[type=radio][name=sheet][value="الموردين"]'); r.checked = true; r.form.requestSubmit(); })()`);
  const s1 = await flash();
  check('choosing «الموردين» reads that sheet: 2 rows, kind suggested suppliers', /اتقرا 2 سطر/.test(s1.ok || '') && (await p.eval(`document.querySelector('select[name=kind]')?.value`)) === 'suppliers', JSON.stringify(s1));
  await shot('06-kind-confirm');

  // ---- the cashier: no import (one customer at the counter, never a file: Q-P3-PERM-01)
  await signIn(A.cashier);
  await go('/app/erp/pos');
  check('the cashier\'s menu offers no import', !(await p.eval(`!![...document.querySelectorAll('a')].find((a) => a.getAttribute('href') === '/app/erp/import')`)));
  await go('/app/erp/import');
  const closed = await text();
  // Said in place: the ERP frame closes a page of a section the member may not open, or the page says it itself.
  check('the import page tells the cashier it needs a right, in place (no error screen)', /محتاجة صلاحية مش عندك|الاستيراد محتاج صلاحية/.test(closed) && !/مش قادرين نعرض الصفحة دي|Application error|Internal Server Error/.test(closed));
  await go(`/app/erp/import/${itemsBatch}`);
  const theirs = await text();
  check('the cashier does not see the owner\'s import', /مش موجود، أو مش من ملفاتك|محتاجة صلاحية مش عندك/.test(theirs) && !/أصناف\.csv/.test(theirs) && !/مش قادرين نعرض الصفحة دي/.test(theirs));

  // ---- another company: nothing
  await signIn(B);
  await go(`/app/erp/import/${itemsBatch}`);
  check('another company opening the batch address gets «not found»', /مش موجود، أو مش من ملفاتك/.test(await text()));
  const r404 = await p.eval(`fetch('/app/erp/import/${itemsBatch}/report').then((r) => r.status)`);
  check('another company asking for the report gets 404', r404 === 404, String(r404));
  await go('/app/erp/items');
  check('another company\'s items page lists none of them', !/شاي العروسة/.test(await text()));

  // ---- phone width
  await signIn(A);
  await p.size(390, 844, { mobile: true, scale: 2 }); await go(`/app/erp/import/${custBatch}?show=imported`);
  const over = await p.eval(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
  check('the import page fits a phone (no sideways scroll of the page)', over <= 1, String(over));
} catch (e) {
  check('import journey', false, 'threw: ' + e.message.split('\n')[0]);
} finally {
  await b.close();
}
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
