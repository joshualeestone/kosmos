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
  assert.ok(r.stdout.includes('signed by the key whose public half is ' + ROOT_PUB), r.stdout);
  assert.match(r.stdout.split('\n')[0], /^CHECK BY HAND: no recovery key is built into this copy of Kosmos yet/, 'with none built in, the FIRST line says nothing checked it');
  const v = sk.verifyServiceKeySet({ bytes: fs.readFileSync(path.join(out, 'service-keys.json')), sig: fs.readFileSync(path.join(out, 'service-keys.json.sig'), 'utf8'), recoveryKeys: [ROOT_PUB] });
  assert.equal(v.ok, true, v.why);
  assert.deepEqual(v.keys.map((k) => k.role), ['current', 'next']);
  assert.deepEqual(fs.readdirSync(out).sort(), ['service-keys.json', 'service-keys.json.sig'], 'nothing else written, the private key least of all');
  const body = pem(ROOT).split('\n').filter((l) => l && !l.startsWith('-----')).join('');
  const said = r.stdout + r.stderr;
  // Every 8-character window of the key's body after the fixed PKCS#8 header (the first 22 characters are the same for every Ed25519 key).
  for (let i = 22; i + 8 <= body.length; i++) assert.ok(!said.includes(body.slice(i, i + 8)), 'no part of the private key reaches the output (at ' + i + ')');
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

test('refusals write nothing, and each says its own reason', () => {
  const out = dir();
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 }).privateKey.export({ format: 'pem', type: 'pkcs8' });
  const locked = ROOT.export({ format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase: 'x' });
  const cases = [
    [['1', out, 'current=' + spki(CUR)], 'not a key', 2, /does not hold a PKCS#8 private key/],
    [['1', out, 'current=' + spki(CUR)], locked, 2, /passphrase-protected/],
    [['1', out, 'current=' + spki(CUR)], rsa, 2, /not an Ed25519 key/],
    [['1', out, 'current=' + spki(CUR)], pem(CUR), 2, /one of the service keys named/],
    [['0', out, 'current=' + spki(CUR)], undefined, 1, /sequence number/],
    [['2147483648', out, 'current=' + spki(CUR)], undefined, 1, /sequence number/],
    [['1', path.join(out, 'missing'), 'current=' + spki(CUR)], undefined, 1, /folder to write to does not exist/],
    [['1', out], undefined, 1, /name at least one key/],
    [['1', out, 'next=' + spki(CUR)], undefined, 1, /exactly one current key/],
    [['1', out, 'current=' + spki(CUR), 'current=' + spki(NEXT)], undefined, 1, /exactly one current key/],
    [['1', out, 'primary=' + spki(CUR)], undefined, 1, /the role one of/],
    [['1', out, spki(CUR)], undefined, 1, /the role one of/],
    [['1', out, 'current=' + spki(CUR), 'next=' + spki(CUR)], undefined, 1, /named twice/],
    [['1', out, 'current=' + spki(CUR), 'next=' + spki(NEXT), 'retiring=' + spki(OTHER), 'next=' + spki(keyFromSeed(0x0b))], undefined, 1, /at most 3 keys/],
    [['1', out, 'current=' + spki(CUR).replace(/=$/, '')], undefined, 1, /key 1 is not an Ed25519 public key/],
    [['1', out, 'current=' + spki(CUR), '--issued', '2025-02-30'], undefined, 1, /real date/],
    [['1', out, 'current=' + spki(CUR), '--issued', '0000-01-01'], undefined, 1, /real date/],
    [['1', out, 'current=' + spki(CUR), '--issued'], undefined, 1, /real date/],
    [['1', out, 'current=' + spki(CUR), '--issued', '2025-08-24', '--issued', '2025-08-25'], undefined, 1, /given twice/],
  ];
  for (const [args, input, code, why] of cases) {
    const r = run(args, input);
    assert.equal(r.status, code, why + ': ' + r.stderr);
    assert.match(r.stderr, why);
    assert.deepEqual(fs.readdirSync(out), [], why + ': nothing written');
  }
  // CONTROL: the same arguments with the fault removed are written, so each refusal above is the fault's.
  assert.equal(run(['1', out, 'current=' + spki(CUR), '--issued', '2025-08-24']).status, 0);
});

