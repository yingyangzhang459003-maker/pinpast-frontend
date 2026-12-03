// The brand name / domain appears only in packs/_shared/brand.json (and NOTICE.md). Renaming = edit one file.
import { listFiles, read, isText, report } from './lib/walk.mjs';

const brand = JSON.parse(read('packs/_shared/brand.json'));
const stem = brand.name.toLowerCase();
const pattern = new RegExp(stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
const ALLOWED = new Set(['packs/_shared/brand.json', 'NOTICE.md', 'README.md']);

const failures = [];
const files = listFiles().filter((f) => isText(f) && !ALLOWED.has(f));
for (const f of files) {
  read(f).split('\n').forEach((line, i) => {
    if (pattern.test(line)) failures.push(`${f}:${i + 1} ${line.trim().slice(0, 120)}`);
  });
}
console.log(`  brand stem "${stem}" searched in ${files.length} text files (allowed: ${[...ALLOWED].join(', ')})`);
report('check_brand_literal', failures);
