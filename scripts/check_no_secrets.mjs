// D5 (frontend part): no keys, Creem identifiers or private keys anywhere in the public repo.
import { listFiles, read, isText, report } from './lib/walk.mjs';

const PATTERNS = [
  // Lower-case only: a key value such as creem_xxx. Upper-case env-var names (CREEM_WEBHOOK_SECRET) hold no secret.
  [/creem_/, 'Creem key prefix'],
  [/\bsk_[A-Za-z0-9]/, 'secret-key prefix'],
  [/x-api-key/i, 'API key header (server-side only)'],
  [/BEGIN [A-Z ]*PRIVATE KEY/, 'private key block'],
  [/\bprod_[A-Za-z0-9]{10,}/, 'Creem product id'],
  [/whsec_[A-Za-z0-9]/, 'webhook secret'],
];
const SELF = 'scripts/check_no_secrets.mjs';

const failures = [];
const files = listFiles().filter((f) => isText(f) && f !== SELF);
for (const f of files) {
  read(f).split('\n').forEach((line, i) => {
    for (const [re, why] of PATTERNS) if (re.test(line)) failures.push(`${f}:${i + 1} ${why}`);
  });
}
for (const f of listFiles()) if (/(^|\/)\.dev\.vars$|(^|\/)\.env(\.|$)/.test(f)) failures.push(`secret file present: ${f}`);
console.log(`  ${files.length} text files scanned`);
report('check_no_secrets', failures);
