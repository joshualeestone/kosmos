'use strict';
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
  const asked = []; const downloads = [];
  return {
    asked, downloads,
    opts: {
      arch: o.arch || 'x64',
      fetchJson: async (url) => { asked.push(url); return url === runners.MUSE_CHANNEL_URL ? o.channel : o.manifest; },
      download: async (url, file) => { downloads.push(url); fs.writeFileSync(file, o.bytes); },
      signature: async () => o.sig,
      prove: (bin, done) => done(o.proved === null ? new Error('would not start') : null, o.proved),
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
  }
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
});

test('#5953: on Windows, Muse Code is the copy Kosmos installed, counted only with the verified marker naming it', () => {
  const was = process.env.AGENT_WORKFORCE_RUNNERS_DIR;
  process.env.AGENT_WORKFORCE_RUNNERS_DIR = path.join(SANDBOX, 'runners-5953');
  try {
    const bin = runners.museWin32Bin();
    assert.equal(bin, path.join(SANDBOX, 'runners-5953', 'muse', 'muse.exe'), 'not under Kosmos\'s own runners folder');
    let r = runners.resolveBin('muse', { platform: 'win32' });
    assert.deepEqual([r.bin, r.present, r.managed], [bin, false, true], 'CONTROL: nothing there');
    // Rebuild slice 1: until the sign-in slice offers the install, a missing copy keeps the old words (nothing on
    // Windows can install it yet, so "install it in Settings" would point at a button that is not there).
    assert.equal(r.because, 'Muse Code is not wired up on this computer yet');
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    fs.writeFileSync(bin, 'not really an exe');
    r = runners.resolveBin('muse', { platform: 'win32' });
    if (process.platform === 'win32') assert.equal(r.present, false, 'an exe with no verified marker counted as installed');
    fs.writeFileSync(path.join(path.dirname(bin), '.verified'), JSON.stringify({ bin: bin + '.other' }));
    assert.equal(runners.resolveBin('muse', { platform: 'win32' }).present, false, 'a marker naming another file vouched for this one');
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

test('#5953: the pure checks name what they accept', () => {
  assert.throws(() => runners.museCheckChannel({ version: 'x', manifest_url: MANIFEST_URL }), /form Kosmos knows/);
  assert.deepEqual(runners.museCheckChannel(CHANNEL), { version: VERSION, manifestUrl: MANIFEST_URL });
  assert.equal(runners.museSignedByMeta(META_SIG), true);
  assert.equal(runners.museSignedByMeta({ status: 'HashMismatch', subject: META_SIG.subject }), false);
});
