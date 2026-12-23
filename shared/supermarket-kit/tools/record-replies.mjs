// Hand-run recording script (not part of the package source, not run by the build, the tests or CI).
//
// The owner runs this on their own machine to record one real reply as a test fixture. It makes ONE request, scrubs
// secrets and personal details to fixed placeholders, and saves test/fixtures/<call>.json.
//
//   node tools/record-replies.mjs <request-file.json> <call-name> [--add-known-ids]
//
// <request-file.json> describes one request recorded from your own session:
//   { "method": "POST", "url": "https://...", "headers": { "Authorization": "Bearer ${NABBIT_TOKEN}" }, "body": "..." }
// Any ${NAME} in the file is replaced from the environment variable NAME, so credentials and tokens are never
// typed into a file. Every value used that way is then scrubbed from the saved reply.
// <call-name> names the fixture, for example new-world-search-milk (letters, digits, hyphens).
//
// Product ids (long identifiers) are kept because tests need them. They are listed on screen; with
// --add-known-ids they are also added to test/fixtures/known-product-ids.json. Read the list first: if one
// of them is a secret, delete the fixture instead.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLACEHOLDER = '<REDACTED>';
const KEPT_HEADERS = ['content-type', 'retry-after'];
const here = dirname(fileURLToPath(import.meta.url));
const fixtureDir = join(here, '..', 'test', 'fixtures');

const [requestFile, callName, ...flags] = process.argv.slice(2);
if (!requestFile || !callName || !/^[a-z0-9][a-z0-9-]*$/i.test(callName)) {
  console.error('usage: node tools/record-replies.mjs <request-file.json> <call-name> [--add-known-ids]');
  process.exit(2);
}

const secrets = [];
function fillFromEnvironment(text) {
  return text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name) => {
    const value = process.env[name];
    if (value === undefined || value === '') {
      console.error(`environment variable ${name} is not set`);
      process.exit(2);
    }
    secrets.push(value);
    return value;
  });
}

function scrub(text) {
  let out = text;
  for (const secret of secrets) out = out.split(secret).join(PLACEHOLDER);
  return out
    .replace(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, PLACEHOLDER)
    .replace(/\bBearer\s+(?!<REDACTED>)[^\s"',]+/gi, `Bearer ${PLACEHOLDER}`)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, PLACEHOLDER);
}

const request = JSON.parse(fillFromEnvironment(readFileSync(requestFile, 'utf8')));
const response = await fetch(request.url, { method: request.method ?? 'GET', headers: request.headers, body: request.body });
const bodyText = await response.text();

const headers = {};
for (const [name, value] of response.headers) if (KEPT_HEADERS.includes(name.toLowerCase())) headers[name.toLowerCase()] = scrub(value);

const fixture = { call: callName, reply: { status: response.status, headers, body: scrub(bodyText) } };
const target = join(fixtureDir, `${callName}.json`);
writeFileSync(target, `${JSON.stringify(fixture, null, 2)}\n`);

const longRuns = [...new Set(JSON.stringify(fixture).match(/[A-Za-z0-9]{32,}/g) ?? [])];
console.log(`saved ${target} (status ${response.status})`);
if (longRuns.length > 0) {
  console.log('long identifiers kept in this fixture (check each is a product id, not a secret):');
  for (const run of longRuns) console.log(`  ${run}`);
  if (flags.includes('--add-known-ids')) {
    const listFile = join(fixtureDir, 'known-product-ids.json');
    const known = existsSync(listFile) ? JSON.parse(readFileSync(listFile, 'utf8')) : [];
    writeFileSync(listFile, `${JSON.stringify([...new Set([...known, ...longRuns])], null, 2)}\n`);
    console.log('added to known-product-ids.json');
  } else {
    console.log('re-run with --add-known-ids to list them, or add them to test/fixtures/known-product-ids.json by hand.');
  }
}
