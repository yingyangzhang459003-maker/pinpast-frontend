// V2A-1: one-off generator for the 256x256 parchment fibre tile embedded in css/motion.css (data URI).
// Deterministic (seeded); run: node scripts/dev/gen_paper.mjs > /tmp/paper.txt   (needs the Playwright dev dependency)
import { chromium } from '@playwright/test';

const browser = await chromium.launch();
const page = await browser.newPage();
const uri = await page.evaluate(() => {
  const N = 256;
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const x = c.getContext('2d');
  let s = 20261129;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, N, N);
  // Soft mottling: large faint blots, drawn 3x3 times so the tile wraps seamlessly.
  for (let i = 0; i < 60; i++) {
    const cx = rnd() * N; const cy = rnd() * N; const r = 12 + rnd() * 40; const a = 0.015 + rnd() * 0.03;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      const g = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
      g.addColorStop(0, `rgba(120,96,60,${a})`);
      g.addColorStop(1, 'rgba(120,96,60,0)');
      x.fillStyle = g;
      x.fillRect(cx + ox - r, cy + oy - r, r * 2, r * 2);
    }
  }
  // Fibres: short thin curved strokes.
  x.lineCap = 'round';
  for (let i = 0; i < 260; i++) {
    const cx = rnd() * N; const cy = rnd() * N; const len = 4 + rnd() * 16; const ang = rnd() * Math.PI;
    const a = 0.04 + rnd() * 0.07;
    x.strokeStyle = `rgba(90,70,45,${a})`;
    x.lineWidth = 0.5 + rnd() * 0.6;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      x.beginPath();
      x.moveTo(cx + ox, cy + oy);
      x.quadraticCurveTo(cx + ox + Math.cos(ang) * len * 0.5 + (rnd() - 0.5) * 3, cy + oy + Math.sin(ang) * len * 0.5, cx + ox + Math.cos(ang) * len, cy + oy + Math.sin(ang) * len);
      x.stroke();
    }
  }
  return c.toDataURL('image/webp', 0.8);
});
await browser.close();
process.stdout.write(uri);
