// Entry so that `node --test tests/unit` works on every Node version: newer Node treats the positional
// argument as a file/glob and resolves the directory to this index.js, which loads every *.test.mjs here.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

for (const f of fs.readdirSync(__dirname).filter((x) => x.endsWith('.test.mjs')).sort()) {
  import(pathToFileURL(path.join(__dirname, f)).href);
}