test('a set that is there but cannot be read is refused and left alone (the rollback guard is not bypassed)', { skip: process.platform === 'win32' || process.getuid?.() === 0 ? 'needs file modes that bind this user' : false }, () => {
  const out = dir();
  assert.equal(run(['99', out, 'current=' + spki(CUR)]).status, 0);
  const f = path.join(out, 'service-keys.json');
  const before = fs.readFileSync(f);
  fs.chmodSync(f, 0o000);
  try {
    const r = run(['1', out, 'current=' + spki(NEXT)]);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /cannot be read \(EACCES\)/);
  } finally { fs.chmodSync(f, 0o644); }
  assert.ok(fs.readFileSync(f).equals(before), 'set 99 is untouched');
  // The same for a folder where the set would be: refused before anything is signed or renamed.
  const out2 = dir();
  fs.mkdirSync(path.join(out2, 'service-keys.json'));
  const r2 = run(['1', out2, 'current=' + spki(CUR)]);
  assert.equal(r2.status, 1, r2.stderr);
  assert.match(r2.stderr, /cannot be read \(EISDIR\)/);
  assert.deepEqual(fs.readdirSync(out2), ['service-keys.json']);
  // And its sibling, the release key list signer, which had the same gap.
  const out3 = dir();
  const rk = path.join(out3, 'release-keys.json');
  fs.writeFileSync(rk, '{"seq": 99}');
  fs.chmodSync(rk, 0o000);
  try {
    const r3 = spawnSync(process.execPath, [path.join(__dirname, 'tools', 'lib', 'release-keys-sign.js'), '1', out3, spki(CUR)], { input: pem(ROOT), encoding: 'utf8' });
    assert.equal(r3.status, 1, r3.stderr);
    assert.match(r3.stderr, /cannot be read \(EACCES\)/);
  } finally { fs.chmodSync(rk, 0o644); }
  assert.deepEqual(fs.readdirSync(out3), ['release-keys.json']);
});

/* In-process, through the test-only seams, for the branches no command line can reach. */
const tool = require('./tools/lib/service-keys-sign');
function inproc(args, seams, input = pem(ROOT)) {
  const said = []; const was = console.error; const wasLog = console.log;
  console.error = (m) => said.push(String(m)); console.log = () => {};
  try { return { code: tool.main(args, input, seams), said: said.join('\n') }; } finally { console.error = was; console.log = wasLog; }
}

test('the bytes signed are the bytes this run wrote: a swap in between is refused, nothing signed or moved', () => {
  const out = dir();
  const real = fs.readFileSync;
  let swapped = false;
  fs.readFileSync = function (p, ...rest) {
    if (!swapped && String(p).endsWith('service-keys.json.tmp')) { swapped = true; return Buffer.from(real.call(fs, p, 'utf8').replace(spki(CUR), spki(OTHER))); }
    return real.call(fs, p, ...rest);
  };
  let r;
  try { r = inproc(['1', out, 'current=' + spki(CUR)], {}); } finally { fs.readFileSync = real; }
  assert.ok(swapped, 'CONTROL: the swap happened');
  assert.equal(r.code, 1);
  assert.match(r.said, /changed .* between writing and signing/);
  assert.deepEqual(fs.readdirSync(out), [], 'no pair, no temporary file');
});

test('a check that fails before the move removes this run\'s files; one that names other keys is refused too', () => {
  const out = dir();
  let r = inproc(['1', out, 'current=' + spki(CUR)], { verify: () => ({ ok: false, why: 'made to fail' }) });
  assert.equal(r.code, 1); assert.match(r.said, /did not check out: made to fail/);
  assert.deepEqual(fs.readdirSync(out), []);
  r = inproc(['1', out, 'current=' + spki(CUR)], { verify: (o) => ({ ...sk.verifyServiceKeySet(o), keys: [{ kid: 'x', pub: spki(OTHER), role: 'current' }] }) });
  assert.equal(r.code, 1); assert.match(r.said, /does not name the keys given/);
  assert.deepEqual(fs.readdirSync(out), []);
});

