// Tiny zero-dependency driver for the locally installed Edge (Chrome DevTools Protocol).
// Node >= 22 (global WebSocket, fetch). No download, no outside call.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** `scrollbars: true` keeps the page's scrollbars in screenshots (they are hidden by default so pages compare cleanly). */
export async function launch({ port = 9333, scrollbars = false } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'lafta-edge-'));
  const child = spawn(EDGE, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', ...(scrollbars ? [] : ['--hide-scrollbars']),
    '--disable-background-networking', '--disable-sync', '--disable-component-update', '--lang=ar',
    'about:blank',
  ], { stdio: 'ignore' });
  let version;
  for (let i = 0; i < 60; i += 1) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(250); }
  }
  if (!version) throw new Error('Edge did not start');
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(`${msg.error.message} ${msg.error.data || ''}`)); else res(msg.result);
    } else for (const l of listeners) l(msg);
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    id += 1; pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

  async function newPage({ width = 1280, height = 800, mobile = false, scale = 1, reducedMotion = false } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    await s('Page.enable'); await s('Runtime.enable'); await s('Network.enable'); await s('Log.enable');
    await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
    if (scrollbars) await s('Emulation.setScrollbarsHidden', { hidden: false }).catch(() => {});
    if (mobile) await s('Emulation.setTouchEmulationEnabled', { enabled: true });
    if (reducedMotion) await s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const errors = []; const responses = [];
    listeners.add((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(`${msg.params.entry.text} ${msg.params.entry.url || ''}`);
      if (msg.method === 'Network.responseReceived') responses.push({ url: msg.params.response.url, status: msg.params.response.status, type: msg.params.type });
    });
    const waitEvent = (name, timeout = 30000) => new Promise((res, rej) => {
      const t = setTimeout(() => { listeners.delete(l); rej(new Error(`timeout ${name}`)); }, timeout);
      const l = (msg) => { if (msg.sessionId === sessionId && msg.method === name) { clearTimeout(t); listeners.delete(l); res(msg.params); } };
      listeners.add(l);
    });
    const page = {
      errors, responses, s,
      async goto(url, { settle = 600 } = {}) {
        const done = waitEvent('Page.loadEventFired');
        await s('Page.navigate', { url });
        await done; await sleep(settle);
      },
      async eval(expr) {
        const r = await s('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      },
      // run something that navigates (a click, a submit) and wait for the new page
      async andWait(expr, { settle = 700, timeout = 30000 } = {}) {
        const done = waitEvent('Page.loadEventFired', timeout).catch(() => null);
        await page.eval(expr); await done; await sleep(settle);
      },
      async waitFor(expr, timeout = 15000) {
        const t0 = Date.now();
        while (Date.now() - t0 < timeout) { if (await page.eval(expr).catch(() => false)) return true; await sleep(150); }
        throw new Error(`waitFor failed: ${expr}`);
      },
      async type(selector, text) {
        await page.eval(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.focus();})()`);
        await s('Input.insertText', { text });
      },
      async key(key, { shift = false } = {}) {
        const codes = { Tab: 9, Enter: 13, Escape: 27, ArrowRight: 39, ArrowLeft: 37, ArrowDown: 40, ArrowUp: 38, Home: 36, End: 35, ' ': 32 };
        const base = { key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: codes[key], modifiers: shift ? 8 : 0 };
        await s('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
        if (key === 'Enter') await s('Input.dispatchKeyEvent', { type: 'char', text: '\r', ...base });
        if (key === ' ') await s('Input.dispatchKeyEvent', { type: 'char', text: ' ', ...base });
        await s('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
        await sleep(80);
      },
      async size(w, h, { mobile: m = mobile, scale: sc = scale } = {}) {
        await s('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: sc, mobile: m });
        if (scrollbars) await s('Emulation.setScrollbarsHidden', { hidden: false }).catch(() => {});
      },
      async shot(file, { full = false, selector = null, pad = 0, format = 'png', quality = 82 } = {}) {
        mkdirSync(path.dirname(file), { recursive: true });
        const params = { format, ...(format !== 'png' ? { quality } : {}) };
        if (selector) {
          const r = await page.eval(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;e.scrollIntoView({block:'center'});const b=e.getBoundingClientRect();return {x:b.x+scrollX,y:b.y+scrollY,width:b.width,height:b.height};})()`);
          if (!r) throw new Error(`no element ${selector}`);
          await sleep(200);
          params.clip = { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.width + 2 * pad, height: r.height + 2 * pad, scale: 1 };
          params.captureBeyondViewport = true;
        } else if (full) {
          const m = await s('Page.getLayoutMetrics');
          params.clip = { x: 0, y: 0, width: m.cssContentSize.width, height: Math.min(m.cssContentSize.height, 16000), scale: 1 };
          params.captureBeyondViewport = true;
        }
        const { data } = await s('Page.captureScreenshot', params);
        writeFileSync(file, Buffer.from(data, 'base64'));
        return file;
      },
      async cookies() { return (await s('Network.getAllCookies')).cookies; },
      async close() { await send('Target.closeTarget', { targetId }); },
    };
    return page;
  }
  return { newPage, sleep, async close() { try { await send('Browser.close'); } catch {} child.kill(); } };
}
