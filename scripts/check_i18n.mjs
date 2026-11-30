// V3 i18n: the six ui-copy files share one key set, placeholders match English, polity names cover every
// polity in the map data, and every film subtitle track exists.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, read, report } from './lib/walk.mjs';

const LANGS = ['en', 'zh', 'de', 'fr', 'it', 'es'];
const copyFile = (l) => (l === 'en' ? 'packs/italy/ui-copy.json' : `packs/italy/ui-copy.${l}.json`);
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
const failures = [];
const warnings = [];
const lines = [];

function flatten(node, prefix, out) {
  for (const [k, v] of Object.entries(node)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}
const vars = (s) => [...String(s).matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).sort().join(',');

// ---------- ui-copy ----------
const flat = {};
for (const l of LANGS) {
  const f = copyFile(l);
  if (!exists(f)) { failures.push(`${f} missing`); continue; }
  try { flat[l] = flatten(JSON.parse(read(f)), '', {}); } catch (e) { failures.push(`${f} invalid JSON: ${e.message}`); }
}
const en = flat.en || {};
const enKeys = Object.keys(en);
for (const l of LANGS) {
  const d = flat[l];
  if (!d) continue;
  const f = copyFile(l);
  if (d['meta.locale'] !== l) failures.push(`${f}: meta.locale ${JSON.stringify(d['meta.locale'])} != ${l}`);
  const keys = Object.keys(d);
  const missing = enKeys.filter((k) => !(k in d));
  const extra = keys.filter((k) => !(k in en));
  for (const k of missing) failures.push(`${f}: missing key ${k}`);
  for (const k of extra) failures.push(`${f}: extra key ${k}`);
  let ok = 0;
  for (const k of enKeys) {
    if (!(k in d)) continue;
    const v = d[k];
    if (typeof v !== 'string' || !v.trim()) { failures.push(`${f}: empty value ${k}`); continue; }
    if (v.includes('⟦')) { failures.push(`${f}: ${k} contains ⟦`); continue; }
    if (vars(v) !== vars(en[k])) { failures.push(`${f}: ${k} placeholders {${vars(v)}} != en {${vars(en[k])}}`); continue; }
    ok++;
  }
  lines.push(`ui-copy ${l}: ${ok}/${enKeys.length} keys OK (${missing.length} missing, ${extra.length} extra)`);
}

// ---------- polity names ----------
const polityDir = 'data/italy/polities';
const names = new Set();
if (exists(polityDir)) {
  for (const f of fs.readdirSync(path.join(ROOT, polityDir)).filter((x) => x.endsWith('.topo.json'))) {
    const topo = JSON.parse(read(`${polityDir}/${f}`));
    for (const o of Object.values(topo.objects || {})) {
      for (const g of o.geometries || []) if (g.properties && g.properties.n) names.add(String(g.properties.n));
    }
  }
} else warnings.push(`${polityDir} not present in this checkout; polity coverage not measured`);
const pnFile = 'packs/italy/polity-names.json';
if (!exists(pnFile)) failures.push(`${pnFile} missing`);
else {
  let pn = null;
  try { pn = JSON.parse(read(pnFile)); } catch (e) { failures.push(`${pnFile} invalid JSON: ${e.message}`); }
  if (pn) {
    if (!pn.meta || pn.meta.schema !== 'polity-names/1') failures.push(`${pnFile}: meta.schema != polity-names/1`);
    const table = pn.names || {};
    const per = Object.fromEntries(LANGS.map((l) => [l, 0]));
    let absent = 0;
    for (const n of names) {
      const rec = table[n];
      if (!rec) { absent++; failures.push(`${pnFile}: polity missing: ${n}`); continue; }
      for (const l of LANGS) {
        if (typeof rec[l] === 'string' && rec[l].trim()) per[l]++;
        else failures.push(`${pnFile}: ${n} lacks ${l}`);
      }
    }
    lines.push(`polity names: ${names.size - absent}/${names.size} map polities present; per language ${LANGS.map((l) => `${l} ${per[l]}`).join(', ')}`);
  }
}

// ---------- film subtitles ----------
let vtt = 0;
for (const l of LANGS) {
  const f = `media/italy-1861-climax.${l}.vtt`;
  if (!exists(f)) { failures.push(`${f} missing`); continue; }
  if (!/^(﻿)?WEBVTT/.test(read(f))) { failures.push(`${f} does not start with WEBVTT`); continue; }
  vtt++;
}
lines.push(`subtitles: ${vtt}/${LANGS.length} .vtt tracks OK`);

for (const s of lines) console.log(`  ${s}`);
report('check_i18n', failures, warnings);
