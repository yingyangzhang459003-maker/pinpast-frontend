// No "quote" key anywhere, and no question-bank shaped data outside tests/fixtures/ (00 §2.2 rule 3).
import { listFiles, read, isText, report } from './lib/walk.mjs';

const QUOTE_KEY = /["']quote["']\s*:|\bquote\s*:/;
const SELF = 'scripts/check_no_quote.mjs';
// Question-bank shape: an object carrying both a clue and an answer / coordinates.
const BANK_SHAPE = (src) => /"clue"\s*:/.test(src) && /"answer"\s*:\s*\{/.test(src);

const failures = [];
const files = listFiles().filter((f) => isText(f) && f !== SELF);
for (const f of files) {
  const src = read(f);
  src.split('\n').forEach((line, i) => {
    if (QUOTE_KEY.test(line)) failures.push(`${f}:${i + 1} quote key`);
  });
  if (/\.json$/.test(f) && !f.startsWith('tests/fixtures/') && BANK_SHAPE(src)) failures.push(`${f}: question data outside tests/fixtures/`);
}
console.log(`  ${files.length} text files scanned`);
report('check_no_quote', failures);
