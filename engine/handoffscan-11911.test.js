'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11911: the pickup line names the handoff's credential-shaped lines, by number only. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const scan = require('./handoffscan');
const secretmask = require('./secretmask');
const handoffRestart = require('./handoff-restart');

// Assembled at run time so no scanner of this repo reads a key in the source.
const KEY = ['sk', 'ant', 'api03', 'Zq7Xw2Lp9Rt4Vb6Nm8Kc1Hd3Fg5Js0Ya'].join('-');
const PAT = 'github' + '_pat_' + '11ABCDEFG0aBcDeFgHiJkL_mNoPqRsTuVwXyZ0123456789abcdefABCDEF';
const USERPASS_URL = 'https://deploy:' + 'hunter2hunter2' + '@example.com/repo.git';
// A path long enough that secretmask's catch-all fires on it: the shape every fleet false hit had (12-27).
const LONG_PATH = '/Users/someone/Library/Application Support/Kosmos/worktrees/kosmos-nodesign3-11865-a7f3/tools/lib/sign-node.sh';
const SHA = 'decc77eb72b4f4217bd9304ab7bc117c23eec887';

const ordinary = [
  '# Handoff, 2026-12-27',
  '- Branch nodesign3-11865 at ' + SHA + ', pushed.',
  '- Worktree ' + LONG_PATH,
  '- Run https://github.com/joshualeestone/kosmos/actions/runs/52141740261',
  '- KOSMOS_SIGN_NODE_OURS=1 builds our node.',
];

test('CONTROL: secretmask fires its catch-all on the long path, so the exclusion is what keeps it out', () => {
  const kinds = secretmask.mask(LONG_PATH).fired.map((f) => f.kind);
  assert.ok(kinds.includes('long_token'), 'the control path no longer fires long_token: ' + kinds.join(','));
  assert.deepEqual(scan.credentialLines(LONG_PATH), []);
});

test('an ordinary handoff (paths, a sha, a run link, a switch) has no credential lines', () => {
  assert.deepEqual(scan.credentialLines(ordinary.join('\n')), []);
});

test('finds a key, a token and a password in a web address, by line number', () => {
  const lines = [...ordinary, 'key: ' + KEY, '', 'token ' + PAT, 'remote ' + USERPASS_URL];
  assert.deepEqual(scan.credentialLines(lines.join('\n')), [6, 8, 9]);
});

test('maskUncached answers as mask does and takes no cache slot; a scan leaves the cache as it was (reviews 1 and 2)', () => {
  const fresh = (n) => 'note ' + n + ' ' + Date.now() + ' token ' + PAT;
  for (const t of [...ordinary, KEY, PAT, USERPASS_URL, LONG_PATH]) {
    assert.deepEqual(secretmask.maskUncached(t), secretmask.mask(t), JSON.stringify(t.slice(0, 20)));
  }
  const before = secretmask.fragmentIndexStats().maskCacheEntries;
  assert.equal(typeof before, 'number');
  secretmask.maskUncached(fresh('a'));
  scan.credentialLines([fresh('b'), fresh('c'), KEY + ' ' + Date.now()].join('\n'));
  assert.equal(secretmask.fragmentIndexStats().maskCacheEntries, before, 'the scan took cache slots');
  secretmask.mask(fresh('d'));
  assert.equal(secretmask.fragmentIndexStats().maskCacheEntries, before + 1, 'CONTROL: mask() of a new text takes a slot');
});

test('a private key block is reported from BEGIN through END; one with no END stops at the cap; one on a single line is one line (review 2)', () => {
  const B = '-----BEGIN ' + 'RSA PRIVATE KEY-----', E = '-----END ' + 'RSA PRIVATE KEY-----';
  const body = ['MIIEowIBAAKCAQEA7d3Q9x2Lp4Rt8Vb6Nm1Kc3Hd5Fg7Js9Ya0Zq2Xw4', 'Lp6Rt8Vb0Nm2Kc4Hd6Fg8Js0Ya1Zq3Xw5Lp7Rt9Vb1Nm3Kc5Hd7Fg9Js1'];
  assert.deepEqual(scan.credentialLines(['a', B, ...body, E, 'after'].join('\n')), [2, 3, 4, 5]);
  const open = scan.credentialLines(['a', B, ...Array(199).fill(body[0]), 'token ' + PAT, 'token ' + PAT, 'plain'].join('\n'));
  assert.deepEqual(open.slice(0, 2), [2, 3]);
  assert.equal(open[199], 201, 'the capped block ends at its 200th line');
  assert.deepEqual(open.slice(200), [202, 203], 'review 3: the line just past the cap was skipped');
  const pgp = '-----BEGIN PGP ' + 'PRIVATE KEY BLOCK-----', pgpEnd = '-----END PGP ' + 'PRIVATE KEY BLOCK-----';
  assert.deepEqual(scan.credentialLines([pgp, body[0], pgpEnd, 'x'].join('\n')), [1, 2, 3]);
  // Review 4: a BEGIN quoted in prose on line 1, a real block on lines 195 to 220: all of the real one is named.
  const quoted = ['see ' + B + ' in the docs', ...Array(193).fill('words'), B, ...Array(24).fill(body[0]), E, 'after'];
  const got = scan.credentialLines(quoted.join('\n'));
  assert.equal(got[got.length - 1], 220, 'the real block was cut off at the quoted one\'s cap');
  assert.deepEqual(scan.credentialLines(['a', B + ' ' + body[0] + ' ' + E, 'plain words here'].join('\n')), [2]);
});

