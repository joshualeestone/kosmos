'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#10544 poolup slice c2b, part 2 of the walk's stat entry tests (plan poolwire-10544 "Checks to write"): the
// scanners' real catch paths, a look-alike refusal, the racy variants (advancing clock, future stamp, mtime only,
// ctime only, a racy SKIPPED), a reload ending in a deterministic skip, a flush failing mid-file, a rejected entry,
// keepKeys through a named root, and what loading backupsnapshot loads.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { hpkeKeyPair } = require('./hpke');
const sm = require('./secretmask');
const bs = require('./backupscan');
const snap = require('./backupsnapshot');
const pp = require('./backuppoolpredict');

const NOW = Date.parse('2026-10-08T12:00:00Z');
const PERIOD = '2026-W41';
const LOCK = Date.parse('2026-11-11T00:15:00Z');
const AHEAD = () => Date.now() + 10_000;
const SET_A = ['a-known-secret-for-part-two-8Rk1'];
const SET_B = ['another-secret-set-part-two-3Vd7'];
sm.setKnownSecrets(SET_A);

function keys() {
  const member = hpkeKeyPair(), nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519');
  return { member, nk, nkId: require('./backupkeys').namingKeyId(nk), dev, poolKey: crypto.randomBytes(32),
    ctx: { org: 'o1', member: 'm1', epoch: '1', period: PERIOD, snapshot: 's-' + crypto.randomBytes(4).toString('hex') } };
}
function store({ failAfterBatches } = {}) {
  let n = 0, batches = 0;
  return {
    uploadChunks: async (deps, batch) => {
      batches += 1;
      const keys_ = new Map(), lockedUntil = new Map();
      if (failAfterBatches !== undefined && batches > failAfterBatches) return { ok: false, retryLater: true, because: 'grant ran out', keys: keys_, lockedUntil, bucket: 'bucket/' };
      for (const { name } of batch) { const key = `o1/acct1/1/${PERIOD}/k${++n}`; keys_.set(name, key); lockedUntil.set(name, LOCK); }
      return { ok: true, keys: keys_, lockedUntil, bucket: 'bucket/' };
    },
    uploadManifest: async () => ({ ok: true, key: `o1/acct1/1/${PERIOD}/m1`, lockedUntilMs: LOCK }),
  };
}
function tree(files) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kbstat2-')));
  const root = path.join(base, 'kosmos');
  for (const [rel, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), b); }
  return { base, root, done: () => fs.rmSync(base, { recursive: true, force: true }) };
}
const take = (k, input, st, deps = {}) => snap.takeSnapshot(Object.assign({ memberPk: k.member.pk, namingKey: k.nk, namingKeyId: k.nkId, deviceKey: k.dev.privateKey, ctx: k.ctx, poolNamingKey: k.poolKey }, input),
  Object.assign({ now: () => NOW, uploadChunks: st.uploadChunks, uploadManifest: st.uploadManifest, statClock: AHEAD }, deps));
const byPath = (r) => new Map((r.statEntries || []).map((e) => [e.path, e]));
const text = (n) => Buffer.from(Array.from({ length: n }, (_, i) => `line ${i} of a text file, ${i % 97} words\n`).join(''));
const counting = (onPause) => () => { let n = 0; return async () => { n += 1; onPause(n); await new Promise((r) => setImmediate(r)); }; };

