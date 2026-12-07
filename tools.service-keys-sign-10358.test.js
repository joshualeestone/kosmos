'use strict';
require('./test-support/tmpscope');   // kosmos#4273: every temp folder this file makes is removed when it exits
/**
 * kosmos#10358: tools/lib/service-keys-sign.js, run for real. It must reproduce the relay's service key set test vector
 * byte for byte (docs/token-format.md "Service key set test vectors": root seed 0x09, current seed 0x07, next seed 0x08,
 * seq 1, issued 2025-08-24), signature included (Ed25519 is deterministic), so what it writes is what the coordinator and
 * every board check. Then every refusal, and the folder left alone after each.
 *
 *   node --test tools.service-keys-sign-10358.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const sk = require('./engine/servicekeys');

const TOOL = path.join(__dirname, 'tools', 'lib', 'service-keys-sign.js');
// The vector, as tools.stage-service-keys-6587.test.js carries it (copied, not required: that file is a test).
const ROOT_PUB = 'MCowBQYDK2VwAyEA/RckOFqgx1tk+3jNYC+h2ZH96/drE8WO1wLqyDXp9hg=';
const VECTOR = '{\n  "type": "kosmos-service-keys",\n  "service_keys": [\n    {\n      "kid": "_oEsEvOrTOY",\n      "pub": "MCowBQYDK2VwAyEA6kpsY+KcUgq+9VB7Ey7F+ZVHdq6+vnuSQh7qaRRG0iw=",\n      "role": "current"\n    },\n    {\n      "kid": "XCm3jxCjWkk",\n      "pub": "MCowBQYDK2VwAyEAE5j2LG0aRXxRumpLXz29L2n8qTIWIY3ImX5Ba9F9k8o=",\n      "role": "next"\n    }\n  ],\n  "seq": 1,\n  "issued": "2025-08-24"\n}\n';
const VECTOR_SIG = 'Z4eSzkTKtuFexVyEhVtfSo2kWevcWC8xvaCNfxJVxInx40cOLCm6LtjLiX7fJ7oKWcDK+ydIXv+FybM4H2M3Bg==';
const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');
const keyFromSeed = (b) => crypto.createPrivateKey({ key: Buffer.concat([PKCS8, Buffer.alloc(32, b)]), format: 'der', type: 'pkcs8' });
const pem = (k) => k.export({ format: 'pem', type: 'pkcs8' });
const spki = (k) => crypto.createPublicKey(k).export({ format: 'der', type: 'spki' }).toString('base64');
const ROOT = keyFromSeed(0x09), CUR = keyFromSeed(0x07), NEXT = keyFromSeed(0x08), OTHER = keyFromSeed(0x0a);
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sksign-10358-'));
const run = (args, input = pem(ROOT)) => spawnSync(process.execPath, [TOOL, ...args], { input, encoding: 'utf8' });

test('the fixtures are the vector: seeds give the published keys', () => {
  assert.equal(spki(ROOT), ROOT_PUB);
  assert.ok(VECTOR.includes(spki(CUR)) && VECTOR.includes(spki(NEXT)));
});

test('it reproduces the relay test vector exactly, bytes and signature, and the board verifies it', () => {
  const out = dir();
  const r = run(['1', out, 'current=' + spki(CUR), 'next=' + spki(NEXT), '--issued', '2025-08-24']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(out, 'service-keys.json'), 'utf8'), VECTOR, 'the document bytes are the vector');
  assert.equal(fs.readFileSync(path.join(out, 'service-keys.json.sig'), 'utf8').trim(), VECTOR_SIG, 'the signature is the vector');
  assert.ok(r.stdout.includes('signed by recovery key ' + ROOT_PUB), r.stdout);
  const v = sk.verifyServiceKeySet({ bytes: fs.readFileSync(path.join(out, 'service-keys.json')), sig: fs.readFileSync(path.join(out, 'service-keys.json.sig'), 'utf8'), recoveryKeys: [ROOT_PUB] });
  assert.equal(v.ok, true, v.why);
  assert.deepEqual(v.keys.map((k) => k.role), ['current', 'next']);
  assert.deepEqual(fs.readdirSync(out).sort(), ['service-keys.json', 'service-keys.json.sig'], 'nothing else written, the private key least of all');
  const body = pem(ROOT).split('\n').filter((l) => l && !l.startsWith('-----')).join('');
  assert.ok(!(r.stdout + r.stderr).includes(body.slice(10, 40)), 'no part of the private key reaches the output');
});

test('CONTROL: the same set from another key does not verify against the vector root', () => {
  const out = dir();
  const r = run(['1', out, 'current=' + spki(CUR), '--issued', '2025-08-24'], pem(OTHER));
  assert.equal(r.status, 0, r.stderr);
  const v = sk.verifyServiceKeySet({ bytes: fs.readFileSync(path.join(out, 'service-keys.json')), sig: fs.readFileSync(path.join(out, 'service-keys.json.sig'), 'utf8'), recoveryKeys: [ROOT_PUB] });
  assert.equal(v.ok, false, 'a set signed by another key is refused, so the check above could fail');
});

test('without --issued the set carries today (UTC)', () => {
  const out = dir();
  assert.equal(run(['3', out, 'current=' + spki(CUR)]).status, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'service-keys.json'), 'utf8')).issued, new Date().toISOString().slice(0, 10));
});

test('refusals write nothing', () => {
  const out = dir();
  const cases = [
    [['1', out, 'current=' + spki(CUR)], 'not a key', 2, 'stdin is not a private key'],
    [['1', out, 'current=' + spki(CUR)], pem(CUR), 2, 'the signing key is a listed service key'],
    [['0', out, 'current=' + spki(CUR)], undefined, 1, 'seq 0'],
    [['2147483648', out, 'current=' + spki(CUR)], undefined, 1, 'seq over the max'],
    [['1', path.join(out, 'missing'), 'current=' + spki(CUR)], undefined, 1, 'no such folder'],
    [['1', out], undefined, 1, 'no key'],
    [['1', out, 'next=' + spki(CUR)], undefined, 1, 'no current key'],
    [['1', out, 'current=' + spki(CUR), 'current=' + spki(NEXT)], undefined, 1, 'two current keys'],
    [['1', out, 'primary=' + spki(CUR)], undefined, 1, 'a role that is not one'],
    [['1', out, spki(CUR)], undefined, 1, 'a key with no role'],
    [['1', out, 'current=' + spki(CUR), 'next=' + spki(CUR)], undefined, 1, 'a key named twice'],
    [['1', out, 'current=' + spki(CUR), 'next=' + spki(NEXT), 'retiring=' + spki(OTHER), 'next=' + spki(keyFromSeed(0x0b))], undefined, 1, 'four keys'],
    [['1', out, 'current=' + spki(CUR).replace(/=$/, '')], undefined, 1, 'a key without its padding'],
    [['1', out, 'current=' + spki(CUR), '--issued', '2025-02-30'], undefined, 1, 'a date that is not one'],
    [['1', out, 'current=' + spki(CUR), '--issued'], undefined, 1, '--issued with no date'],
  ];
  for (const [args, input, code, why] of cases) {
    const r = run(args, input);
    assert.equal(r.status, code, why + ': ' + r.stderr);
    assert.deepEqual(fs.readdirSync(out), [], why + ': nothing written');
  }
});

test('a set already in the folder: same or lower number refused, higher written, unreadable left alone', () => {
  const out = dir();
  assert.equal(run(['2', out, 'current=' + spki(CUR)]).status, 0);
  const before = fs.readFileSync(path.join(out, 'service-keys.json'));
  for (const seq of ['1', '2']) {
    const r = run([seq, out, 'current=' + spki(NEXT)]);
    assert.equal(r.status, 1, 'seq ' + seq);
    assert.match(r.stderr, /already holds set 2/);
  }
  assert.ok(fs.readFileSync(path.join(out, 'service-keys.json')).equals(before), 'the old set is untouched');
  const up = run(['3', out, 'current=' + spki(NEXT), 'retiring=' + spki(CUR)]);
  assert.equal(up.status, 0, up.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'service-keys.json'), 'utf8')).seq, 3);
  assert.deepEqual(fs.readdirSync(out).sort(), ['service-keys.json', 'service-keys.json.sig'], 'no temporary file left');
  const bad = dir();
  fs.writeFileSync(path.join(bad, 'service-keys.json'), 'garbage');
  const g = run(['5', bad, 'current=' + spki(CUR)]);
  assert.equal(g.status, 1);
  assert.equal(fs.readFileSync(path.join(bad, 'service-keys.json'), 'utf8'), 'garbage');
});

test('a .tmp left by an earlier run is refused, named, and left where it is', () => {
  for (const name of ['service-keys.json.tmp', 'service-keys.json.sig.tmp']) {
    const out = dir();
    fs.writeFileSync(path.join(out, name), 'earlier run');
    const r = run(['1', out, 'current=' + spki(CUR)]);
    assert.equal(r.status, 1, name);
    assert.match(r.stderr, /a \.tmp from an earlier run/);
    assert.ok(r.stderr.includes(name), 'the message names the file');
    assert.deepEqual(fs.readdirSync(out), [name], 'nothing written, and the earlier file not deleted');
    assert.equal(fs.readFileSync(path.join(out, name), 'utf8'), 'earlier run');
  }
});
