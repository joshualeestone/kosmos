'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #5953: Kosmos installs Meta's Muse Code on Windows (engine/runners.js installMuseWin32), because Meta ships no
 * Windows installer. The network, the signature check and the version run are seams; the files are real, in a
 * sandboxed runners folder. Every arm runs on any platform.
 *
 *   node --require <no-schtasks-preload> --test engine/runners.muse-win32-5953.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-musewin-')));
process.env.AGENT_WORKFORCE_RUNNERS_DIR = path.join(SANDBOX, 'runners');
const runners = require('./runners');
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const BYTES = Buffer.alloc(2 * 1024 * 1024, 7);   // over the manifest's floor
const SHA = crypto.createHash('sha256').update(BYTES).digest('hex');
const VERSION = '1.4.6-R6000.1';
const MANIFEST_URL = 'https://lookaside.facebook.com/lookaside/muse/download/?channel=muse&version=' + VERSION + '&file=manifest.json';
const EXE_URL = 'https://lookaside.facebook.com/lookaside/muse/download/?channel=muse&version=' + VERSION + '&file=muse-x86-windows.exe';
/* The shapes measured from Meta on 2026-10-12. */
const CHANNEL = { channel: 'muse-stable', version: VERSION, manifest_url: MANIFEST_URL, urgency: 'none', state: 'public', min_version: null };
const manifest = (over) => ({ version: VERSION, checksum_algorithm: 'sha256',
  artifacts: { x86_windows: Object.assign({ url: EXE_URL, checksum: SHA, size: BYTES.length }, over || {}),
    aarch64_windows: { url: EXE_URL.replace('x86', 'aarch64'), checksum: SHA, size: BYTES.length } } });
const META_SIG = { status: 'Valid', subject: 'CN="Meta Platforms, Inc.", O="Meta Platforms, Inc.", L=Menlo Park, S=California, C=US, SERIALNUMBER=3835815' };

function seams(over) {
  const o = Object.assign({ channel: CHANNEL, manifest: manifest(), bytes: BYTES, sig: META_SIG, proved: 'Muse Code 1.4.6 (1.4.6-R6000.1)' }, over || {});
  const asked = []; const downloads = []; const proved = []; const jobs = [];
  return {
    asked, downloads, proved, jobs,
    opts: {
      arch: o.arch || 'x64',
      fetchJson: async (url) => { asked.push(url); return url === runners.MUSE_CHANNEL_URL ? o.channel : o.manifest; },
      download: async (url, file, job) => { downloads.push(url); jobs.push(job); fs.writeFileSync(file, o.bytes); },
      signature: async () => o.sig,
      prove: (bin, done) => { proved.push(bin); done(o.proved === null ? new Error('would not start') : null, o.proved); },
      ...(o.rename ? { rename: o.rename } : {}),
    },
  };
}
function clean() { fs.rmSync(path.join(SANDBOX, 'runners'), { recursive: true, force: true }); }

test('#5953: the channel, then the release manifest, then this CPU\'s exe; size, sha256, Meta\'s signature and --version, then the marker', async () => {
  clean();
  const s = seams();
  const r = await runners.installMuseWin32(s.opts);
  assert.deepEqual(r, { ok: true, version: VERSION });
  assert.deepEqual(s.asked, [runners.MUSE_CHANNEL_URL, MANIFEST_URL], 'not the launcher\'s route (channel, then manifest)');
  assert.deepEqual(s.downloads, [EXE_URL]);
  const bin = runners.museWin32Bin();
  assert.ok(fs.readFileSync(bin).equals(BYTES), 'the exe is not the downloaded bytes');
  assert.equal(runners.museWin32Verified(bin), true, 'no marker vouches for the installed exe');
  if (process.platform === 'win32') assert.equal(runners.resolveBin('muse', { platform: 'win32' }).present, true, 'the installed exe is not found');
  assert.deepEqual(fs.readdirSync(path.join(SANDBOX, 'runners', '.tmp')), [], 'the staging file was left behind');
  // arm64 takes its own artifact.
  clean();
  const a = seams({ arch: 'arm64' });
  assert.equal((await runners.installMuseWin32(a.opts)).ok, true);
  assert.deepEqual(a.downloads, [EXE_URL.replace('x86', 'aarch64')]);
});

