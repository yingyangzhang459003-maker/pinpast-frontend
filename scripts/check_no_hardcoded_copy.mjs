// D3: no user-visible English sentences in js/**/*.js or index.html — everything goes through t(key).
// A literal is suspicious when it contains two English words in a row (/[A-Za-z]{2,}\s+[A-Za-z]{2,}/).
import { listFiles, read, report } from './lib/walk.mjs';

const TWO_WORDS = /[A-Za-z]{2,}\s+[A-Za-z]{2,}/;

// Whitelist, by shape of the literal:
const ALLOW = [
  [/^[a-z0-9_.:#\-[\]="'() ]+$/, 'lower-case only: CSS class lists, selectors, copy keys, event names'],
  [/\b(serif|sans-serif|monospace|system-ui)\b/, 'CSS font stacks'],
  [/^[A-Z][A-Z-]*[:;]/, 'ICS property lines (PRODID:… etc.)'],
  [/^(https?:|mailto:|data:|\/)/, 'URLs and paths'],
  [/^[a-z]+\/[a-z0-9.+-]+(;|$)/, 'MIME types'],
  [/^(M|L|Q|Z|[0-9 .,-])+$/, 'SVG path data'],
];
const CONSOLE_CALL = /console\.(log|warn|error|info|debug)\(\s*$/;

// Tiny JS lexer: yields string / template literal bodies with the code that precedes them.
function* jsLiterals(src) {
  let i = 0;
  let last = '';
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i = src.indexOf('*/', i + 2); i = i < 0 ? n : i + 2; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let body = '';
      while (j < n && src[j] !== c) { if (src[j] === '\\') { body += src[j + 1]; j += 2; } else body += src[j++]; }
      yield { body, before: src.slice(Math.max(0, i - 60), i), at: i };
      i = j + 1;
      last = 'x';
      continue;
    }
    if (c === '`') {
      let j = i + 1;
      let body = '';
      while (j < n && src[j] !== '`') {
        if (src[j] === '\\') { body += src[j + 1]; j += 2; continue; }
        if (src[j] === '$' && src[j + 1] === '{') {
          let depth = 1;
          j += 2;
          while (j < n && depth) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; }
          body += ' \u0000 ';
          continue;
        }
        body += src[j++];
      }
      for (const part of body.split('\u0000')) yield { body: part.trim(), before: src.slice(Math.max(0, i - 60), i), at: i };
      i = j + 1;
      last = 'x';
      continue;
    }
    // Regex literal: '/' where an expression may start.
    if (c === '/' && /[(,=:[!&|?{};]$|^$|return$|typeof$/.test(last.trim() || '')) {
      let j = i + 1;
      let cls = false;
      while (j < n && (src[j] !== '/' || cls)) {
        if (src[j] === '\\') j++;
        else if (src[j] === '[') cls = true;
        else if (src[j] === ']') cls = false;
        j++;
      }
      i = j + 1;
      while (/[a-z]/.test(src[i] || '')) i++;
      last = 'x';
      continue;
    }
    if (!/\s/.test(c)) last = /[A-Za-z0-9_$]/.test(c) ? (/[A-Za-z0-9_$]$/.test(last) ? last + c : c) : c;
    i++;
  }
}

function lineOf(src, idx) {
  return src.slice(0, idx).split('\n').length;
}

const failures = [];
const files = listFiles().filter((f) => /^js\/.+\.js$/.test(f));
for (const f of files) {
  const src = read(f);
  for (const lit of jsLiterals(src)) {
    if (!TWO_WORDS.test(lit.body)) continue;
    if (ALLOW.some(([re]) => re.test(lit.body))) continue;
    if (CONSOLE_CALL.test(lit.before)) continue;
    failures.push(`${f}:${lineOf(src, lit.at)} "${lit.body.slice(0, 80)}"`);
  }
}

// index.html: visible text nodes and text-bearing attributes must be empty / data-copy driven.
const html = read('index.html');
const noScript = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
const textNodes = noScript.replace(/<[^>]+>/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean);
for (const tnode of textNodes) {
  if (TWO_WORDS.test(tnode)) failures.push(`index.html text node "${tnode.slice(0, 80)}"`);
}
for (const m of noScript.matchAll(/\s(alt|title|placeholder|aria-label|content)="([^"]*)"/g)) {
  if (m[1] === 'content' && !/name="description"/.test(noScript.slice(Math.max(0, m.index - 60), m.index))) continue;
  if (TWO_WORDS.test(m[2])) failures.push(`index.html ${m[1]}="${m[2].slice(0, 80)}"`);
}
console.log(`  scanned ${files.length} JS files + index.html; whitelist: ${ALLOW.map(([, why]) => why).join('; ')}; console.* arguments`);
report('check_no_hardcoded_copy', failures);