test('a set that appears while the run is signing (a shared folder) is not replaced: nothing is moved', () => {
  for (const [label, plant] of [['a higher set', (out) => fs.writeFileSync(path.join(out, 'service-keys.json'), '{"seq": 50}')], ['a folder of that name', (out) => fs.mkdirSync(path.join(out, 'service-keys.json'))]]) {
    const out = dir();
    let planted = false;
    const r = inproc(['2', out, 'current=' + spki(CUR)], { verify: (o) => { plant(out); planted = true; return sk.verifyServiceKeySet(o); } });
    assert.ok(planted, label + ': CONTROL, planted between signing and the move');
    assert.equal(r.code, 1, label);
    assert.match(r.said, /appeared while this run was signing/, label);
    assert.deepEqual(fs.readdirSync(out), ['service-keys.json'], label + ': only what was planted, no pair, no temporary file');
  }
});

test('argument text is never echoed in a refusal', () => {
  const out = dir();
  const pasted = pem(ROOT).split('\n')[1];
  for (const a of ['current=' + pasted, pasted]) {
    const r = run(['1', out, a]);
    assert.equal(r.status, 1);
    assert.ok(!r.stderr.includes(pasted.slice(0, 12)), 'none of the argument is printed: ' + r.stderr);
  }
});

test('a check that fails AFTER the move leaves the pair and says not to publish it', () => {
  const out = dir();
  let n = 0;
  const r = inproc(['1', out, 'current=' + spki(CUR)], { verify: (o) => (++n === 1 ? sk.verifyServiceKeySet(o) : { ok: false, why: 'made to fail' }) });
  assert.equal(n, 2, 'CONTROL: the second check ran');
  assert.equal(r.code, 1); assert.match(r.said, /still in place as .*service-keys\.json and .*service-keys\.json\.sig: do not publish it/);
  assert.deepEqual(fs.readdirSync(out).sort(), ['service-keys.json', 'service-keys.json.sig']);
  // And a second check that passes but on OTHER bytes (a different sha256) is a failure too.
  const out2 = dir(); let m = 0;
  const r2 = inproc(['1', out2, 'current=' + spki(CUR)], { verify: (o) => { const v = sk.verifyServiceKeySet(o); return ++m === 1 ? v : { ...v, sha256: 'f'.repeat(64) }; } });
  assert.equal(m, 2); assert.equal(r2.code, 1); assert.match(r2.said, /its bytes changed/);
});

function failSecondMove(alsoRestore) {
  const real = fs.renameSync; const seen = { failed: false };
  fs.renameSync = function (a, b) {
    const to = String(b);
    if (to.endsWith('service-keys.json')) { seen.failed = true; const e = new Error('made to fail'); e.code = 'EPERM'; throw e; }
    if (alsoRestore && String(a).endsWith('.sig.old')) { const e = new Error('made to fail'); e.code = 'EPERM'; throw e; }
    return real.call(fs, a, b);
  };
  return { seen, undo: () => { fs.renameSync = real; } };
}

test('a second move that fails renames the previous signature back, so the previous pair still verifies', () => {
  const out = dir();
  assert.equal(run(['1', out, 'current=' + spki(CUR)]).status, 0);
  const oldSet = fs.readFileSync(path.join(out, 'service-keys.json'));
  const oldSig = fs.readFileSync(path.join(out, 'service-keys.json.sig'));
  const f = failSecondMove(false); let r;
  try { r = inproc(['2', out, 'current=' + spki(NEXT)], {}); } finally { f.undo(); }
  assert.ok(f.seen.failed, 'CONTROL: the second move was made to fail');
  assert.equal(r.code, 1); assert.match(r.said, /previous pair is as it was/);
  assert.deepEqual(fs.readdirSync(out).sort(), ['service-keys.json', 'service-keys.json.sig'], 'no temporary or .old file left');
  assert.ok(fs.readFileSync(path.join(out, 'service-keys.json')).equals(oldSet));
  assert.ok(fs.readFileSync(path.join(out, 'service-keys.json.sig')).equals(oldSig), 'the previous signature is back');
  assert.equal(sk.verifyServiceKeySet({ bytes: oldSet, sig: oldSig.toString(), recoveryKeys: [ROOT_PUB] }).ok, true, 'and the previous pair still verifies');
});

test('with no previous pair, a failed second move leaves no signature behind', () => {
  const out = dir();
  const f = failSecondMove(false); let r;
  try { r = inproc(['1', out, 'current=' + spki(CUR)], {}); } finally { f.undo(); }
  assert.ok(f.seen.failed);
  assert.equal(r.code, 1); assert.match(r.said, /previous pair is as it was/);
  assert.deepEqual(fs.readdirSync(out), []);
});

