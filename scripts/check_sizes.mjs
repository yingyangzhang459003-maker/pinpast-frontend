// Size budget: each JS ≤ 120 KB, each CSS ≤ 60 KB, first screen (index.html + its CSS + JS, uncompressed) ≤ 400 KB.
// V2A-1: lazy assets (injected on demand) must exist, stay within the same per-file limits, and must NOT be
// referenced by index.html, so they never count toward the first screen.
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
// V2A-2: js/recap_video.js (Export 15s Video) and js/render_hook.js (?render=1) are lazy too.
// V4 CP4: js/duel.js + css/duel.css (friend duels) are injected on demand by app.js / duel.js.
// V4 CP5: js/reveal_fx.js (landmark card + streak flame) is injected on demand by app.js (_loadRevealFx).
// V4 CP8: js/chronicle.js + css/chronicle.css (result chronicle, stamp banner) are injected on demand by app.js (_chronicle).
// V4 CP6: js/pride.js + css/pride.css (identity, passport, board chips) are injected on demand by app.js (_loadPride).
const LAZY = ['js/timelapse.js', 'js/recap_video.js', 'js/render_hook.js', 'js/duel.js', 'css/duel.css', 'js/reveal_fx.js', 'js/pride.js', 'css/pride.css', 'js/chronicle.js', 'css/chronicle.css', 'data/italy/relief.webp'];
const LAZY_LIMIT = { js: LIMITS.js, css: 8 * KB, webp: 256 * KB };
for (const rel of LAZY) {
  const ext = rel.split('.').pop();
  if (html.includes(`/${rel}`)) failures.push(`lazy asset ${rel} is referenced by index.html`);
  if (!fs.existsSync(path.join(ROOT, rel))) {
    // data/ is not in the repo (generated on the machine); only the JS lazy assets are mandatory.
    if (ext === 'js' || ext === 'css') failures.push(`lazy asset ${rel} missing`);
    else rows.push(`lazy ${rel} not present in this checkout (skipped)`);
    continue;
  }
  const s = size(rel);
  rows.push(`lazy ${rel} ${s} B (limit ${LAZY_LIMIT[ext]} B, not in index.html)`);
  if (s > LAZY_LIMIT[ext]) failures.push(`lazy ${rel} ${s} B > ${LAZY_LIMIT[ext]} B`);
}
// V2A-2 + 30s upgrade: B1 film files, optional in a checkout, each video <= 6 MiB (target 5 MiB), none in index.html.
for (const rel of ['media/italy-1861-climax.mp4', 'media/italy-1861-climax.webm', 'media/italy-1861-climax-poster.webp']) {
  if (html.includes(`/${rel}`)) failures.push(`media ${rel} is referenced by index.html`);
  if (!fs.existsSync(path.join(ROOT, rel))) { rows.push(`media ${rel} not present (skipped)`); continue; }
  const s = size(rel);
  const lim = rel.endsWith('.webp') ? 256 * KB : 6 * 1024 * KB;
  rows.push(`media ${rel} ${s} B (limit ${lim} B, target ${rel.endsWith('.webp') ? '-' : 5 * 1024 * KB} B)`);
  if (s > lim) failures.push(`media ${rel} ${s} B > ${lim} B`);
}
// V3 CP3 story theater: landmark photos / figurines are created on demand only, never referenced by index.html.
// Each img/landmarks/*.webp <= 55 KB and <= 640 px wide (width from the VP8 / VP8L / VP8X header).
for (const dir of ['img/landmarks/', 'img/figurines/', 'landmark-credits.json']) if (html.includes(dir)) failures.push(`index.html references ${dir}`);
function webpWidth(buf) {
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') return buf.readUInt16LE(26) & 0x3fff;
  if (chunk === 'VP8L') return 1 + (((buf[22] & 0x3f) << 8) | buf[21]);
  if (chunk === 'VP8X') return 1 + buf.readUIntLE(24, 3);
  return null;
}
const lmDir = path.join(ROOT, 'img/landmarks');
const lms = fs.existsSync(lmDir) ? fs.readdirSync(lmDir).filter((f) => f.endsWith('.webp')) : [];
for (const f of lms) {
  const buf = fs.readFileSync(path.join(lmDir, f));
  const w = webpWidth(buf);
  if (buf.length > 55 * KB) failures.push(`img/landmarks/${f} ${buf.length} B > ${55 * KB} B`);
  if (w === null) failures.push(`img/landmarks/${f} is not a readable WebP`);
  else if (w > 640) failures.push(`img/landmarks/${f} ${w} px wide > 640 px`);
}
rows.push(`landmarks: ${lms.length} webp checked (<= ${55 * KB} B, <= 640 px); img/landmarks + img/figurines not in index.html`);
for (const r of rows) console.log(`  ${r}`);
report('check_sizes', failures);