test('a UTF-16 handoff (Windows PowerShell 5 writes one) is read, with either byte order (review 2)', () => {
  const text = ['a', 'b', 'token ' + PAT].join('\r\n');
  const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  const be = Buffer.from(le); be.swap16();
  assert.deepEqual(scan.credentialLines(scan.decode(le)), [3]);
  assert.deepEqual(scan.credentialLines(scan.decode(be)), [3]);
  assert.deepEqual(scan.credentialLines(le.toString('utf8')), [], 'CONTROL: read as UTF-8 it matches nothing');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'handoffscan-11911-'));
  try { const f = path.join(d, 'w.md'); fs.writeFileSync(f, le); assert.deepEqual(scan.scanFile(f), [3]); }
  finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('KNOWN over-warning, kept on purpose: a bare "key:" note and a placeholder key are warned (review 1)', () => {
  // If one of these stops being warned, the comment in handoffscan.js that names them is wrong: correct it.
  assert.deepEqual(scan.credentialLines('Cache key: run-52141740261'), [1]);
  assert.deepEqual(scan.credentialLines('sk-' + 'ant-REDACTED'), [1]);
  // CRLF: a key on line 3 of a Windows-written file is line 3.
  assert.deepEqual(scan.credentialLines(['a', 'b', KEY].join('\r\n')), [3]);
});

test('the warning names line numbers and never the value', () => {
  assert.equal(scan.warning([]), '');
  assert.equal(scan.warning(null), '');
  const one = scan.warning([6]);
  assert.match(one, /^ Before anything else: Kosmos found text shaped like a key, password or token on line 6 of that handoff\. If it is real, take it out of the file/);
  assert.match(scan.warning([6, 9]), / on lines 6 and 9 of /);
  assert.match(scan.warning([2, 6, 9]), / on lines 2, 6 and 9 of /);
  assert.match(scan.warning([3, 4, 5]), / on lines 3 to 5 of /);
  assert.match(scan.warning([2, 3, 4, 9, 11, 12]), / on lines 2 to 4, 9, 11 and 12 of /);
  assert.match(scan.warning([5, 6]), / on lines 5 and 6 of /);
  assert.match(scan.warning([1, 3, 5, 7, 9, 11, 13, 15, 17, 18, 19]), / on lines 1, 3, 5, 7, 9, 11, 13, 15 and 3 more lines of /);
  assert.match(scan.warning([1, 3, 5, 7, 9, 11, 13, 15, 17]), / and 1 more line of /);
  // Review 4: a 27-line key block and a token after it are both named.
  const block = Array.from({ length: 27 }, (_, k) => k + 2);
  assert.match(scan.warning([...block, 40]), / on lines 2 to 28 and 40 of /);
  const fromFile = scan.warning(scan.credentialLines('x\n' + KEY));
  assert.ok(!fromFile.includes(KEY) && !fromFile.includes('api03'), 'the warning carried the key');
  assert.ok(!/\u2014/.test(one), 'an em dash');
});

test('scanFile: a real file by line; missing, a folder and an oversized file give nothing', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'handoffscan-11911-'));
  try {
    const f = path.join(d, 'agent.md');
    fs.writeFileSync(f, [...ordinary, KEY].join('\n'));
    assert.deepEqual(scan.scanFile(f), [6]);
    assert.equal(scan.warningFor(f), scan.warning([6]));
    assert.deepEqual(scan.scanFile(path.join(d, 'none.md')), []);
    assert.deepEqual(scan.scanFile(d), []);
    assert.deepEqual(scan.scanFile(''), []);
    const big = path.join(d, 'big.md');
    fs.writeFileSync(big, KEY + '\n' + 'a'.repeat(scan.MAX_BYTES));
    assert.deepEqual(scan.scanFile(big), [], 'an oversized file was read');
    fs.writeFileSync(big, KEY + '\n' + 'a'.repeat(1000));
    assert.deepEqual(scan.scanFile(big), [1], 'CONTROL: the same file under the cap is read');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('the pickup lines carry the warning, and are unchanged without one', () => {
  const p = '/x/handoffs/a.md';
  const w = scan.warning([4]);
  assert.equal(handoffRestart.pickupPrompt(p, w), handoffRestart.pickupPrompt(p) + w);
  assert.ok(handoffRestart.pickupPrompt(p).endsWith('the ordered next steps.'));
  assert.equal(handoffRestart.maybeRestartedPrompt(p, w), handoffRestart.maybeRestartedPrompt(p) + w);
  assert.equal(handoffRestart.maybeRestartedPrompt(null, w), handoffRestart.maybeRestartedPrompt(null), 'a warning with no path');
});

test('server.js scans the handoff at every pickup it types', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const calls = src.match(/handoffRestart\.(pickupPrompt|maybeRestartedPrompt)\([^)]*\)/g) || [];
  assert.equal(calls.length, 3, 'pickup calls: ' + calls.join(' | '));
  for (const c of calls) assert.match(c, /handoffScan\.warningFor\(/, c);
});