test('if the previous signature cannot be put back, it says so, keeps it in .sig.old, and the next run will not start beside it', () => {
  const out = dir();
  assert.equal(run(['1', out, 'current=' + spki(CUR)]).status, 0);
  const oldSig = fs.readFileSync(path.join(out, 'service-keys.json.sig'));
  const f = failSecondMove(true); let r;
  try { r = inproc(['2', out, 'current=' + spki(NEXT)], {}); } finally { f.undo(); }
  assert.equal(r.code, 1); assert.match(r.said, /could NOT be put back.*sig\.old/);
  assert.ok(fs.readFileSync(path.join(out, 'service-keys.json.sig.old')).equals(oldSig), 'the old signature is kept aside');
  const next = run(['3', out, 'current=' + spki(NEXT)]);
  assert.equal(next.status, 1); assert.match(next.stderr, /sig\.old/);
});

test('a .sig.old from an unfinished run is named as the previous signature, not a leftover to delete', () => {
  const out = dir();
  fs.writeFileSync(path.join(out, 'service-keys.json.sig.old'), 'previous');
  const r = run(['1', out, 'current=' + spki(CUR)]);
  assert.equal(r.status, 1); assert.match(r.stderr, /it is the previous signature.*Do not delete it/);
  assert.deepEqual(fs.readdirSync(out), ['service-keys.json.sig.old']);
});

test('on a disk without hard links the previous signature is copied aside instead, and the new pair is written', () => {
  const out = dir();
  assert.equal(run(['1', out, 'current=' + spki(CUR)]).status, 0);
  const real = fs.linkSync; let refused = false;
  fs.linkSync = () => { refused = true; const e = new Error('no links here'); e.code = 'ENOTSUP'; throw e; };
  let r;
  try { r = inproc(['2', out, 'current=' + spki(NEXT)], {}); } finally { fs.linkSync = real; }
  assert.ok(refused, 'CONTROL: the link was refused');
  assert.equal(r.code, 0, r.said);
  assert.deepEqual(fs.readdirSync(out).sort(), ['service-keys.json', 'service-keys.json.sig'], 'no .old left after success');
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'service-keys.json'), 'utf8')).seq, 2);
});

test('a failed FIRST move leaves the previous pair and no .sig.old', () => {
  const out = dir();
  assert.equal(run(['1', out, 'current=' + spki(CUR)]).status, 0);
  const before = fs.readFileSync(path.join(out, 'service-keys.json.sig'));
  const real = fs.renameSync; let failed = false;
  fs.renameSync = function (a, b) { if (String(b).endsWith('.json.sig')) { failed = true; const e = new Error('made to fail'); e.code = 'EPERM'; throw e; } return real.call(fs, a, b); };
  let r;
  try { r = inproc(['2', out, 'current=' + spki(NEXT)], {}); } finally { fs.renameSync = real; }
  assert.ok(failed);
  assert.equal(r.code, 1); assert.match(r.said, /previous pair is as it was/);
  assert.deepEqual(fs.readdirSync(out).sort(), ['service-keys.json', 'service-keys.json.sig']);
  assert.ok(fs.readFileSync(path.join(out, 'service-keys.json.sig')).equals(before));
});

test('with no previous signature, one that cannot be removed after a failed move is named as the NEW signature', () => {
  const out = dir();
  const realRename = fs.renameSync; const realRm = fs.rmSync;
  fs.renameSync = function (a, b) { if (String(b).endsWith('service-keys.json')) { const e = new Error('made to fail'); e.code = 'EPERM'; throw e; } return realRename.call(fs, a, b); };
  fs.rmSync = function (p, o) { if (String(p).endsWith('service-keys.json.sig')) { const e = new Error('made to fail'); e.code = 'EBUSY'; throw e; } return realRm.call(fs, p, o); };
  let r;
  try { r = inproc(['1', out, 'current=' + spki(CUR)], {}); } finally { fs.renameSync = realRename; fs.rmSync = realRm; }
  assert.equal(r.code, 1); assert.match(r.said, /the NEW signature could not be removed/);
  assert.doesNotMatch(r.said, /sig\.old/);
});