test('#5953: anything that does not check out is discarded, says why, and leaves no vouched-for exe', async () => {
  const cases = [
    ['checksum', { manifest: manifest({ checksum: 'a'.repeat(64) }) }, /did not match the checksum/],
    ['size', { bytes: Buffer.concat([BYTES, Buffer.from('x')]) }, /did not match the checksum/],
    ['unsigned', { sig: { status: 'NotSigned', subject: '' } }, /not signed by Meta/],
    // kosmos#9390 on main (rebuild, 12-01): a check that could not run is said as that, and the file is still discarded.
    ['a signature check that could not run', { sig: { status: 'Unknown', subject: '', unchecked: 'Windows did not answer in time' } },
      /could not check the Muse Code download's signature on this computer \(Windows did not answer in time\), so it was discarded/],
    ['a could-not-run check that names Meta anyway', { sig: Object.assign({}, META_SIG, { unchecked: 'no status' }) }, /could not check the Muse Code download's signature/],
    ['another signer', { sig: { status: 'Valid', subject: 'CN=Someone Else, O=Someone Else' } }, /not signed by Meta/],
    ['a look-alike signer', { sig: { status: 'Valid', subject: 'CN="Meta Platforms, Inc. Fake", O="Meta Platforms, Inc."' } }, /not signed by Meta/],
    ['an exe off Meta\'s host', { manifest: manifest({ url: 'https://evil.example/muse.exe' }) }, /did not answer in a form Kosmos knows/],
    ['a manifest off Meta\'s host', { channel: Object.assign({}, CHANNEL, { manifest_url: 'https://evil.example/manifest.json' }) }, /did not answer in a form Kosmos knows/],
    ['a manifest for another version', { manifest: Object.assign(manifest(), { version: '9.9.9' }) }, /did not answer in a form Kosmos knows/],
    ['a size far out of range', { manifest: manifest({ size: 10 }) }, /did not answer in a form Kosmos knows/],
    ['a version line that is not Muse Code', { proved: 'something else 1.0' }, /did not start on this computer/],
    ['an exe that does not start', { proved: null }, /did not start on this computer/],
    ['no Windows build for this CPU', { arch: 'ia32' }, /no Windows Muse Code for this kind of processor/],
  ];
  for (const [name, over, why] of cases) {
    clean();
    const s = seams(over);
    const r = await runners.installMuseWin32(s.opts);
    assert.equal(r.ok, false, name + ': installed anyway');
    assert.match(r.because, why, name + ': ' + r.because);
    assert.equal(runners.museWin32Verified(runners.museWin32Bin()), false, name + ': a marker vouches for a discarded exe');
    // Review 1: a download that failed a check is never where resolveBin looks, and is never run.
    if (!/version line|does not start/.test(name)) {
      assert.equal(fs.existsSync(runners.museWin32Bin()), false, name + ': a file that failed a check was put where Muse Code is looked for');
      assert.deepEqual(s.proved, [], name + ': a file that failed a check was run');
    }
  }
});

test('#5953 review 1: a reinstall that fails keeps the copy that was there, with its marker', async () => {
  clean();
  const first = seams();
  assert.equal((await runners.installMuseWin32(first.opts)).ok, true, 'CONTROL: a first install');
  const bin = runners.museWin32Bin();
  fs.writeFileSync(bin, 'the working copy');
  const marker = fs.readFileSync(path.join(path.dirname(bin), '.verified'), 'utf8');
  const kept = (why) => {
    assert.equal(fs.readFileSync(bin, 'utf8'), 'the working copy', why + ': the working copy was lost');
    assert.equal(fs.readFileSync(path.join(path.dirname(bin), '.verified'), 'utf8'), marker, why + ': its marker was lost');
    assert.equal(runners.museWin32Verified(bin), true, why);
    assert.deepEqual(fs.readdirSync(path.dirname(bin)).filter((n) => /\.old-/.test(n)), [], why + ': an .old copy was left');
  };
  // The new copy cannot be moved into place.
  let r = await runners.installMuseWin32(seams({ rename: async (from, to) => { if (/\.tmp/.test(from)) throw new Error('EBUSY'); fs.renameSync(from, to); } }).opts);
  assert.equal(r.ok, false);
  kept('a failed move into place');
  // Review 4: Muse Code is one exe; the swap's words never speak of unpacking.
  assert.match(r.because, /Kosmos downloaded and checked Muse Code but could not move it into place/, r.because);
  assert.doesNotMatch(r.because, /unpacked/);
  // The new copy does not start.
  r = await runners.installMuseWin32(seams({ proved: null }).opts);
  assert.equal(r.ok, false);
  assert.match(r.because, /did not start on this computer, and the copy that was there is kept/);
  kept('a new copy that does not start');
  // CONTROL: a reinstall that works replaces it and leaves no .old copy.
  r = await runners.installMuseWin32(seams().opts);
  assert.equal(r.ok, true);
  assert.equal(fs.readFileSync(bin).length, BYTES.length, 'the new copy is in place');
  assert.deepEqual(fs.readdirSync(path.dirname(bin)).filter((n) => /\.old-/.test(n)), []);
});

test('#5953 review 1: an install sweeps what an earlier one left that is over an hour old, and nothing younger', async () => {
  clean();
  const dir = path.dirname(runners.museWin32Bin());
  const tmp = path.join(SANDBOX, 'runners', '.tmp');
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(tmp, { recursive: true });
  const two = (Date.now() - 2 * 60 * 60 * 1000) / 1000;
  // Review 4: the aside name is pid AND time.
  const oldOld = path.join(dir, 'muse.exe.old-123-1700000000000'); fs.writeFileSync(oldOld, 'x'); fs.utimesSync(oldOld, two, two);
  const oldTmp = path.join(tmp, 'muse-123-1.exe'); fs.writeFileSync(oldTmp, 'x'); fs.utimesSync(oldTmp, two, two);
  const youngTmp = path.join(tmp, 'muse-456-2.exe'); fs.writeFileSync(youngTmp, 'x');
  const other = path.join(tmp, 'agy-123-1.exe'); fs.writeFileSync(other, 'x'); fs.utimesSync(other, two, two);
  // Review 2: with no verified muse.exe in place, an .old copy is the working copy (a put-back that failed): kept.
  assert.equal((await runners.installMuseWin32(seams().opts)).ok, true);
  assert.deepEqual([fs.existsSync(oldOld), fs.existsSync(oldTmp), fs.existsSync(youngTmp), fs.existsSync(other)], [true, false, true, true],
    'stopped downloads swept; an .old copy with no verified copy in place, a young staging file and another runner\'s file kept');
  // Now a verified muse.exe is in place (the install above), so the next install sweeps the old .old copy.
  fs.utimesSync(oldOld, two, two);
  assert.equal((await runners.installMuseWin32(seams().opts)).ok, true);
  assert.equal(fs.existsSync(oldOld), false, 'an .old copy over an hour old, with a verified copy in place, was not swept');
});

test('#5953 review 2: a copy set aside is touched on the move, so its hour counts from then, not from its last write', async () => {
  clean();
  assert.equal((await runners.installMuseWin32(seams().opts)).ok, true, 'CONTROL: a first install');
  const bin = runners.museWin32Bin();
  const two = (Date.now() - 2 * 60 * 60 * 1000) / 1000;
  fs.utimesSync(bin, two, two);   // the working copy was written two hours ago
  let aside = null;
  const r = await runners.installMuseWin32(seams({ proved: null, rename: async (from, to) => {
    fs.renameSync(from, to);
    if (/\.old-\d+-\d+$/.test(to)) aside = fs.statSync(to).mtimeMs;   // just after the move aside (the install touches it after this returns)
  } }).opts);
  assert.equal(r.ok, false);
  assert.ok(aside !== null, 'CONTROL: the copy was moved aside');
  assert.ok(fs.statSync(bin).mtimeMs > Date.now() - 60 * 1000, 'the copy set aside, then put back, kept its two-hour age, so a sweep would have taken it while aside');
});

test('#5953 review 2: the put-back is said as it went, runs for any throw after the move aside, and removes an unproven first copy', async () => {
  clean();
  const bin = runners.museWin32Bin();
  // A first install whose copy does not start leaves nothing at muse.exe.
  let r = await runners.installMuseWin32(seams({ proved: null }).opts);
  assert.equal(r.ok, false);
  assert.equal(fs.existsSync(bin), false, 'an unproven first copy was left where Muse Code is looked for');
  // A working copy, then a reinstall whose copy does not start AND whose put-back fails: said as not put back.
  assert.equal((await runners.installMuseWin32(seams().opts)).ok, true);
  fs.writeFileSync(bin, 'the working copy');
  r = await runners.installMuseWin32(seams({ proved: null, rename: async (from, to) => { if (/\.old-\d+-\d+$/.test(from)) throw new Error('EBUSY'); fs.renameSync(from, to); } }).opts);
  assert.equal(r.ok, false);
  assert.match(r.because, /the copy that was there could not be put back \(it is set aside in Kosmos's Muse Code folder as muse\.exe\.old-\d+-\d+\)/, r.because);
  assert.doesNotMatch(r.because, /is kept|is back/);
  assert.ok(!r.because.includes(SANDBOX), 'review 4: a full path (it holds the Windows user name) in words a person reads');
  // Review 4: a retry in the same board, with the same release still failing, never renames onto that aside copy.
  const before = fs.readdirSync(path.dirname(bin)).filter((n) => /^muse\.exe\.old-/.test(n));
  r = await runners.installMuseWin32(seams({ proved: null }).opts);
  assert.equal(r.ok, false);
  assert.doesNotMatch(r.because, /is kept/, 'review 4: an unproven copy (no marker vouched for it) was called the copy that was kept');
  const holder = before.find((n) => fs.existsSync(path.join(path.dirname(bin), n)) && fs.readFileSync(path.join(path.dirname(bin), n), 'utf8') === 'the working copy');
  assert.ok(holder, 'review 4: the retry overwrote the only working copy');
  const aside = fs.readdirSync(path.dirname(bin)).find((n) => /^muse\.exe\.old-\d+-\d+$/.test(n));
  assert.equal(fs.readFileSync(path.join(path.dirname(bin), aside), 'utf8'), 'the working copy', 'the working copy is gone');
  // The next install, with no verified copy in place, keeps that .old copy (it is the working copy).
  fs.utimesSync(path.join(path.dirname(bin), aside), 1, 1);
  await runners.installMuseWin32(seams({ sig: { status: 'NotSigned', subject: '' } }).opts);
  assert.ok(fs.existsSync(path.join(path.dirname(bin), aside)), 'the only working copy was swept');
});

test('#5953 review 2: a throw after the move aside (the marker write on a full disk) puts the old copy back; a failed move aside changes nothing', async () => {
  clean();
  assert.equal((await runners.installMuseWin32(seams().opts)).ok, true);
  const bin = runners.museWin32Bin();
  const markerPath = path.join(path.dirname(bin), '.verified');
  fs.writeFileSync(bin, 'the working copy');
  const marker = fs.readFileSync(markerPath, 'utf8');
  // The new marker's write fails: the prove seam makes the marker path a folder, so writeFileSync throws (EISDIR).
  let r = await runners.installMuseWin32(Object.assign(seams().opts, {
    prove: (b, done) => { fs.rmSync(markerPath, { force: true }); fs.mkdirSync(markerPath); done(null, 'Muse Code 1.4.25 (1.4.25-R9361.1)'); } }));
  assert.equal(r.ok, false);
  assert.equal(fs.readFileSync(bin, 'utf8'), 'the working copy', 'a throw after the move aside lost the working copy');
  // Review 3: the copy is back but its marker could not be rewritten (the marker path is still a folder): said as that,
  // never as "could not be put back" naming an .old file that does not exist.
  assert.match(r.because, /the copy that was there is back, but Kosmos could not mark it as checked/, r.because);
  assert.doesNotMatch(r.because, /could not be put back|\.old-/);
  assert.deepEqual(fs.readdirSync(path.dirname(bin)).filter((n) => /\.old-/.test(n)), []);
  fs.rmSync(markerPath, { recursive: true, force: true });
  fs.writeFileSync(markerPath, marker);
  // The move aside itself fails: the copy and its marker stay exactly as they were.
  r = await runners.installMuseWin32(seams({ rename: async (from, to) => { if (/\.old-\d+-\d+$/.test(to)) throw new Error('EBUSY'); fs.renameSync(from, to); } }).opts);
  assert.equal(r.ok, false);
  assert.equal(fs.readFileSync(bin, 'utf8'), 'the working copy');
  assert.equal(fs.readFileSync(markerPath, 'utf8'), marker, 'the marker was removed before the copy moved aside');
  assert.equal(runners.museWin32Verified(bin), true);
  assert.doesNotMatch(r.because, /put back|\.old-|is back/, 'review 3: a move aside that never happened was reported as a put-back');
});

test('#5953 (Homer, 12-01): Muse Code 1.4.25\'s signer subject and version line, as measured, are accepted', async () => {
  const SUBJECT_1425 = 'CN="Meta Platforms, Inc.", O="Meta Platforms, Inc.", L=Menlo Park, S=California, C=US, SERIALNUMBER=3835815, OID.2.5.4.15=Private Organization, OID.1.3.6.1.4.1.311.60.2.1.2=Delaware, OID.1.3.6.1.4.1.311.60.2.1.3=US';
  assert.equal(runners.museSignedByMeta({ status: 'Valid', subject: SUBJECT_1425 }), true, 'the three OID fields after SERIALNUMBER broke the signer check');
  clean();
  assert.equal((await runners.installMuseWin32(seams({ sig: { status: 'Valid', subject: SUBJECT_1425 }, proved: 'Muse Code 1.4.25 (1.4.25-R9361.1)' }).opts)).ok, true);
});

test('#5953 review 1: the shared download stops at the size it was told and is never redirected off the named hosts', async () => {
  const { Readable } = require('node:stream');
  const { EventEmitter } = require('node:events');
  const fakeReq = () => { const r = new EventEmitter(); r.setTimeout = () => {}; r.destroy = () => {}; return r; };
  const respond = (cb, res) => { const q = fakeReq(); setImmediate(() => cb(res)); return q; };
  const body = (status, headers, chunks) => { const s = Readable.from(chunks || []); s.statusCode = status; s.headers = headers || {}; return s; };
  const dest = path.join(SANDBOX, 'dl-cap');
  const meta = (u) => /^https:\/\/lookaside\.facebook\.com\//.test(u);
  await assert.rejects(() => runners.download('https://lookaside.facebook.com/a', dest, { receivedBytes: 0, maxBytes: 4, allowRedirect: meta }, undefined,
    (url, cb) => respond(cb, body(200, {}, [Buffer.from('abc'), Buffer.from('defgh')]))), /larger than its publisher said/);
  await assert.rejects(() => runners.download('https://lookaside.facebook.com/a', dest, { receivedBytes: 0, maxBytes: 99, allowRedirect: meta }, undefined,
    (url, cb) => respond(cb, body(302, { location: 'https://www.facebook.com/unsupportedbrowser' }))), /sent somewhere other than where it is published/);
  await assert.rejects(() => runners.download('https://lookaside.facebook.com/a', dest, { receivedBytes: 0 }, undefined,
    (url, cb) => respond(cb, body(302, { location: 'http://[bad' }))), /redirected to an address that could not be read/);
  // CONTROLS: within the size, and a redirect on the named host, the file lands; a caller that names nothing is unchanged.
  let n = 0;
  await runners.download('https://lookaside.facebook.com/a', dest, { receivedBytes: 0, maxBytes: 5, allowRedirect: meta }, undefined, (url, cb) => {
    n++; return respond(cb, n === 1 ? body(302, { location: 'https://lookaside.facebook.com/b' }) : body(200, {}, [Buffer.from('hello')]));
  });
  assert.equal(fs.readFileSync(dest, 'utf8'), 'hello');
  n = 0;
  await runners.download('https://x.invalid/a', dest, { receivedBytes: 0 }, undefined, (url, cb) => {
    n++; return respond(cb, n === 1 ? body(302, { location: 'https://elsewhere.invalid/b' }) : body(200, {}, [Buffer.from('anything at all')]));
  });
  assert.equal(fs.readFileSync(dest, 'utf8'), 'anything at all');
});

test('#5953: one install at a time: a second call joins the first', async () => {
  clean();
  let release;
  const gateP = new Promise((r) => { release = r; });
  const s = seams();
  const slow = Object.assign({}, s.opts, { download: async (url, file) => { await gateP; fs.writeFileSync(file, BYTES); } });
  const one = runners.installMuseWin32(slow);
  const two = runners.installMuseWin32(slow);
  assert.equal(one, two, 'two installs ran at once');
  release();
  assert.equal((await one).ok, true);
  // Review 1: the slot is released, so a later install runs again rather than handing back the finished one.
  const again = seams();
  assert.equal((await runners.installMuseWin32(again.opts)).ok, true);
  assert.equal(again.downloads.length, 1, 'a later install did not run');
  // Review 1: the download is told Meta's size and Meta's hosts, so the shared download enforces both.
  const j = again.jobs[0];
  assert.equal(j.maxBytes, BYTES.length, 'the download is not capped at the size Meta publishes');
  assert.equal(typeof j.allowRedirect, 'function');
  assert.deepEqual([j.allowRedirect(EXE_URL), j.allowRedirect('https://www.facebook.com/unsupportedbrowser'), j.allowRedirect('http://lookaside.facebook.com/x')], [true, false, false]);
});

test('#5953: on Windows, Muse Code is the copy Kosmos installed, counted only with the verified marker naming it', () => {
  const was = process.env.AGENT_WORKFORCE_RUNNERS_DIR;
  process.env.AGENT_WORKFORCE_RUNNERS_DIR = path.join(SANDBOX, 'runners-5953');
  try {
    const bin = runners.museWin32Bin();
    assert.equal(bin, path.join(SANDBOX, 'runners-5953', 'muse', 'muse.exe'), 'not under Kosmos\'s own runners folder');
    let r = runners.resolveBin('muse', { platform: 'win32' });
    assert.deepEqual([r.bin, r.present, r.managed], [bin, false, true], 'CONTROL: nothing there');
    // Slice 3: the install is offered on Windows (museinstall), so the rung gives no words of its own; musestatus says
    // the Mac's "install it in Settings" (asserted in musestatus.test.js).
    assert.equal(r.because, undefined);
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    fs.writeFileSync(bin, 'not really an exe');
    r = runners.resolveBin('muse', { platform: 'win32' });
    if (process.platform === 'win32') assert.equal(r.present, false, 'an exe with no verified marker counted as installed');
    assert.equal(runners.museWin32Verified(bin), false, 'review 1: no marker vouched for it (asserted directly: off Windows the mode bit alone hides this)');
    fs.writeFileSync(path.join(path.dirname(bin), '.verified'), JSON.stringify({ bin: bin + '.other' }));
    assert.equal(runners.resolveBin('muse', { platform: 'win32' }).present, false, 'a marker naming another file vouched for this one');
    assert.equal(runners.museWin32Verified(bin), false, 'review 1: a marker naming another file vouched for this one (directly)');
    fs.writeFileSync(path.join(path.dirname(bin), '.verified'), JSON.stringify({ bin }));
    // isRunnable reads the extension on a Windows host and the mode bit elsewhere.
    if (process.platform === 'win32') assert.equal(runners.resolveBin('muse', { platform: 'win32' }).present, true, 'the verified copy was not found');
    else assert.equal(runners.museWin32Verified(bin), true, 'the marker naming it does not vouch for it');
  } finally {
    if (was === undefined) delete process.env.AGENT_WORKFORCE_RUNNERS_DIR; else process.env.AGENT_WORKFORCE_RUNNERS_DIR = was;
  }
});

test('#5953: every request to Meta carries a User-Agent (Meta\'s download host answers one without with a 302 to "unsupported browser")', async () => {
  clean();
  const https = require('node:https');
  const { Readable } = require('node:stream');
  const { EventEmitter } = require('node:events');
  const realGet = https.get;
  const seen = [];
  https.get = (url, opts, cb) => {
    const headers = (opts && opts.headers) || {};
    seen.push({ url: String(url), ua: headers['user-agent'] || null });
    const req = new EventEmitter();
    req.setTimeout = () => req; req.destroy = () => {};
    const body = String(url) === runners.MUSE_CHANNEL_URL ? JSON.stringify(CHANNEL) : String(url) === MANIFEST_URL ? JSON.stringify(manifest()) : null;
    setImmediate(() => {
      // No User-Agent: what Meta's host does (measured).
      const res = Readable.from(headers['user-agent'] ? [body === null ? BYTES : Buffer.from(body)] : []);
      res.statusCode = headers['user-agent'] ? 200 : 302;
      res.headers = headers['user-agent'] ? {} : { location: 'https://www.facebook.com/unsupportedbrowser' };
      if (!res.headers.location) res.headers['content-length'] = String(body === null ? BYTES.length : Buffer.byteLength(body));
      (typeof opts === 'function' ? opts : cb)(res);
    });
    return req;
  };
  try {
    const s = seams();
    const r = await runners.installMuseWin32({ arch: 'x64', signature: s.opts.signature, prove: s.opts.prove });   // the real fetch and download
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(seen.map((x) => x.url), [runners.MUSE_CHANNEL_URL, MANIFEST_URL, EXE_URL]);
    assert.ok(seen.every((x) => x.ua === runners.MUSE_USER_AGENT), 'a request went without the User-Agent: ' + JSON.stringify(seen));
  } finally { https.get = realGet; }
});

/* kosmos#5953 slice 4: the install holds a swap lock beside muse.exe (as Codex's, kosmos#8593) from the swap until the
   job ends, so a Windows Muse agent's turn waits it out. */
test('kosmos#5953 slice 4: swapLockFor finds the lock beside Kosmos\'s muse.exe, and only for that file', () => {
  assert.equal(runners.swapLockFor('C:\\K\\runners\\muse\\muse.exe'), 'C:\\K\\runners\\muse\\' + runners.SWAP_LOCK);
  assert.equal(runners.swapLockFor('C:/K/runners/muse/MUSE.EXE'), 'C:\\K\\runners\\muse\\' + runners.SWAP_LOCK, 'forward slashes and case');
  assert.equal(runners.swapLockFor('\\\\?\\C:\\K\\runners\\muse\\muse.exe'), 'C:\\K\\runners\\muse\\' + runners.SWAP_LOCK);
  assert.equal(runners.swapLockFor('C:\\K\\runners\\muse\\muse.exe.old-1-2'), null, 'an aside copy is not the copy');
  assert.equal(runners.swapLockFor('C:\\Tools\\muse.exe'), null, 'a copy outside a muse folder');
  assert.equal(runners.swapLockFor('muse'), null);
  // CONTROL: Codex's still resolves as before.
  assert.equal(runners.swapLockFor('C:\\K\\runners\\openai\\pkg\\codex.exe'), 'C:\\K\\runners\\openai\\' + runners.SWAP_LOCK);
});

test('kosmos#5953 slice 4: the swap lock is up through the prove and gone after, whether the install worked or not', async () => {
  const lock = () => path.join(SANDBOX, 'runners', 'muse', runners.SWAP_LOCK);
  for (const proved of ['Muse Code 1.4.6 (1.4.6-R6000.1)', null]) {
    clean();
    const s = seams({ proved });
    const seen = [];
    const prove = s.opts.prove;
    /* On Windows the lock is also the one a turn's wait finds from muse.exe (swapLockFor speaks Windows paths only). */
    s.opts.prove = (bin, done) => { seen.push(fs.existsSync(lock()) && (process.platform !== 'win32' || runners.swapLockFor(bin) === lock())); prove(bin, done); };
    const r = await runners.installMuseWin32(s.opts);
    assert.equal(r.ok, proved !== null, JSON.stringify(r));
    assert.deepEqual(seen, [true], 'no lock beside muse.exe while it was being proved');
    assert.equal(fs.existsSync(lock()), false, 'the lock was left after the install ended');
  }
  // A failure before the swap never puts one up.
  clean();
  const early = seams({ sig: { status: 'NotSigned', subject: '' } });
  assert.equal((await runners.installMuseWin32(early.opts)).ok, false);
  assert.equal(fs.existsSync(lock()), false);
});

test('kosmos#5953 slice 4 review 1: a lock write that fails part way leaves no torn lock, and the install says it failed', async () => {
  clean();
  const s = seams();
  const lock = path.join(SANDBOX, 'runners', 'muse', runners.SWAP_LOCK);
  const realWrite = fs.writeFileSync;
  fs.writeFileSync = function (file, ...rest) {
    if (String(file) === lock) { realWrite.call(fs, file, '{"pid":'); throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); }
    return realWrite.call(fs, file, ...rest);
  };
  try {
    const r = await runners.installMuseWin32(s.opts);
    assert.equal(r.ok, false, JSON.stringify(r));
  } finally { fs.writeFileSync = realWrite; }
  assert.equal(fs.existsSync(lock), false, 'a torn lock was left to hold every Muse turn');
  assert.equal(fs.existsSync(runners.museWin32Bin()), false, 'nothing was meant to be swapped in');
});

test('kosmos#5953 slice 4: a lock another job wrote since is kept', async () => {
  clean();
  const s = seams();
  const lock = path.join(SANDBOX, 'runners', 'muse', runners.SWAP_LOCK);
  const prove = s.opts.prove;
  s.opts.prove = (bin, done) => { fs.writeFileSync(lock, 'another board\n'); prove(bin, done); };
  assert.equal((await runners.installMuseWin32(s.opts)).ok, true);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'another board\n', 'another job\'s lock was taken down');
});

test('#5953: the pure checks name what they accept', () => {
  assert.throws(() => runners.museCheckChannel({ version: 'x', manifest_url: MANIFEST_URL }), /form Kosmos knows/);
  assert.deepEqual(runners.museCheckChannel(CHANNEL), { version: VERSION, manifestUrl: MANIFEST_URL });
  assert.equal(runners.museSignedByMeta(META_SIG), true);
  assert.equal(runners.museSignedByMeta({ status: 'HashMismatch', subject: META_SIG.subject }), false);
});

test('#5953 review 4: an lstat that fails for any reason but ENOENT counts as a copy that may be there, so it is set aside, not overwritten', async () => {
  clean();
  assert.equal((await runners.installMuseWin32(seams().opts)).ok, true);
  const bin = runners.museWin32Bin();
  fs.writeFileSync(bin, 'the working copy');
  const moved = [];
  const r = await runners.installMuseWin32(Object.assign(seams({ proved: null }).opts, {
    lstat: () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); },
    rename: async (from, to) => { moved.push([path.basename(from), path.basename(to)]); fs.renameSync(from, to); },
  }));
  assert.equal(r.ok, false);
  assert.ok(moved.some(([f, t]) => f === 'muse.exe' && /^muse\.exe\.old-\d+-\d+$/.test(t)), 'the copy was not set aside: ' + JSON.stringify(moved));
  assert.equal(fs.readFileSync(bin, 'utf8'), 'the working copy', 'the working copy was lost');
});
