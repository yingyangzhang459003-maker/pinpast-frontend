// V4 CP7: offline builder for the 7 static 1200×630 share-card images in img/og/ (used only by the Worker's
// /c/{code} OpenGraph tags; never referenced by index.html, so they never count toward the first screen).
// Usage: node scripts/build_og_images.mjs   (needs the Playwright chromium already used by the E2E suite)
// Text comes from packs (brand.json, ui-copy.it.json blitz names/themes, pack.json years): no copy lives here.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
const brand = JSON.parse(fs.readFileSync(path.join(root, 'packs/_shared/brand.json'), 'utf8'));
const it = JSON.parse(fs.readFileSync(path.join(root, 'packs/italy/ui-copy.it.json'), 'utf8'));
const pack = JSON.parse(fs.readFileSync(path.join(root, 'packs/italy/pack.json'), 'utf8'));
const outDir = path.join(root, 'img/og');
fs.mkdirSync(outDir, { recursive: true });

const years = (key) => String(it.blitz.theme[key] || '').split('·')[0].trim();
const span = `${pack.years.min}–${pack.years.max}`;
const CARDS = [
  { file: 'rome', title: it.blitz.name.rome, sub: years('rome'), stops: 5 },
  { file: 'florence', title: it.blitz.name.florence, sub: years('florence'), stops: 5 },
  { file: 'venice', title: it.blitz.name.venice, sub: years('venice'), stops: 5 },
  { file: 'south', title: it.blitz.name.south, sub: years('south'), stops: 5 },
  { file: 'north', title: it.blitz.name.north, sub: years('north'), stops: 5 },
  { file: 'italy', title: 'Italia', sub: span, stops: 5 },
  { file: 'default', title: brand.name, sub: `Italia · ${span}`, stops: 0 },
];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function html(card) {
  const pins = Array.from({ length: card.stops }, (_, i) => {
    const x = 150 + i * 120;
    return `<g transform="translate(${x} 0)"><circle r="20" fill="#8e1b1b"/><circle r="8" fill="#f3eee4"/></g>`;
  }).join('<line x1="0" y1="0" x2="0" y2="0"/>');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;width:1200px;height:630px;overflow:hidden}
  body{background:#f3eee4;font-family:Georgia,'Times New Roman',serif;color:#2b1d14;position:relative}
  .frame{position:absolute;inset:28px;border:3px solid #8e1b1b;border-radius:6px}
  .frame2{position:absolute;inset:40px;border:1px solid #b9a27f;border-radius:4px}
  .text{position:absolute;left:86px;top:76px;width:720px;height:380px;display:flex;flex-direction:column;justify-content:flex-start;gap:22px}
  .brand{font-size:30px;letter-spacing:6px;text-transform:uppercase;color:#8e1b1b}
  h1{margin:0;font-size:${card.title.length > 14 ? 80 : 112}px;line-height:1.02;font-weight:700}
  .sub{font-size:44px;color:#6b4a2e;letter-spacing:2px}
  svg.route{position:absolute;left:0;top:470px}
  .seal{position:absolute;right:96px;top:96px;width:240px;height:240px;border-radius:50%;
    background:radial-gradient(circle at 38% 34%,#b8312f 0,#8e1b1b 58%,#6d1212 100%);box-shadow:0 6px 0 #5a0f0f}
  .seal:after{content:'';position:absolute;inset:26px;border-radius:50%;border:3px dashed rgba(243,238,228,.55)}
  .seal b{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:96px;color:#f3eee4}
  </style></head><body><div class="frame"></div><div class="frame2"></div>
  <div class="text"><div class="brand">${esc(brand.name)}</div>
  <h1>${esc(card.title)}</h1>
  <div class="sub">${esc(card.sub)}</div></div>
  <div class="seal"><b>${card.stops || '★'}</b></div>
  <svg class="route" width="1200" height="120" viewBox="0 -60 1200 120">
    ${card.stops ? `<path d="M150 0 H${150 + (card.stops - 1) * 120}" stroke="#8e1b1b" stroke-width="4" stroke-dasharray="10 10"/>` : ''}
    ${pins}
  </svg></body></html>`;
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
for (const card of CARDS) {
  await page.setContent(html(card));
  const out = path.join(outDir, `${card.file}.png`);
  await page.screenshot({ path: out, type: 'png' });
  console.log(`[og] ${path.relative(root, out)} ${fs.statSync(out).size} B`);
}
await browser.close();
