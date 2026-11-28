// Size budget: each JS ≤ 120 KB, each CSS ≤ 60 KB, first screen (index.html + its CSS + JS, uncompressed) ≤ 400 KB.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, listFiles, read, report } from './lib/walk.mjs';

const KB = 1024;
const LIMITS = { js: 120 * KB, css: 60 * KB, first: 400 * KB };
const size = (rel) => fs.statSync(path.join(ROOT, rel)).size;

const failures = [];
const rows = [];
for (const f of listFiles().filter((x) => /^(js|css)\/.+\.(js|css)$/.test(x))) {
  const s = size(f);
  const lim = f.endsWith('.js') ? LIMITS.js : LIMITS.css;
  rows.push(`${f} ${s} B`);
  if (s > lim) failures.push(`${f} ${s} B > ${lim} B`);
}
const html = read('index.html');
const refs = [...html.matchAll(/(?:src|href)="\/((?:js|css)\/[^"]+)"/g)].map((m) => m[1]);
const first = size('index.html') + refs.reduce((s, r) => s + size(r), 0);
rows.push(`first screen: index.html + ${refs.length} assets = ${first} B (limit ${LIMITS.first} B)`);
if (first > LIMITS.first) failures.push(`first screen ${first} B > ${LIMITS.first} B`);
for (const r of rows) console.log(`  ${r}`);
report('check_sizes', failures);