test('a .sig.old that cannot be removed after success is said, and the run still succeeds', () => {
  const out = dir();
  assert.equal(run(['1', out, 'current=' + spki(CUR)]).status, 0);
  const realRm = fs.rmSync;
  fs.rmSync = function (p, o) { if (String(p).endsWith('.sig.old')) { const e = new Error('made to fail'); e.code = 'EBUSY'; throw e; } return realRm.call(fs, p, o); };
  let r;
  try { r = inproc(['2', out, 'current=' + spki(NEXT)], {}); } finally { fs.rmSync = realRm; }
  assert.equal(r.code, 0); assert.match(r.said, /could not be removed.*delete that file by hand/);
});

test('a signature that is a link is refused, not replaced', { skip: process.platform === 'win32' ? 'symlinks need rights on Windows' : false }, () => {
  const out = dir();
  fs.writeFileSync(path.join(out, 'elsewhere.sig'), 'x');
  fs.symlinkSync(path.join(out, 'elsewhere.sig'), path.join(out, 'service-keys.json.sig'));
  const r = run(['1', out, 'current=' + spki(CUR)]);
  assert.equal(r.status, 1); assert.match(r.stderr, /not a plain file/);
  assert.deepEqual(fs.readdirSync(out).sort(), ['elsewhere.sig', 'service-keys.json.sig']);
});

