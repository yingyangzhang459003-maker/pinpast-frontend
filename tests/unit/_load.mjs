// Loads the browser IIFE modules in node (each also assigns module.exports).
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
export const load = (rel) => require(path.join(ROOT, rel));
export const json = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
