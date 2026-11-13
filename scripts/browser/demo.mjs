// Shared helpers for the local acceptance demo: accounts are read from the git-ignored file, never printed.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export function accounts() {
  const md = readFileSync(process.env.LAFTA_DEMO_ACCOUNTS || fileURLToPath(new URL('../../.lafta-demo/ACCEPTANCE_ACCOUNTS.md', import.meta.url)), 'utf8');
  const out = []; let company = '';
  for (const line of md.split('\n')) {
    if (line.startsWith('## ')) company = line.slice(3).trim();
    const c = line.split('|').map((x) => x.trim());
    if (c.length > 6 && c[4]?.startsWith('`') && c[5]?.startsWith('`')) out.push({ company, name: c[1], role: c[2], branches: c[3], email: c[4].replace(/`/g, ''), password: c[5].replace(/`/g, '') });
  }
  const op = md.match(/- الإيميل: `([^`]+)`\s*\n- كلمة السر: `([^`]+)`/);
  if (op) out.push({ company: 'platform', name: 'operator', role: 'operator', email: op[1], password: op[2] });
  return out;
}