/* A one-page PDF with an xref (copied, trimmed, from backuppdf-10780.test.js); its content stream flate-compressed. */
function pagePdf(content, { streamBytes } = {}) {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  const parts = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let at = parts[0].length;
  const offs = [];
  objs.forEach((o, k) => {
    offs.push(at);
    let chunk;
    if (o !== null) chunk = Buffer.from(`${k + 1} 0 obj\n${o}\nendobj\n`, 'latin1');
    else {
      const data = streamBytes || zlib.deflateSync(Buffer.from(content, 'latin1'));
      chunk = Buffer.concat([Buffer.from(`${k + 1} 0 obj\n<< /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    }
    parts.push(chunk); at += chunk.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`, 'latin1'));
  return Buffer.concat(parts);
}
/* A deflate zip (copied, trimmed, from backupoffice-10780.test.js), and a docx of one run of words. */
function zip(parts) {
  const locals = [], central = [];
  let off = 0;
  for (const p of parts) {
    const data = Buffer.from(p.data, 'utf8'), body = zlib.deflateRawSync(data), name = Buffer.from(p.name, 'utf8'), crc = zlib.crc32(data) >>> 0;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26);
    locals.push(h, name, body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, name);
    off += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(parts.length, 8); e.writeUInt16LE(parts.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, e]);
}
const docx = (words) => zip([
  { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>' },
  { name: '_rels/.rels', data: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
  { name: 'word/document.xml', data: `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t xml:space="preserve">${words}</w:t></w:r></w:p></w:body></w:document>` }]);

test('the scanners\' real catches write no entry: a corrupt FlateDecode PDF, a truncated PDF, a truncated docx (controls stored)', async () => {
  const goodPdf = pagePdf('BT /F1 12 Tf 72 720 Td (Quarterly figures for the spring catalogue) Tj ET');
  const goodDocx = docx('Quarterly figures for the spring catalogue');
  const files = {
    'f/good.pdf': goodPdf, 'f/good.docx': goodDocx,
    'f/corrupt.pdf': pagePdf('', { streamBytes: Buffer.from('78da' + 'ff'.repeat(40), 'hex') }),
    'f/cut.pdf': goodPdf.subarray(0, Math.floor(goodPdf.length / 2)),
    'f/cut.docx': goodDocx.subarray(0, Math.floor(goodDocx.length / 2)),
  };
  for (const [p, b] of Object.entries(files)) {
    const d = bs.scanFile(p, b);
    assert.equal(d.action, p.includes('good') ? 'store' : 'skip', `${p}: ${d.why}`);
    assert.equal('verdict' in d, false, p);
  }
  const w = tree(files);
  try {
    const r = await take(keys(), { root: w.root }, store());
    assert.equal(r.ok, true, r.because);
    assert.deepEqual([...byPath(r).keys()].sort(), ['f/good.docx', 'f/good.pdf']);
  } finally { w.done(); }
});

test('a refusal with the compressed why but no verdict is not cached; the same answer with the verdict is (the control)', async () => {
  const w = tree({ 'a/x.bin': Buffer.from('anything at all\n') });
  const why = 'compressed content (cannot be scanned)';
  try {
    const plain = await take(keys(), { root: w.root }, store(), { scanFile: () => ({ action: 'skip', why }) });
    assert.deepEqual(plain.statEntries, []);
    const marked = await take(keys(), { root: w.root }, store(), { scanFile: () => ({ action: 'skip', why, verdict: 'compressed' }) });
    assert.equal(marked.statEntries.length, 1);
    assert.equal(marked.statEntries[0].skipped, true);
  } finally { w.done(); }
});

test('racy: an advancing clock, a future stamp, an old mtime with a new ctime, a later mtime with an old ctime each write none', async () => {
  const w = tree({ 'a/one.txt': Buffer.from('one\n') });
  const file = path.join(w.root, 'a/one.txt');
  const st = () => fs.lstatSync(file, { bigint: true });
  try {
    const stampMs = Number(st().mtimeNs / 1000000n);
    // By PHASE, not by call count (code review c2b 1 W1): the clock reads the file's stamp until the file has been
    // scanned, and far ahead after, so a builder that read it at push time would see a settled file and write one.
    let scanned = false;
    const advancing = await take(keys(), { root: w.root }, store(), {
      statClock: () => (scanned ? Date.now() + 10_000 : stampMs),
      scanFile: (p, buf) => { scanned = true; return bs.scanFile(p, buf); } });
    assert.equal(scanned, true);
    assert.deepEqual(advancing.statEntries, [], 'read when the file\'s read begins, not at push time');
    const future = await take(keys(), { root: w.root }, store(), { statClock: () => stampMs - 60_000 });
    assert.deepEqual(future.statEntries, [], 'a stamp ahead of the clock');
    const old = new Date(Date.now() - 24 * 3600 * 1000);
    fs.utimesSync(file, old, old);   // mtime a day back; ctime is now
    const ctimeNew = await take(keys(), { root: w.root }, store(), { statClock: Date.now });
    assert.deepEqual(ctimeNew.statEntries, [], 'an old mtime alone does not make it settled');
    const control = await take(keys(), { root: w.root }, store());
    assert.equal(control.statEntries.length, 1, 'CONTROL: the clock 10 s ahead writes it');
    const ctimeMs = Number(st().ctimeNs / 1000000n);
    const later = new Date(ctimeMs + 3_600_000);
    fs.utimesSync(file, later, later);   // mtime an hour ahead of the ctime
    const mtimeLate = await take(keys(), { root: w.root }, store(), { statClock: () => Number(st().ctimeNs / 1000000n) + 60_000 });
    assert.deepEqual(mtimeLate.statEntries, [], 'a later mtime with a settled ctime');
  } finally { w.done(); }
});

test('a racy SKIPPED file writes none; the same skip with a settled stat writes SKIPPED (the control)', async () => {
  const w = tree({ 'a/huge.txt': text(400) });
  try {
    const stampMs = Number(fs.lstatSync(path.join(w.root, 'a/huge.txt'), { bigint: true }).mtimeNs / 1000000n);
    const racy = await take(keys(), { root: w.root }, store(), { maxText: 4096, statClock: () => stampMs + 500, scanFile: bs.scanFile });
    assert.equal(racy.ok, false, 'nothing but a skipped file: no snapshot, but the answer still carries entries');
    assert.deepEqual(racy.statEntries, []);
    const settled = await take(keys(), { root: w.root }, store(), { maxText: 4096 });
    assert.deepEqual(settled.statEntries.map((e) => [e.path, e.skipped]), [['a/huge.txt', true]]);
  } finally { w.done(); }
});

test('A, B, A reloads ending in a deterministic skip (over twice its size, a line too long) write none; no reload writes SKIPPED', async () => {
  const lines = Array.from({ length: 60 }, (_, i) => JSON.stringify({ i, text: 'a line of the log '.repeat(3) })).join('\n') + '\n';
  const longTail = lines + JSON.stringify({ a: 'x'.repeat(9000) }) + '\n';
  const w = tree({ 'log/m.jsonl': Buffer.from(longTail), 'b/t.txt': Buffer.from('ab\n'), 'b/keep.txt': Buffer.from('kept\n') });
  const roots = [{ name: 'log', path: path.join(w.root, 'log'), lineBlocks: ['m.jsonl'] }, { name: 'b', path: path.join(w.root, 'b') }];
  const twice = (p, buf) => (p === 'b/t.txt' ? { action: 'store', data: Buffer.alloc(buf.length * 2 + 2, 0x61) } : bs.scanFile(p, buf));
  // Files walk in path order (b/ before log/), so the reloads are keyed to the log's own pauses: entryHook names the
  // file whose read begins; the first pause after it comes before block 1 and the second before block 2 (scanLineBlocks
  // pauses before each block), so block 1 is masked under B and the rest under A.
  let cur = null, sinceLog = 0;
  const onEntry = (f) => { cur = f.path; sinceLog = 0; };
  const aba = () => counting(() => { if (cur !== 'log/m.jsonl') return; sinceLog += 1; if (sinceLog === 1) sm.setKnownSecrets(SET_B); if (sinceLog === 2) sm.setKnownSecrets(SET_A); });
  try {
    const control = await take(keys(), { roots }, store(), { maxText: 4096, scanFile: twice, yielder: counting(() => {}) });
    const c = byPath(control);
    assert.equal(c.get('log/m.jsonl').skipped, true, 'CONTROL: the line too long is SKIPPED');
    assert.equal(c.get('b/t.txt').skipped, true, 'CONTROL: over twice its size is SKIPPED');
    // b/t.txt: the pauses are the walk's per-file one only (it is one piece of nothing: skipped before the piece loop),
    // so its reload is done by scanFile itself, between the tag read and the push.
    let t = 0;
    const twiceReload = (p, buf) => { if (p === 'b/t.txt') { t += 1; sm.setKnownSecrets(SET_B); sm.setKnownSecrets(SET_A); } return twice(p, buf); };
    const r = await take(keys(), { roots }, store(), { maxText: 4096, scanFile: twiceReload, yielder: aba(), entryHook: onEntry });
    assert.equal(t, 1);
    assert.ok(sinceLog >= 2, `the log had ${sinceLog} pauses after its read began: both reloads ran`);
    const m = byPath(r);
    assert.equal(m.has('log/m.jsonl'), false, 'A, B, A across the blocks of a line-too-long log');
    assert.equal(m.has('b/t.txt'), false, 'A, B, A before the over-twice skip');
    assert.equal(m.get('b/keep.txt').chunks, 1, 'the other file keeps its entry');
  } finally { sm.setKnownSecrets(SET_A); w.done(); }
});

test('a flush that fails mid-file leaves no entry for that file', async () => {
  const w = tree({ 'a/big.bin': crypto.randomBytes(1) });   // replaced below by incompressible text of several pieces
  try {
    const big = Buffer.from(Array.from({ length: 160000 }, () => crypto.randomBytes(12).toString('hex')).join('\n'));
    fs.writeFileSync(path.join(w.root, 'a/big.bin'), big);
    const r = await take(keys(), { root: w.root }, store({ failAfterBatches: 1 }), { maxText: 16 * 1024 * 1024, batchBytes: 1024 * 1024 });
    assert.equal(r.ok, false, 'the second batch failed');
    assert.deepEqual(r.statEntries, []);
    const ok = await take(keys(), { root: w.root }, store(), { maxText: 16 * 1024 * 1024, batchBytes: 1024 * 1024 });
    assert.equal(ok.statEntries.length, 1, 'CONTROL: with every batch stored the file has its entry');
  } finally { w.done(); }
});

test('an entry the table rejects is dropped, through deps.statEntryOf, and the others remain', async () => {
  const w = tree({ 'a/1.txt': Buffer.from('1\n'), 'a/2.txt': Buffer.from('2\n') });
  const real = require('./backuppooltable').statEntryOf;
  try {
    const r = await take(keys(), { root: w.root }, store(), { statEntryOf: (x) => (x.path === 'a/1.txt' ? null : real(x)) });
    assert.equal(r.statEntriesDropped, undefined);
    assert.deepEqual(r.statEntries.map((e) => e.path), ['a/2.txt']);
  } finally { w.done(); }
});

test('keepKeys changed through a NAMED root unpredicts the file; the same keepKeys still predicts (the control)', async () => {
  const w = tree({ 'cfg/s.json': Buffer.from('{"keep": 1, "other": 2}') });
  const k = keys();
  const root = (keep) => [{ name: 'cfg', path: path.join(w.root, 'cfg'), keepKeys: { 's.json': keep } }];
  try {
    const r = await take(k, { roots: root(['keep']) }, store());
    const entries = byPath(r);
    assert.equal(entries.size, 1);
    const table = { statOf: (p) => entries.get(p) || null, peek: () => null };
    const opts = { tag: sm.knownSecretsTag(k.poolKey), rulesHash: require('./sourcehash').scanRulesHash(), maxText: 4 * 1024 * 1024, nowMs: NOW, floorMs: NOW + 1 };
    const same = await snap.listRoots(root(['keep']), fs);
    const changed = await snap.listRoots(root(['keep', 'other']), fs);
    assert.equal(same.files[0].path, 'cfg/s.json');
    assert.equal((await pp.predictFiles(same.files, table, opts)).files[0].predicted, true, 'CONTROL');
    assert.equal((await pp.predictFiles(changed.files, table, opts)).files[0].predicted, false);
  } finally { w.done(); }
});

test('loading backupsnapshot, backuppoolpredict, backuppoolwalk, backuppoolextend and backuppoollist loads neither backuppooltable nor backupstate nor store', () => {
  // kosmos#10544 c2c (plan poolmode-10544 section 11): backupsnapshot now requires the walk and the extend pass at its top.
  // c3a2: and backuppoollist, the manifest phase's list sender.
  const out = execFileSync(process.execPath, ['-e', `
    require(${JSON.stringify(path.join(__dirname, 'backupsnapshot.js'))});
    require(${JSON.stringify(path.join(__dirname, 'backuppoolpredict.js'))});
    require(${JSON.stringify(path.join(__dirname, 'backuppoolwalk.js'))});
    require(${JSON.stringify(path.join(__dirname, 'backuppoolextend.js'))});
    require(${JSON.stringify(path.join(__dirname, 'backuppoollist.js'))});
    const loaded = Object.keys(require.cache).map((p) => require('path').basename(p));
    console.log(JSON.stringify([['backupsnapshot.js', 'backuppoolwalk.js', 'backuppoolextend.js', 'backuppoollist.js'].every((n) => loaded.includes(n)), ['backuppooltable.js', 'backupstate.js', 'store.js'].filter((n) => loaded.includes(n))]));`], { encoding: 'utf8', timeout: 60000 });
  assert.deepEqual(JSON.parse(out.trim()), [true, []]);
});

test('a keepKeys parse that throws anything but a SyntaxError writes no entry; a SyntaxError writes SKIPPED (code review c2b 1 W3)', async () => {
  const w = tree({ 'cfg/odd.json': Buffer.from('{"marker-unread-10544": 1}'), 'cfg/bad.json': Buffer.from('{ not json'), 'cfg/ok.json': Buffer.from('{"keep": 1}') });
  const keep = { 'odd.json': ['keep'], 'bad.json': ['keep'], 'ok.json': ['keep'] };
  const real = JSON.parse;
  JSON.parse = function (t, ...rest) { if (typeof t === 'string' && t.includes('marker-unread-10544')) throw new RangeError('a parse that ran out of room'); return real.call(this, t, ...rest); };
  try {
    const r = await take(keys(), { roots: [{ name: 'cfg', path: path.join(w.root, 'cfg'), keepKeys: keep }] }, store());
    const m = byPath(r);
    assert.equal(m.has('cfg/odd.json'), false, 'a transient-class throw: no entry');
    assert.equal(m.get('cfg/bad.json').skipped, true, 'CONTROL: a SyntaxError is decided by the bytes');
    assert.equal(m.get('cfg/ok.json').chunks, 1);
    assert.deepEqual(r.skippedList.filter((x) => x.path.startsWith('cfg/')).map((x) => x.path).sort(), ['cfg/bad.json', 'cfg/odd.json'], 'both are still skipped by the backup');
  } finally { JSON.parse = real; w.done(); }
});

test('round trip over every kind of entry: plain, redacted, lineBlocks-cut, keepKeys and SKIPPED files all predict (code review c2b 1 W4)', async () => {
  const w = tree({
    'r/plain.txt': Buffer.from('a plain file\n'),
    'r/red.txt': Buffer.from(`token ${SET_A[0]} in a line\n`),                      // the known secret is redacted
    'r/cut.jsonl': Buffer.from('{"a":1}\n{"b":2}\n{"c":'),                         // a lineBlocks file cut at its last whole line
    'r/cfg.json': Buffer.from('{"keep": 1, "drop": 2}'),
    'r/big.txt': text(400),                                                        // text over maxText: SKIPPED
  });
  const k = keys();
  const roots = [{ name: 'r', path: path.join(w.root, 'r'), keepKeys: { 'cfg.json': ['keep'] }, lineBlocks: ['cut.jsonl'] }];
  try {
    const r = await take(k, { roots }, store(), { maxText: 4096 });
    assert.equal(r.ok, true, r.because);
    const entries = byPath(r);
    assert.deepEqual([...entries.keys()].sort(), ['r/big.txt', 'r/cfg.json', 'r/cut.jsonl', 'r/plain.txt', 'r/red.txt']);
    assert.equal(entries.get('r/big.txt').skipped, true);
    const table = { statOf: (p) => entries.get(p) || null, peek: () => null };
    const opts = { tag: sm.knownSecretsTag(k.poolKey), rulesHash: require('./sourcehash').scanRulesHash(), maxText: 4096, nowMs: NOW, floorMs: NOW + 1 };
    const listed = await snap.listRoots(roots, fs);
    const got = await pp.predictFiles(listed.files, table, opts);
    assert.equal(got.ok, true);
    assert.deepEqual(got.files.map((x) => [x.path, x.predicted]).sort(), [...entries.keys()].sort().map((p) => [p, true]));
  } finally { w.done(); }
});

test('skip records stay exactly { path, why }, with a pool key and without one (code review c2b 1 W4)', async () => {
  const files = { 'a/big.txt': text(400), 'a/ok.txt': Buffer.from('ok\n') };
  for (const poolNamingKey of [undefined, crypto.randomBytes(32)]) {
    const w = tree(files);
    try {
      const r = await take(keys(), { root: w.root, poolNamingKey }, store(), { maxText: 4096 });
      assert.equal(r.ok, true, r.because);
      assert.ok(r.skippedList.length >= 1);
      for (const s of r.skippedList) assert.deepEqual(Object.keys(s).sort(), ['path', 'why'], JSON.stringify(s));
      assert.equal(Array.isArray(r.statEntries), !!poolNamingKey, 'entries only with a pool key');
    } finally { w.done(); }
  }
});

test('a null rules hash gives statEntries [] end to end (code review c2b 1 W4)', async () => {
  // Through the recorded map (the walk holds its own reference to scanRulesHash): one scan-rules module whose file could
  // not be read records null, and then the rules hash is null.
  const sh = require('./sourcehash');
  const at = sh._pathOf('backupformat');
  const real = sh._recorded.get(at);
  const w = tree({ 'a/ok.txt': Buffer.from('ok\n') });
  try {
    const control = await take(keys(), { root: w.root }, store());
    assert.equal(control.statEntries.length, 1, 'CONTROL: the same tree writes an entry');
    sh._recorded.set(at, null);
    assert.equal(sh.scanRulesHash(), null);
    const r = await take(keys(), { root: w.root }, store());
    assert.equal(r.ok, true, r.because);
    assert.deepEqual(r.statEntries, []);
  } finally { sh._recorded.set(at, real); w.done(); }
  assert.equal(typeof sh.scanRulesHash(), 'string', 'restored');
});

test('a set rebuilt BETWEEN two files keys the second file under the new set, as a fresh run would (code review c2b 2 W1)', async () => {
  const w = tree({ 'a/one.txt': Buffer.from('one\n'), 'a/two.txt': Buffer.from('two\n') });
  const k = keys();
  try {
    sm.setKnownSecrets(SET_A);
    const mixed = await take(k, { root: w.root }, store(), { entryHook: (f) => { if (f.path === 'a/two.txt') sm.setKnownSecrets(SET_B); } });
    sm.setKnownSecrets(SET_A);
    const underA = byPath(await take(k, { root: w.root }, store()));
    sm.setKnownSecrets(SET_B);
    const underB = byPath(await take(k, { root: w.root }, store()));
    const m = byPath(mixed);
    assert.notEqual(underA.get('a/two.txt').scanKey, underB.get('a/two.txt').scanKey, 'CONTROL: the two sets key differently');
    assert.equal(m.get('a/one.txt').scanKey, underA.get('a/one.txt').scanKey, 'the first file was read under A');
    assert.equal(m.get('a/two.txt').scanKey, underB.get('a/two.txt').scanKey, 'the second file was read under B');
  } finally { sm.setKnownSecrets(SET_A); w.done(); }
});

test('the racy margin is 2000 ms: a read 1999 ms after the stamp writes none, one 2001 ms after writes one (code review c2b 2 N1)', async () => {
  const w = tree({ 'a/one.txt': Buffer.from('one\n') });
  try {
    const st = fs.statSync(path.join(w.root, 'a/one.txt'), { bigint: true });
    const stampMs = Number((st.mtimeNs > st.ctimeNs ? st.mtimeNs : st.ctimeNs) / 1000000n);
    const at = async (d) => (await take(keys(), { root: w.root }, store(), { statClock: () => stampMs + d })).statEntries.length;
    assert.equal(await at(1999), 0);
    assert.equal(await at(2001), 1);
  } finally { w.done(); }
});
