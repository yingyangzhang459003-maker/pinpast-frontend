// Shared helpers for scripts/check_*.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'test-results', 'playwright-report']);

// All repo files (relative, forward slashes), excluding VCS / dependency / report folders and git-ignored data/.
export function listFiles(dir = ROOT, base = '') {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name) || rel === 'data') continue;
      out.push(...listFiles(path.join(dir, ent.name), rel));
    } else out.push(rel);
  }
  return out;
}

export function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

export const isText = (rel) => /\.(m?js|ts|json|html|css|md|txt|yml|yaml|toml)$|(^|\/)(\.gitignore|\.assetsignore|LICENSE)$/.test(rel);

export function report(name, failures, warnings = []) {
  for (const w of warnings) console.log(`  warn: ${w}`);
  if (failures.length) {
    for (const f of failures) console.log(`  FAIL: ${f}`);
    console.log(`${name}: FAIL (${failures.length})`);
    process.exit(1);
  }
  console.log(`${name}: OK${warnings.length ? ` (${warnings.length} warnings)` : ''}`);
}
