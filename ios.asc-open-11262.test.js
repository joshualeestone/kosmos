'use strict';
// kosmos#11262: an iPhone upload asks App Store Connect first, and the hosted archive workflow holds no secret.
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { compareVersions, refusal, read, main } = require('./ios/tools/asc-open.js');

const onSale = [{ version: '1.0', state: 'READY_FOR_SALE' }];

test('versions compare by number, not by text', () => {
  assert.equal(compareVersions('1.10', '1.9'), 1);
  assert.equal(compareVersions('1.1', '1.1.0'), 0);
  assert.equal(compareVersions('1.0', '1.1'), -1);
});

test('a version Apple has approved is refused, and the next one is open', () => {
  assert.match(refusal({ version: '1.0', build: '91', versions: onSale, builds: ['90'] }), /version 1\.0 is not above 1\.0/);
  assert.equal(refusal({ version: '1.1', build: '91', versions: onSale, builds: ['90'] }), null);
});

test('a version still in review keeps taking builds; a state this file does not know counts as approved', () => {
  const at = (state) => refusal({ version: '1.1', build: '91', versions: [...onSale, { version: '1.1', state }], builds: [] });
  assert.equal(at('PREPARE_FOR_SUBMISSION'), null);
  assert.equal(at('REJECTED'), null);
  assert.match(at('PENDING_DEVELOPER_RELEASE'), /already approved/);
  assert.match(at('SOMETHING_NEW'), /already approved/);
});

test('a build number at or below the newest is refused, compared by number', () => {
  const at = (build) => refusal({ version: '1.1', build, versions: onSale, builds: ['9', '90', '89'] });
  assert.match(at('90'), /use 91 or higher/);
  assert.match(at('9'), /use 91 or higher/);
  assert.equal(at('100'), null);
});

test('an app with no version and no build yet is open', () => {
  assert.equal(refusal({ version: '1.0', build: '1', versions: [], builds: [] }), null);
});

test('read takes the app whose bundle id is exactly the one asked for', async () => {
  const asked = [];
  const get = async (p) => {
    asked.push(p);
    if (p.startsWith('/v1/apps?')) return { data: [{ id: 'other', attributes: { bundleId: 'io.kosmos.app.beta' } }, { id: 'ours', attributes: { bundleId: 'io.kosmos.app' } }] };
    if (p.includes('/appStoreVersions')) return { data: [{ attributes: { versionString: '1.0', appVersionState: 'READY_FOR_DISTRIBUTION' } }] };
    return { data: [{ attributes: { version: '90' } }] };
  };
  assert.deepEqual(await read(get, 'io.kosmos.app'), { versions: [{ version: '1.0', state: 'READY_FOR_DISTRIBUTION' }], builds: ['90'] });
  assert.ok(asked[1].startsWith('/v1/apps/ours/') && asked[2].includes('filter[app]=ours'));
  await assert.rejects(read(async () => ({ data: [] }), 'io.kosmos.app'), /sees no app/);
});

test('two versions at once, or an empty one, is refused before the key is read', async (t) => {
  const said = [];
  t.mock.method(console, 'error', (line) => said.push(line));
  for (const version of ['1.0\n1.1', '', '1.x']) assert.equal(await main(['/no/such/key', 'ID', 'issuer', 'io.kosmos.app', version, '91']), 2);
  assert.equal(said.filter((l) => l.includes('not one plain version')).length, 3);
  assert.equal(await main(['/no/such/key', 'ID', 'issuer', 'io.kosmos.app', '1.1', '91']), 2);
  assert.match(said.at(-1), /key file could not be read/);
});

test('the hosted archive workflow is started by hand only, and names no secret', () => {
  const text = fs.readFileSync(path.join(__dirname, '.github/workflows/ios-archive.yml'), 'utf8');
  const code = text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  assert.match(code, /^on:\n {2}workflow_dispatch:/m);
  assert.doesNotMatch(code, /^ {2}(push|pull_request|pull_request_target|schedule|workflow_run):/m);
  assert.doesNotMatch(code, /secrets\b|\.p8|\.p12/i);
  assert.match(code, /CODE_SIGNING_ALLOWED=NO/);
  assert.match(code, /^permissions:\n {2}contents: read$/m);
});
