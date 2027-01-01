/**
 * kosmos#12105: random-looking binary files (encrypted files, blobs with no known signature) were left out of
 * backups from about 2 MiB, because binaryClean's joined view deleted EVERY non-printable byte and the printable
 * bytes that were left joined into runs that long_token (and assigned_secret, url_credential) fired on. The view now
 * deletes only a LONE non-printable byte. Both arms: random bytes are stored, and a key split by one control byte
 * inside random bytes is still refused, including a long_token-only key that no other view can see.
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const bs = require('./backupscan');
const sm = require('./secretmask');

// Seeded random bytes, the same for every run.
function rnd(seed, n) {
  const out = Buffer.alloc(n);
  let off = 0;
  let i = 0;
  while (off < n) off += crypto.createHash('sha256').update(`${seed}:${i++}`).digest().copy(out, off);
  return out;
}
const MIB = 1024 * 1024;
// A key secretmask sees only as long_token (no known prefix), as Azure and SendGrid-style keys are; each 16-character
// half is too short for long_token, so only a view that joins across the split byte can see it.
const TOKEN = 'Zq8vLm3pWx7yR2tK' + 'b9Nc4Hd6Fg1Js5Qe';
const at = (buf, i, mid) => Buffer.concat([buf.subarray(0, i), mid, buf.subarray(i)]);

test('#12105 precondition: the token is long_token-only and neither half fires on its own', () => {
  assert.deepEqual(sm.mask(TOKEN, { plain: true }).fired.map((f) => f.kind), ['long_token']);
  assert.equal(sm.mask(TOKEN.slice(0, 16), { plain: true }).fired.length, 0);
  assert.equal(sm.mask(TOKEN.slice(16), { plain: true }).fired.length, 0);
});

test('#12105 random-looking binary files of 2 MiB are stored, not skipped as holding a credential', () => {
  for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {   // 'c' is the seed the card traced long_token on
    const r = bs.scanFile(`agents/a/blob-${seed}.bin`, rnd(seed, 2 * MIB));
    assert.equal(r.action, 'store', `seed ${seed}: ${r.why || ''}`);
  }
});

test('#12105 CONTROL: a key split by one control byte inside the same random bytes is still refused', () => {
  const split = Buffer.concat([Buffer.from(` ${TOKEN.slice(0, 16)}`), Buffer.from([1]), Buffer.from(`${TOKEN.slice(16)} `)]);
  const whole = Buffer.from(` ${TOKEN} `);
  for (const seed of ['a', 'c', 'f']) {
    const base = rnd(seed, 2 * MIB);
    assert.equal(bs.scanFile('agents/a/k.bin', at(base, MIB, whole)).action, 'skip', `seed ${seed}: the whole token`);
    assert.equal(bs.scanFile('agents/a/k.bin', at(base, MIB, split)).action, 'skip', `seed ${seed}: the token split by \\x01`);
  }
  // And a known key cut into 7-character pieces by \x01, fenced by two NULs each side: every run is shorter than 8, so
  // the plain runs views see none of it and only a joined view can find it.
  const key = 'sk-ant-api03-' + 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0';
  const pieces = key.match(/.{1,7}/g);
  const sk = Buffer.concat([Buffer.from([0, 0]), ...pieces.flatMap((p, i) => (i ? [Buffer.from([1]), Buffer.from(p)] : [Buffer.from(p)])), Buffer.from([0, 0])]);
  assert.ok(!/[\x20-\x7e\t]{8}/.test(sk.toString('latin1')), 'precondition: no run of 8 printable bytes');
  assert.equal(bs.scanFile('agents/a/k.bin', at(rnd('b', 2 * MIB), MIB, sk)).action, 'skip', 'sk-ant- key in 7-character pieces');
});

test('#12105 CONTROL: the split key is refused flush against random bytes, split twice, and as UTF-16 text', () => {
  const base = rnd('c', 2 * MIB);
  const flush = Buffer.concat([Buffer.from(TOKEN.slice(0, 16)), Buffer.from([1]), Buffer.from(TOKEN.slice(16))]);
  assert.equal(bs.scanFile('agents/a/k.bin', at(base, MIB, flush)).action, 'skip', 'no space either side of the split token');
  const twice = Buffer.concat([Buffer.from(` ${TOKEN.slice(0, 11)}`), Buffer.from([1]), Buffer.from(TOKEN.slice(11, 22)), Buffer.from([2]), Buffer.from(`${TOKEN.slice(22)} `)]);
  assert.equal(bs.scanFile('agents/a/k.bin', at(base, MIB, twice)).action, 'skip', 'split by \\x01 and again by \\x02');
  // In UTF-16 one control character is a control byte next to a NUL: only the NUL-removed copy makes it lone.
  const u16 = Buffer.concat([Buffer.from(` ${TOKEN.slice(0, 16)}`, 'utf16le'), Buffer.from([1, 0]), Buffer.from(`${TOKEN.slice(16)} `, 'utf16le')]);
  assert.equal(bs.scanFile('agents/a/k.bin', at(base, MIB, u16)).action, 'skip', 'a UTF-16 token split by U+0001');
});

test('#12105 CONTROL: a key split by one invisible UTF-8 character inside random bytes is still refused', () => {
  const base = rnd('d', 2 * MIB);
  for (const ch of ['\u200b', '\u200c', '\u200d', '\u2060', '\ufeff', '\u00ad', '\u00a0']) {
    const split = Buffer.concat([Buffer.from(` ${TOKEN.slice(0, 16)}`), Buffer.from(ch, 'utf8'), Buffer.from(`${TOKEN.slice(16)} `)]);
    const hex = ch.codePointAt(0).toString(16);
    assert.equal(bs.scanFile('agents/a/k.bin', at(base, MIB, split)).action, 'skip', `the token split by U+${hex}`);
  }
});

test('#12105 a text-heavy store of 8 MiB whose records end in lone control bytes is stored', () => {
  // The joined bytes are one 8 MiB run here: a regex match over a run that long overflows the stack (from 8 MiB,
  // measured) and the file would be refused as one that could not be checked.
  const line = Buffer.from('the quick brown fox jumps over the lazy dog while forty agents write their notes to disk ');
  const rec = Buffer.concat([line, line, Buffer.from([0, 3, 0])]);
  const store = Buffer.concat(Array.from({ length: Math.ceil((8 * MIB) / rec.length) }, () => rec));
  const r = bs.scanFile('agents/a/store.db', store);
  assert.equal(r.action, 'store', r.why || '');
});