test('an OpenSSH private key is named as the wrong format, not as a copy error', () => {
  const out = dir();
  const r = run(['1', out, 'current=' + spki(CUR)], '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----\n');
  assert.equal(r.status, 2); assert.match(r.stderr, /OpenSSH private key; this needs a PKCS#8 PEM/);
  assert.deepEqual(fs.readdirSync(out), []);
});

test('a check that passes without a digest is not taken', () => {
  const out = dir();
  const r = inproc(['1', out, 'current=' + spki(CUR)], { verify: (o) => { const v = sk.verifyServiceKeySet(o); delete v.sha256; return v; } });
  assert.equal(r.code, 1); assert.match(r.said, /no digest/);
  assert.deepEqual(fs.readdirSync(out), []);
});

test('a set with no sequence number is refused with "move it aside", not "a higher number"', () => {
  const out = dir();
  fs.writeFileSync(path.join(out, 'service-keys.json'), '{"type": "kosmos-service-keys"}');
  const r = run(['5', out, 'current=' + spki(CUR)]);
  assert.equal(r.status, 1); assert.match(r.stderr, /no sequence number; look at it, then move it aside/);
});

test('with a terminal on stdin, both signers refuse rather than wait for a pasted key', () => {
  for (const t of ['service-keys-sign', 'release-keys-sign']) {
    const { ttyRefusal } = require('./tools/lib/' + t);
    assert.match(ttyRefusal({ isTTY: true }) || '', /pipe the recovery key in/, t);
    assert.equal(ttyRefusal({ isTTY: false }), null, t + ': CONTROL, a pipe is taken');
    // And the command itself refuses: run for real, with a preload that makes stdin say it is a terminal, and a key
    // on the pipe that would otherwise be signed.
    const pre = path.join(dir(), 'tty.js');
    fs.writeFileSync(pre, "Object.defineProperty(process.stdin, 'isTTY', { value: true });\n");
    const out = dir();
    const args = t === 'service-keys-sign' ? ['1', out, 'current=' + spki(CUR)] : ['1', out, spki(CUR)];
    const r = spawnSync(process.execPath, ['--require', pre, path.join(__dirname, 'tools', 'lib', t + '.js'), ...args], { input: pem(ROOT), encoding: 'utf8' });
    assert.equal(r.status, 2, t + ': ' + r.stderr);
    assert.match(r.stderr, /pipe the recovery key in/, t);
    assert.deepEqual(fs.readdirSync(out), [], t + ': nothing written');
    // CONTROL: the same run without the preload signs.
    assert.equal(spawnSync(process.execPath, [path.join(__dirname, 'tools', 'lib', t + '.js'), ...args], { input: pem(ROOT), encoding: 'utf8' }).status, 0, t + ': CONTROL');
  }
});

test('with a recovery key built in: another signing key is refused (exit 2), and the built-in key named as a service key is refused (exit 1)', () => {
  const out = dir();
  let r = inproc(['1', out, 'current=' + spki(CUR)], { RECOVERY_KEYS: [spki(OTHER)] });
  assert.equal(r.code, 2); assert.match(r.said, /not the Kosmos recovery key/);
  r = inproc(['1', out, 'current=' + spki(CUR), 'next=' + spki(OTHER)], { RECOVERY_KEYS: [spki(OTHER)] }, pem(OTHER));
  assert.equal(r.code, 1); assert.match(r.said, /built-in recovery key/);
  assert.deepEqual(fs.readdirSync(out), []);
  // CONTROL: the right key with it built in signs.
  r = inproc(['1', out, 'current=' + spki(CUR)], { RECOVERY_KEYS: [ROOT_PUB] });
  assert.equal(r.code, 0, r.said);
});

test('a release signing key is refused as the signing key, even before a recovery key is built in (exit 2)', () => {
  const out = dir();
  let r = inproc(['1', out, 'current=' + spki(CUR)], { RECOVERY_KEYS: [], KEYS: [spki(OTHER), ROOT_PUB] });
  assert.equal(r.code, 2, r.said); assert.match(r.said, /that private key is a release key/);
  assert.deepEqual(fs.readdirSync(out), [], 'nothing written');
  // CONTROL: the same run with the signing key not among the release keys signs.
  r = inproc(['1', out, 'current=' + spki(CUR)], { RECOVERY_KEYS: [], KEYS: [spki(OTHER)] });
  assert.equal(r.code, 0, r.said);
  // A shipped release key named as a service key is refused too (exit 1), before anything is written.
  const out2 = dir();
  r = inproc(['1', out2, 'current=' + spki(CUR), 'next=' + spki(NEXT)], { RECOVERY_KEYS: [], KEYS: [spki(NEXT)] });
  assert.equal(r.code, 1, r.said); assert.match(r.said, /a key in the set is a shipped release key/);
  assert.deepEqual(fs.readdirSync(out2), []);
  // The default is the release key list this copy ships (manifest-verify KEYS): with no KEYS seam, keys added to that
  // very list are refused both ways, and the same runs without them sign. This relies on KEYS being a plain array; if
  // it is ever frozen, test the default by identity instead.
  const shipped = require('./engine/manifest-verify').KEYS;
  const n = shipped.length;
  shipped.push(ROOT_PUB, spki(NEXT));
  try {
    r = inproc(['1', dir(), 'current=' + spki(CUR)], { RECOVERY_KEYS: [] });
    assert.equal(r.code, 2, r.said); assert.match(r.said, /that private key is a release key/);
    r = inproc(['1', dir(), 'current=' + spki(CUR), 'next=' + spki(NEXT)], { RECOVERY_KEYS: [] }, pem(OTHER));
    assert.equal(r.code, 1, r.said); assert.match(r.said, /a key in the set is a shipped release key/);
  } finally { shipped.length = n; }
  assert.equal(inproc(['1', dir(), 'current=' + spki(CUR), 'next=' + spki(NEXT)], { RECOVERY_KEYS: [] }).code, 0, 'CONTROL: NEXT not shipped, it signs');
  assert.equal(inproc(['1', dir(), 'current=' + spki(CUR)], { RECOVERY_KEYS: [] }).code, 0, 'CONTROL: not in the shipped list, it signs');
});

test('--issued after tomorrow (UTC) is refused; today and tomorrow are taken', () => {
  const today = () => new Date('2025-08-24T23:30:00Z');
  { const out = dir(); assert.equal(inproc(['1', out, 'current=' + spki(CUR)], { RECOVERY_KEYS: [], today }).code, 0);
    assert.match(fs.readFileSync(path.join(out, 'service-keys.json'), 'utf8'), /"issued": "2025-08-24"/, 'with no --issued the set carries the day of the same clock'); }
  for (const [d, code] of [['2025-08-26', 1], ['2026-08-24', 1], ['2025-08-25', 0], ['2025-08-24', 0], ['2025-08-01', 0]]) {
    const out = dir();
    const r = inproc(['1', out, 'current=' + spki(CUR), '--issued', d], { RECOVERY_KEYS: [], today });
    assert.equal(r.code, code, d + ': ' + r.said);
    if (code === 1) { assert.match(r.said, /--issued is after tomorrow \(2025-08-25 UTC\)/); assert.deepEqual(fs.readdirSync(out), []); }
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
