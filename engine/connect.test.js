'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const nodePath = require('node:path');

/**
 * ⚠️ Sandbox BEFORE requiring: `store` fixes its root at load, `subscription`
 * fixes its config path at load, and the real ones are the operator's live
 * app data and live Claude account.
 */
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'connect-test-'));
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
/* Both sandbox knobs travel together (#527): the scoped check resolves
   the DEFAULT account's record through accounts, whose HOME is its own
   seam; without this, a future default-dir scoped check in this file
   would read the operator's real ~/.claude.json while believing itself
   sandboxed. */
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
// The two sandbox seams travel together (launchSignin warns loudly otherwise,
// and a warning that fires on every green run trains people to ignore it).
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = nodePath.join(SANDBOX, 'claude-config-dir');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const connect = require('./connect');
/* #5419: download() refuses on a real Linux host with no tmux. Pinned to "present" for this whole file, so a Linux box
   without tmux still runs these tests for what they name; the tests about the guard set their own answer and put this
   one back. */
const TMUX_PRESENT = () => false;
connect.setTmuxCheckForTests(TMUX_PRESENT);
/* #5419 review 24's musl library check likewise reads the host's /usr/lib on a real Linux box (a glibc runner keeps
   libstdc++ in a multiarch folder, so a test that forces musl on would hit the library refusal there). Pinned to
   "present" for this file; the tests about that check set their own answer and put this one back. */
const MUSL_LIBS_PRESENT = () => false;
connect.setMuslLibsCheckForTests(MUSL_LIBS_PRESENT);
const subscription = require('./subscription');
const store = require('./store');
const NO_LINUX_HOST = require('../test-support/skip-on-win32').skipOnWin32('it compares the Linux tmux and musl lookups, whose paths the path module of this host builds, against POSIX spellings such as /usr/bin/tmux; on Windows path.join gives backslashes, and a Windows host never runs those lookups');   // kosmos#8378
const NO_EXEC_BIT = require('../test-support/skip-on-win32').skipOnWin32('it checks the executable bit, a POSIX file mode the Windows host does not keep (the #3159 arm tests a Windows download)');   // kosmos#8378

/* The driver arms below drive the MAC sign-in host: tmux, observed through
   fakeTerminal. Pinned so they still do on a Windows box, where the platform would
   otherwise choose the Windows host (switched off, so slice 1's refusal). The Windows
   host has its own arms in engine/connect.win32signin.test.js. */
connect.setSigninPlatformForTests('darwin');

/* ── fixture pane text ─────────────────────────────────────────────────────
   ⚠️ FIXTURE-DISCIPLINE: every screen below is CAPTURED text from a real
   `tmux capture-pane` of claude v2.1.229 driven in a sandboxed
   CLAUDE_CONFIG_DIR on 2026-08-12 -- not typed from memory. If the CLI's
   wording changes, re-capture; do not hand-edit these into what the new
   version "probably" says. */

const SCREEN_THEME = ` Let's get started.
 Choose the text style that looks best with your terminal
 To change this later, run /theme
   1. Auto (match terminal)
 ❯ 2. Dark mode ✔
   3. Light mode
   4. Dark mode (colorblind-friendly)
   5. Light mode (colorblind-friendly)
   6. Dark mode (ANSI colors only)
   7. Light mode (ANSI colors only)`;

const SCREEN_LOGIN_METHOD = ` Claude Code can be used with your Claude subscription or billed based on API usage through your Console account.
 Select login method:
 ❯ 1. Claude account with subscription · Pro, Max, Team, or Enterprise
   2. Anthropic Console account · API usage billing
   3. 3rd-party platform · Amazon Bedrock, Microsoft Foundry, or Vertex AI`;

const SCREEN_SPINNER = `Welcome to Claude Code v2.1.229
 ✳ Opening browser to sign in…`;

// The URL as the pane actually renders it: wrapped across lines by width.
const SCREEN_PASTE = ` Browser didn't open? Use the url below to sign in (c to copy)
https://claude.com/cai/oauth/authorize?code=true&client_id=9d1c250a-e61b-44d9-88ed-5944d1962f5e&response_type=code&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&scope=user%3
Ainference&code_challenge=rBQJOjK7flitOKUq_aSgfXvWglfl-x0siAN6vQIBDwA&code_challenge_method=S256&state=Fm9qWztZHDP1s7Hquwdb2xijzGuvcNOk5GiLpHrX4s
U
 Paste code here if prompted >`;

// Synthesised from the CLI's known post-login line; marked as such. The
// completion verdict never depends on this text (the config flip decides), so
// a wording drift here cannot produce a false "connected".
const SCREEN_LOGIN_DONE = ` Login successful. Press Enter to continue…`;

const CONNECTED_CONFIG = {
  hasAvailableSubscription: false,
  oauthAccount: {
    organizationType: 'claude_max',
    billingType: 'stripe_subscription',
    organizationRateLimitTier: 'default_claude_max_20x',
  },
};

const writeClaudeConfig = (obj) => fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify(obj));
const clearClaudeConfig = () => { try { fs.rmSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, { force: true }); } catch { /* fine */ } };

// #5727: do NOT migrate this until() onto test-support/eventually(). It is EXCLUDED on purpose:
// the #3326 forced-re-login flows depend on this poll's setInterval cadence interleaving with
// the engine's driver tick and its refresh-expiry reads, and eventually()'s t=0 probe + sequential
// awaits break them deterministically (STUCK instead of CONNECTED, reader asked twice). The
// STUCK-within-1400ms wait below is also a discriminating timing bound that must not scale. See
// the #5727 exclusion comment for the full evidence before touching this.
// kosmos#10737: `seen` (optional) describes what the wait saw instead; a timeout prints it with how long the wait
// ran, so a red names which wait was late and what it read last, not only that some condition never came true.
function until(fn, ms, seen) {
  const began = Date.now();
  const deadline = began + (ms || 3000);
  return new Promise((resolve, reject) => {
    const t = setInterval(() => {
      let v;
      try { v = fn(); } catch (e) { clearInterval(t); reject(e); return; }
      if (v) { clearInterval(t); resolve(v); return; }
      if (Date.now() > deadline) {
        clearInterval(t);
        let last = '';
        if (seen) { try { last = '; last seen: ' + seen(); } catch (e) { last = '; last seen: (could not read: ' + e.message + ')'; } }
        reject(new Error('condition never became true (waited ' + (Date.now() - began) + ' ms of ' + (ms || 3000) + ')' + last));
      }
    }, 10);
  });
}

// What a connect wait last read: the phase, its sentence, and the ms since the test's clock started.
const connectSeen = (t0) => () => JSON.stringify({ phase: connect.state().phase, because: connect.state().because || null, at_ms: Date.now() - t0 });

/* ── recognisers ─────────────────────────────────────────────────────────── */

test('every captured screen is recognised as itself', () => {
  assert.equal(connect.classifyPane(SCREEN_THEME).kind, 'theme');
  assert.equal(connect.classifyPane(SCREEN_LOGIN_METHOD).kind, 'login-method');
  assert.equal(connect.classifyPane(SCREEN_SPINNER).kind, 'browser-open');
  assert.equal(connect.classifyPane(SCREEN_PASTE).kind, 'awaiting-code');
  assert.equal(connect.classifyPane(SCREEN_LOGIN_DONE).kind, 'login-done');
});

test('an accumulated pane reads as the FURTHEST screen, not the first match', () => {
  /**
   * ⚠️ The pane accumulates: by the paste prompt, earlier text may still be
   * on screen. A classifier that returns the first sentence it recognises
   * would call this "login-method" and press Enter into the paste prompt.
   */
  const accumulated = `${SCREEN_LOGIN_METHOD}\n${SCREEN_PASTE}`;
  assert.equal(connect.classifyPane(accumulated).kind, 'awaiting-code');
});

test('a screen we do not recognise is unknown, and carries what it said', () => {
  const got = connect.classifyPane('Something entirely new\nthat no version has shown before');
  assert.equal(got.kind, 'unknown');
  assert.match(got.tail, /entirely new/);
});

test('kosmos#9469: the short sign-in link Claude Code 2.1.332 prints is the link the page offers', () => {
  const link = 'https://claude.ai/oauth/authorize?z-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  assert.equal(connect.extractOauthUrl("Opening browser to sign in…\nIf the browser didn't open, visit:\n" + link + '\nPaste code here if prompted > '), link);
});

test('the wrapped OAuth URL is reassembled whole', () => {
  const url = connect.extractOauthUrl(SCREEN_PASTE);
  assert.ok(url.startsWith('https://claude.com/cai/oauth/authorize?'), url);
  // The parts that lived on continuation lines are back in one piece, and the
  // prompt line under them did not get glued on.
  assert.match(url, /scope=user%3Ainference/);
  assert.match(url, /state=Fm9qWztZHDP1s7Hquwdb2xijzGuvcNOk5GiLpHrX4sU$/);
  assert.doesNotMatch(url, /Paste/);
});

test('codes are one clean token or they are refused', () => {
  assert.equal(connect.validCode('abCD1234#efGH5678'), true);
  assert.equal(connect.validCode('ac_9-Zz.~/+='.repeat(2)), true);
  assert.equal(connect.validCode('has space'), false);
  assert.equal(connect.validCode('semi;colon'), false);
  assert.equal(connect.validCode('short'), false);
  assert.equal(connect.validCode(''), false);
  assert.equal(connect.validCode(null), false);
  assert.equal(connect.validCode('back`tick'.padEnd(10, 'a')), false);
  assert.equal(connect.validCode('dollar$sign'.padEnd(10, 'a')), false);
});

/* ── the download ────────────────────────────────────────────────────────── */

/* kosmos#8378: the binary's file name as download() asks for it (connect.js: claude.exe on win32, claude elsewhere), for
   the platform asked about or, by default, this process's own. The fakes used to take it from the platform argument
   alone, so on Windows they served `claude` while download() asked for `claude.exe` and every download arm read a 404. */
const BIN_LEAF = (platform = process.platform) => (platform === 'win32' ? 'claude.exe' : 'claude');
/* The suffix download() gives the kept file and its .part on this platform: .exe on win32 (#3159). */
const BIN_SUFFIX = BIN_LEAF() === 'claude.exe' ? '.exe' : '';

function serveRelease(t, { version, binary, checksum, platform }) {
  // `platform` (default this process's) picks the manifest key and the binary leaf:
  // darwin fetches `.../claude`, win32 fetches `.../claude.exe` (#3159). platformKey
  // takes the same seam download() does, so the fake and the code agree on the key.
  const key = connect.platformKey(platform);
  const leaf = BIN_LEAF(platform);
  const paths = {
    '/latest': () => version,
    [`/${version}/manifest.json`]: () => JSON.stringify({
      platforms: { [key]: { checksum } },
    }),
    [`/${version}/${key}/${leaf}`]: () => binary,
  };
  const server = http.createServer((req, res) => {
    const answer = paths[req.url];
    if (!answer) { res.writeHead(404); res.end(); return; }
    // Content-Length, like the real service: it is what progress totals
    // come from, and chunked answers are the degraded case, not the norm.
    const body = Buffer.isBuffer(answer()) ? answer() : Buffer.from(answer());
    res.writeHead(200, { 'content-length': body.length });
    res.end(body);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      t.after(() => server.close());
      resolve(`http://127.0.0.1:${server.address().port}`);
    });
  });
}

test('a verified download lands executable, with progress that adds up', async (t) => {
  const binary = crypto.randomBytes(300 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = await serveRelease(t, { version: '9.9.9', binary, checksum });
  t.after(() => { delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });

  const seen = [];
  const got = await connect.download((g, total) => seen.push([g, total]));

  assert.equal(got.version, '9.9.9');
  const onDisk = fs.readFileSync(got.path);
  assert.equal(crypto.createHash('sha256').update(onDisk).digest('hex'), checksum,
    'what landed is not what was served');
  if (!NO_EXEC_BIT) assert.ok(fs.statSync(got.path).mode & 0o100, 'the binary is not executable');
  assert.ok(seen.length > 0, 'no progress was ever reported');
  const [lastGot, lastTotal] = seen[seen.length - 1];
  assert.equal(lastGot, binary.length, 'progress never reached the full size');
  assert.equal(lastTotal, binary.length, 'the total did not come from Content-Length');
});

test('#3159 a win32 download fetches the Windows build (claude.exe), verified, no chmod', async (t) => {
  // The win32 arm of download(): same fetch->checksum->place path as the Mac, but it
  // pulls `.../claude.exe`, names the file `.exe` (so Windows can execute it), and skips
  // the POSIX chmod. Driven with the `win32` platform seam so it runs on this Mac CI.
  const binary = crypto.randomBytes(200 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = await serveRelease(t, { version: '9.9.6', binary, checksum, platform: 'win32' });
  t.after(() => { delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });

  const seen = [];
  const got = await connect.download((g, total) => seen.push([g, total]), undefined, 'win32');

  assert.equal(got.version, '9.9.6');
  assert.ok(got.path.endsWith('.exe'), 'the win32 download must be named .exe so Windows can execute it');
  assert.equal(nodePath.basename(got.path), `claude-9.9.6-${connect.platformKey('win32')}.exe`,
    'on-disk name is claude-<version>-<win32-arch>.exe -- the vendor installer names it the same way');
  const onDisk = fs.readFileSync(got.path);
  assert.equal(crypto.createHash('sha256').update(onDisk).digest('hex'), checksum,
    'what landed is not what was served');
  assert.ok(seen.length > 0 && seen[seen.length - 1][0] === binary.length,
    'progress must reach the full size');
});

test('a checksum mismatch is refused, and nothing runnable is kept', async (t) => {
  const binary = crypto.randomBytes(64 * 1024);
  const wrong = crypto.createHash('sha256').update('not the payload').digest('hex');
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = await serveRelease(t, { version: '9.9.8', binary, checksum: wrong });
  t.after(() => { delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });

  await assert.rejects(() => connect.download(), /did not match its checksum/);

  const dir = nodePath.join(process.env.AGENT_WORKFORCE_DATA, store.APP, 'downloads');
  const leftovers = (() => { try { return fs.readdirSync(dir); } catch { return []; } })()
    .filter((f) => f.includes('9.9.8'));
  assert.deepEqual(leftovers, [], `the unverified download survived: ${leftovers.join(', ')}`);
});

test('#3229: a range-capable download resumes a partial segment, and the sha gate discards a corrupt resume', async (t) => {
  /**
   * #3229 END TO END for the RESUMABLE + PARALLEL path. `serveRelease` above
   * ignores Range (200, no accept-ranges), so every other download test drives
   * the single-stream fallback. This stub is the OTHER half: it advertises
   * accept-ranges and answers 206 to a Range, exactly as downloads.claude.ai
   * (GCS) does, so download() splits the fetch into parallel byte-range
   * segments. Two things are proven against it:
   *   1. RESUME: a fully-downloaded segment left on disk is NOT re-fetched --
   *      the server serves only the missing bytes -- and the assembled file
   *      still verifies and lands executable at dest.
   *   2. THE SHA GATE IS RED-CAPABLE: a segment of the right LENGTH but WRONG
   *      bytes (a corrupt resume) is skipped by the per-segment resume, so only
   *      the final sha over the whole file catches it; download() then rejects
   *      and discards the partial AND its segments, so the next attempt is clean.
   */
  const C = 4;
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_CONCURRENCY = String(C);
  const version = '9.9.3';
  const key = connect.platformKey();
  const total = 10 * 1024 * 1024;              // > 8MB, so it splits into C segments
  const binary = crypto.randomBytes(total);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');

  let served = 0;                              // bytes the server actually sent as ranges
  const server = http.createServer((req, res) => {
    if (req.url === '/latest') {
      const b = Buffer.from(version);
      res.writeHead(200, { 'content-length': b.length }); res.end(b); return;
    }
    if (req.url === `/${version}/manifest.json`) {
      const b = Buffer.from(JSON.stringify({ platforms: { [key]: { checksum } } }));
      res.writeHead(200, { 'content-length': b.length }); res.end(b); return;
    }
    if (req.url === `/${version}/${key}/${BIN_LEAF()}`) {
      const range = req.headers.range;
      if (!range) {
        // Plain GET: advertise ranges and the size, then let the client abort
        // and switch to parallel ranges. GCS would send the whole body here; the
        // client reads only the headers before aborting, so an empty body is a
        // faithful enough stand-in for what download() actually consumes.
        res.writeHead(200, { 'content-length': String(total), 'accept-ranges': 'bytes' });
        res.end();
        return;
      }
      const m = /^bytes=(\d+)-(\d+)$/.exec(range);
      if (!m) { res.writeHead(416); res.end(); return; }
      const start = Number(m[1]);
      const end = Number(m[2]);
      const slice = binary.subarray(start, end + 1);
      served += slice.length;
      res.writeHead(206, {
        'content-length': String(slice.length),
        'content-range': `bytes ${start}-${end}/${total}`,
        'accept-ranges': 'bytes',
      });
      res.end(slice);
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => server.close());
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;
  t.after(() => {
    delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE;
    delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_CONCURRENCY;
  });

  const dir = nodePath.join(process.env.AGENT_WORKFORCE_DATA, store.APP, 'downloads');
  fs.mkdirSync(dir, { recursive: true });
  const part = nodePath.join(dir, `claude-${version}-${key}${BIN_SUFFIX}.part`);
  // The segment layout download() will use, replicated here so we can pre-seed
  // ONE segment. It is coupled to the implementation on purpose: a wrong layout
  // seeds wrong bytes, and the sha gate then FAILS this test loudly rather than
  // passing it -- the assertion cannot silently rot into vacuity.
  const segLen = Math.ceil(total / C);
  const seg0 = binary.subarray(0, Math.min(segLen, total));

  // --- 1. RESUME: pre-seed segment 0 in full; the server must serve only the rest.
  fs.writeFileSync(`${part}.0`, seg0);
  const got = await connect.download();
  assert.equal(got.version, version);
  const onDisk = fs.readFileSync(got.path);
  assert.equal(crypto.createHash('sha256').update(onDisk).digest('hex'), checksum,
    'the resumed + assembled binary is not what was served');
  if (!NO_EXEC_BIT) assert.ok(fs.statSync(got.path).mode & 0o100, 'the binary is not executable');
  assert.equal(served, total - seg0.length,
    'resume must fetch only the missing bytes, not re-download the seeded segment');
  const after1 = fs.readdirSync(dir).filter((f) => f.includes('.part'));
  assert.deepEqual(after1, [], `segments/partials survived a successful download: ${after1.join(', ')}`);

  // --- 2. SHA GATE RED-CAPABLE: seed segment 0 with the right LENGTH but wrong
  // bytes. Per-segment resume skips a full-length segment, so ONLY the final sha
  // catches the corruption; download() must reject and discard everything.
  fs.rmSync(got.path, { force: true });
  served = 0;
  const corrupt = Buffer.from(seg0); corrupt[0] ^= 0xff;   // same length, wrong content
  fs.writeFileSync(`${part}.0`, corrupt);
  await assert.rejects(() => connect.download(), /did not match its checksum/,
    'a corrupt resume must fail the sha gate');
  const after2 = fs.readdirSync(dir).filter((f) => f.includes(version));
  assert.deepEqual(after2, [],
    `a corrupt resume left files behind instead of restarting clean: ${after2.join(', ')}`);
});

test('#3229: a service that advertises ranges then ignores them falls back to a single stream', async (t) => {
  /**
   * The regression guard for #3229's own risk: entering the parallel path on the
   * plain GET's accept-ranges header, then meeting a service (or an intermediary
   * proxy) that answers 200 to the actual Range request. Pre-#3229 that user
   * single-streamed and succeeded; a naive parallel path would fail every
   * segment and fail permanently. This stub advertises accept-ranges on every
   * response but answers 200 (never 206) to a Range, so the segment fetch is
   * refused and download() must fall back to one stream from the start and still
   * verify + place the binary. Red-capable: remove the fallback and this rejects.
   */
  const version = '9.9.1';
  const key = connect.platformKey();
  const binary = crypto.randomBytes(300 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  let rangeRequests = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/latest') {
      const b = Buffer.from(version); res.writeHead(200, { 'content-length': b.length }); res.end(b); return;
    }
    if (req.url === `/${version}/manifest.json`) {
      const b = Buffer.from(JSON.stringify({ platforms: { [key]: { checksum } } }));
      res.writeHead(200, { 'content-length': b.length }); res.end(b); return;
    }
    if (req.url === `/${version}/${key}/${BIN_LEAF()}`) {
      if (req.headers.range) rangeRequests++;
      // Advertise ranges, but ALWAYS answer 200 (never 206) with the whole body,
      // even to a Range request -- the "advertises ranges, does not honour them"
      // service. The first plain GET switches download() to the parallel path;
      // the 200 to the segment's Range forces the single-stream fallback.
      res.writeHead(200, { 'content-length': String(binary.length), 'accept-ranges': 'bytes' });
      res.end(binary);
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => server.close());
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });

  const seen = [];
  const got = await connect.download((g, total) => seen.push([g, total]));
  assert.equal(got.version, version);
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(got.path)).digest('hex'), checksum,
    'the single-stream fallback did not land the served bytes');
  if (!NO_EXEC_BIT) assert.ok(fs.statSync(got.path).mode & 0o100, 'the binary is not executable');
  assert.ok(rangeRequests > 0, 'the parallel path should have attempted at least one Range request before falling back');
});

test('#3229: an assembly write error rejects cleanly instead of crashing the process', async (t) => {
  /**
   * The concat step that assembles the `.part.<i>` segments into `part` writes
   * ~214MB; a write error there (ENOSPC/EIO) must REJECT, never emit an
   * unhandled 'error' that takes the whole board process down. Triggered
   * deterministically by pre-creating `part` as a DIRECTORY, so the concat
   * createWriteStream fails -- reached only via the range/parallel path, so the
   * stub honours ranges. Red-capable: without a persistent error listener on the
   * assembly stream, the unhandled 'error' crashes the test runner rather than
   * failing this assertion.
   */
  const version = '9.9.0';
  const key = connect.platformKey();
  const total = 9 * 1024 * 1024;               // > 8MB so it splits and assembles
  const binary = crypto.randomBytes(total);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  const server = http.createServer((req, res) => {
    if (req.url === '/latest') {
      const b = Buffer.from(version); res.writeHead(200, { 'content-length': b.length }); res.end(b); return;
    }
    if (req.url === `/${version}/manifest.json`) {
      const b = Buffer.from(JSON.stringify({ platforms: { [key]: { checksum } } }));
      res.writeHead(200, { 'content-length': b.length }); res.end(b); return;
    }
    if (req.url === `/${version}/${key}/${BIN_LEAF()}`) {
      const range = req.headers.range;
      if (!range) { res.writeHead(200, { 'content-length': String(total), 'accept-ranges': 'bytes' }); res.end(); return; }
      const m = /^bytes=(\d+)-(\d+)$/.exec(range);
      if (!m) { res.writeHead(416); res.end(); return; }
      const start = Number(m[1]); const end = Number(m[2]);
      const slice = binary.subarray(start, end + 1);
      res.writeHead(206, { 'content-length': String(slice.length), 'content-range': `bytes ${start}-${end}/${total}`, 'accept-ranges': 'bytes' });
      res.end(slice);
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => server.close());
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });

  const dir = nodePath.join(process.env.AGENT_WORKFORCE_DATA, store.APP, 'downloads');
  fs.mkdirSync(dir, { recursive: true });
  const partDir = nodePath.join(dir, `claude-${version}-${key}${BIN_SUFFIX}.part`);
  // Occupy `part`'s path with a DIRECTORY so the assembly write stream fails.
  fs.mkdirSync(partDir, { recursive: true });
  // A directory cannot be unlinked by any later test's dir-sweep, so clean it
  // (and any segment files) here rather than leaking it across tests.
  t.after(() => {
    try { fs.rmSync(partDir, { recursive: true, force: true }); } catch { /* gone */ }
    try { for (const f of fs.readdirSync(dir)) if (f.includes(version)) fs.rmSync(nodePath.join(dir, f), { recursive: true, force: true }); } catch { /* gone */ }
  });

  await assert.rejects(() => connect.download(), /EISDIR|illegal operation on a directory|did not match its checksum/,
    'an assembly write failure must reject, not crash');
});

test('a download service answering nonsense is an error, not a hang', async (t) => {
  const server = http.createServer((req, res) => { res.writeHead(200); res.end('<html>maintenance</html>'); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => server.close());
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });

  await assert.rejects(() => connect.download(), /did not answer with a version/);
});

test('#875: a stuck install KEEPS the verified download so a retry reuses it', async (t) => {
  /**
   * #875 reverses the old contract. This test used to assert the binary was
   * DELETED on install failure (to avoid stranding). Josh reported the real
   * cost of that: "it downloaded the whole 376MB, then i hit connect and it
   * started the whole download over." The verified binary is now KEPT on
   * install failure, so a retry reuses it (download()'s reuse-if-verified path).
   * Stranding is still bounded -- a fresh download of a DIFFERENT version sweeps
   * it -- and that half is proven by the "sweeps a kept older binary" test
   * below. Driven end to end: a real (fixture) download, an install that fails
   * through the seam, and the downloads dir asked afterwards.
   */
  connect.resetForTests();
  clearClaudeConfig();
  const binary = crypto.randomBytes(64 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = await serveRelease(t, { version: '9.9.7', binary, checksum });
  // Point the binary path somewhere that does NOT exist, so start() downloads.
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = nodePath.join(SANDBOX, 'no-such-claude');
  connect.setRunner((file, args) => {
    if (String(file).includes('claude-9.9.7') && args[0] === 'install') {
      return { ok: false, stdout: '', stderr: 'install exploded' };
    }
    return { ok: true, stdout: '' };
  });
  connect.setDryRun(false);
  t.after(async () => {
    await connect.cancel().catch(() => {});
    connect.resetForTests();
    connect.setRunner(null);
    delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE;
    delete process.env.AGENT_WORKFORCE_CLAUDE_BIN;
  });

  const lines = await loggedDuring(async () => {
    await connect.start();
    await until(() => connect.state().phase === connect.PHASE.STUCK, 10000);
  });
  assert.equal(connect.state().tail, null, '#11159: the installer output is on the screen');
  assert.ok(lines.length === 1 && lines[0].includes('install exploded'), '#11159: the installer output is not in the log: ' + JSON.stringify(lines));
  /**
   * 🔑 PRINT `tail`, NOT JUST `because`. The generic catch at connect.js
   * writes the REAL error to the board's log (#11159; it used to be `tail`). So when
   * this assertion fails with the generic `something went wrong that we did not plan
   * for`, the actual cause is in `lines` above.
   *
   * ⚠️ THAT IS WHY kosmos#1551 READS AS UNEXPLAINED. Every report of that flake
   * quoted `because`, which is the generic line by construction. This makes the
   * next occurrence print the real error instead of the wrapper.
   * (Found by Mona Lisa; the edit is here because this file is mine.)
   */
  assert.match(connect.state().because, /did not finish setting itself up/,
    `because=${JSON.stringify(connect.state().because)} log=${JSON.stringify(lines)}`);

  const dir = nodePath.join(process.env.AGENT_WORKFORCE_DATA, store.APP, 'downloads');
  const kept = (() => { try { return fs.readdirSync(dir); } catch { return []; } })()
    .filter((f) => f.includes('9.9.7'));
  assert.deepEqual(kept, [`claude-9.9.7-${connect.platformKey()}${BIN_SUFFIX}`],
    `the verified binary should be kept for reuse, found: ${kept.join(', ') || '(nothing)'}`);
  // And it is intact -- a retry's reuse check will hash it and accept it.
  const onDisk = fs.readFileSync(nodePath.join(dir, kept[0]));
  assert.equal(crypto.createHash('sha256').update(onDisk).digest('hex'), checksum,
    'the kept binary is not byte-identical to what was downloaded');
});

test('#875: download reuses a verified on-disk binary instead of re-fetching', async (t) => {
  /**
   * The reuse path is the fast retry Josh was denied. First a real download
   * fills the cache; then a second download() for the SAME version runs against
   * a server whose BINARY endpoint is broken (500) but whose metadata still
   * answers. If reuse works, the broken binary endpoint is never needed and the
   * call succeeds off disk; if it were re-fetching, it would hit the 500 and
   * fail. That broken endpoint is the discriminator -- it can return the
   * dangerous answer.
   */
  connect.resetForTests();
  const binary = crypto.randomBytes(120 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = await serveRelease(t, { version: '9.9.5', binary, checksum });
  const first = await connect.download();
  assert.equal(first.version, '9.9.5');

  // Same version, but the binary endpoint now fails. Metadata still answers.
  let binaryHits = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/latest') { const b = Buffer.from('9.9.5'); res.writeHead(200, { 'content-length': b.length }); res.end(b); return; }
    if (req.url === '/9.9.5/manifest.json') { const b = Buffer.from(JSON.stringify({ platforms: { [connect.platformKey()]: { checksum } } })); res.writeHead(200, { 'content-length': b.length }); res.end(b); return; }
    binaryHits += 1; res.writeHead(500); res.end('binary endpoint is broken');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;

  const seen = [];
  const again = await connect.download((g, total) => seen.push([g, total]));
  assert.equal(again.path, first.path, 'reuse returned a different path than the cached binary');
  assert.equal(binaryHits, 0, 'download re-fetched the binary instead of reusing the verified copy');
  const onDisk = fs.readFileSync(again.path);
  assert.equal(crypto.createHash('sha256').update(onDisk).digest('hex'), checksum, 'the reused binary is not the verified one');
  assert.ok(seen.length > 0 && seen[seen.length - 1][0] === binary.length,
    'reuse should report the download as instantly complete so the bar finishes');
});

test('#875 control: a corrupted on-disk binary is re-fetched, not reused', async (t) => {
  /**
   * The reuse must be gated on the checksum, or a truncated/tampered cached file
   * would be installed. Corrupt the cached binary and confirm download() falls
   * through to a real fetch that restores the correct bytes. This is the control
   * for the reuse test above: if the hash gate were dropped, this would return
   * the corrupt file.
   */
  connect.resetForTests();
  const binary = crypto.randomBytes(120 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  let binaryHits = 0;
  const paths = {
    '/latest': () => Buffer.from('9.9.4'),
    '/9.9.4/manifest.json': () => Buffer.from(JSON.stringify({ platforms: { [connect.platformKey()]: { checksum } } })),
  };
  const server = http.createServer((req, res) => {
    if (paths[req.url]) { const b = paths[req.url](); res.writeHead(200, { 'content-length': b.length }); res.end(b); return; }
    binaryHits += 1; res.writeHead(200, { 'content-length': binary.length }); res.end(binary);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;

  const first = await connect.download();
  assert.equal(binaryHits, 1, 'the first download should fetch the binary once');
  // Corrupt the cached binary in place.
  fs.writeFileSync(first.path, Buffer.concat([binary, Buffer.from('tampered')]));

  const again = await connect.download();
  assert.equal(binaryHits, 2, 'a corrupted cache must trigger a real re-fetch, not a reuse');
  const onDisk = fs.readFileSync(again.path);
  assert.equal(crypto.createHash('sha256').update(onDisk).digest('hex'), checksum, 're-fetch did not restore the verified bytes');
});

test('#875: a fresh download of a new version sweeps a kept older binary', async (t) => {
  /**
   * The bound on stranding, now that install failure keeps the binary. The
   * dir-owns-the-directory sweep means one kept version sits at most until the
   * next Connect of a DIFFERENT version, which removes it -- so keeping the
   * binary cannot accumulate one file per attempted version.
   */
  connect.resetForTests();
  const binOld = crypto.randomBytes(80 * 1024);
  const sumOld = crypto.createHash('sha256').update(binOld).digest('hex');
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = await serveRelease(t, { version: '9.8.1', binary: binOld, checksum: sumOld });
  const old = await connect.download();
  assert.ok(fs.existsSync(old.path), 'the older version did not land');

  const binNew = crypto.randomBytes(80 * 1024);
  const sumNew = crypto.createHash('sha256').update(binNew).digest('hex');
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = await serveRelease(t, { version: '9.8.2', binary: binNew, checksum: sumNew });
  t.after(() => { delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });
  const fresh = await connect.download();

  assert.ok(fs.existsSync(fresh.path), 'the new version did not land');
  assert.equal(fs.existsSync(old.path), false, 'the older kept binary was not swept by the new download');
});

test('cancel mid-download aborts the stream and leaves nothing behind', async (t) => {
  /**
   * ⚠️ THE PATHS WHOSE REGRESSIONS THE COMMENTS THEMSELVES DOCUMENT (the
   * .part sweep "shipped one iteration without the guard") had no test: every
   * download test ran to completion, and the cancel tests ran under DRY_RUN
   * where no download exists. This one drives a REAL slow download through
   * start(), cancels mid-stream, and asks the disk and the state afterwards.
   */
  connect.resetForTests();
  clearClaudeConfig();
  subscription.resetCache();
  const binary = crypto.randomBytes(400 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  // A server that trickles the binary so the cancel has a mid-stream to land in.
  const paths = {
    '/latest': () => Buffer.from('9.9.6'),
    '/9.9.6/manifest.json': () => Buffer.from(JSON.stringify({ platforms: { [connect.platformKey()]: { checksum } } })),
  };
  const server = http.createServer((req, res) => {
    if (paths[req.url]) {
      const body = paths[req.url]();
      res.writeHead(200, { 'content-length': body.length });
      res.end(body);
      return;
    }
    res.writeHead(200, { 'content-length': binary.length });
    let sent = 0;
    const drip = setInterval(() => {
      if (sent >= binary.length) { clearInterval(drip); res.end(); return; }
      res.write(binary.subarray(sent, sent + 16 * 1024));
      sent += 16 * 1024;
    }, 30);
    res.on('close', () => clearInterval(drip));
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => server.close());
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = nodePath.join(SANDBOX, 'no-such-claude-2');
  connect.setRunner(() => ({ ok: true, stdout: '' }));
  connect.setDryRun(false);
  t.after(async () => {
    await connect.cancel().catch(() => {});
    connect.resetForTests();
    connect.setRunner(null);
    delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE;
    delete process.env.AGENT_WORKFORCE_CLAUDE_BIN;
  });

  await connect.start();
  await until(() => {
    const st = connect.state();
    return st.phase === connect.PHASE.DOWNLOADING && st.progress && st.progress.got > 0;
  }, 10000);

  const st = await connect.cancel();
  assert.equal(st.phase, connect.PHASE.IDLE);
  // Give any orphaned continuation a moment to do its worst, then look.
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(connect.state().phase, connect.PHASE.IDLE,
    'something overwrote the cancel after the fact');
  const dir = nodePath.join(process.env.AGENT_WORKFORCE_DATA, store.APP, 'downloads');
  const leftovers = (() => { try { return fs.readdirSync(dir); } catch { return []; } })();
  assert.deepEqual(leftovers, [], `the cancelled download left: ${leftovers.join(', ')}`);
});

test('#3229: cancel mid parallel-range download aborts every segment and leaves nothing behind', async (t) => {
  /**
   * The single-stream cancel tests above drive a stub that ignores Range, so
   * they exercise only the pre-#3229 path. This one drives the RESUMABLE +
   * PARALLEL path: the stub advertises accept-ranges and trickles each 206
   * segment, so several segment requests are in flight at once when cancel()
   * runs, and it pins the USER-VISIBLE contract for that path -- a cancel mid
   * parallel download ends IDLE and leaves nothing behind, `.part.<i>` segments
   * included -- which the single-stream cancel tests never reached.
   * NOTE what this does NOT isolate: cancel() has redundant teardown here
   * (abortAllRequests(), the onProgress orphan self-destroy, AND the claude-*
   * dir sweep), so a clean dir does not by itself prove any ONE of them fired.
   * The empty-dir contract is the point; the mechanisms are asserted structurally
   * in the code, not teased apart here.
   */
  connect.resetForTests();
  clearClaudeConfig();
  subscription.resetCache();
  const C = 4;
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_CONCURRENCY = String(C);
  const version = '9.9.2';
  const key = connect.platformKey();
  const total = 10 * 1024 * 1024;              // > 8MB, so it splits into C segments
  const binary = crypto.randomBytes(total);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  const server = http.createServer((req, res) => {
    if (req.url === '/latest') {
      const b = Buffer.from(version);
      res.writeHead(200, { 'content-length': b.length }); res.end(b); return;
    }
    if (req.url === `/${version}/manifest.json`) {
      const b = Buffer.from(JSON.stringify({ platforms: { [key]: { checksum } } }));
      res.writeHead(200, { 'content-length': b.length }); res.end(b); return;
    }
    if (req.url === `/${version}/${key}/${BIN_LEAF()}`) {
      const range = req.headers.range;
      if (!range) {
        // Plain GET: advertise ranges + the size; the client aborts and switches
        // to parallel ranges without reading this body.
        res.writeHead(200, { 'content-length': String(total), 'accept-ranges': 'bytes' });
        res.end();
        return;
      }
      const m = /^bytes=(\d+)-(\d+)$/.exec(range);
      if (!m) { res.writeHead(416); res.end(); return; }
      const start = Number(m[1]);
      const end = Number(m[2]);
      res.writeHead(206, {
        'content-length': String(end - start + 1),
        'content-range': `bytes ${start}-${end}/${total}`,
        'accept-ranges': 'bytes',
      });
      // Trickle the slice so the cancel lands with several segments mid-stream.
      let sent = start;
      const drip = setInterval(() => {
        if (sent > end) { clearInterval(drip); res.end(); return; }
        const next = Math.min(sent + 16 * 1024, end + 1);
        res.write(binary.subarray(sent, next));
        sent = next;
      }, 30);
      res.on('close', () => clearInterval(drip));
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => server.close());
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = nodePath.join(SANDBOX, 'no-such-claude-par');
  connect.setRunner(() => ({ ok: true, stdout: '' }));
  connect.setDryRun(false);
  t.after(async () => {
    await connect.cancel().catch(() => {});
    connect.resetForTests();
    connect.setRunner(null);
    delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE;
    delete process.env.AGENT_WORKFORCE_CLAUDE_BIN;
    delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_CONCURRENCY;
  });

  await connect.start();
  await until(() => {
    const st = connect.state();
    return st.phase === connect.PHASE.DOWNLOADING && st.progress && st.progress.got > 0;
  }, 10000);

  const dir = nodePath.join(process.env.AGENT_WORKFORCE_DATA, store.APP, 'downloads');
  // Precondition, waited-for not assumed (a segment file's open is an fs-thread
  // op that can lag got>0): the parallel path really did open its per-segment
  // `.part.<i>` files, so this is a mid-parallel-download cancel, not a vacuous one.
  await until(() => {
    try { return fs.readdirSync(dir).some((f) => f.includes('.part.')); } catch { return false; }
  }, 10000);

  const st = await connect.cancel();
  assert.equal(st.phase, connect.PHASE.IDLE);
  // Give any orphaned segment continuation a moment to do its worst, then look.
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(connect.state().phase, connect.PHASE.IDLE, 'something overwrote the cancel after the fact');
  const leftovers = (() => { try { return fs.readdirSync(dir); } catch { return []; } })();
  assert.deepEqual(leftovers, [], `the cancelled parallel download left: ${leftovers.join(', ')}`);
});

test('cancel while the part-file open is still queued leaves nothing behind (#458)', async (t) => {
  /**
   * ⚠️ THE FULL-SUITE-LOAD FLAKE, MADE DETERMINISTIC. Progress counts
   * NETWORK bytes; the .part's open is an fs-thread-pool operation. Under
   * load the open can still be queued when got > 0, and a cancel in that
   * window swept an EMPTY directory -- after which the open landed and
   * created the .part posthumously, with every cleanup already run. Here
   * the pool is saturated before start(), so the open is pinned behind
   * four busy threads and the race window is held open on purpose instead
   * of hoped into existence. The fix under test: fetchFile rejects only
   * after its stream has closed (when "did a file land" has an answer),
   * and the rejection's sweep also runs when driver is null.
   */
  connect.resetForTests();
  clearClaudeConfig();
  subscription.resetCache();
  const binary = crypto.randomBytes(400 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  const paths = {
    '/latest': () => Buffer.from('9.9.4'),
    '/9.9.4/manifest.json': () => Buffer.from(JSON.stringify({ platforms: { [connect.platformKey()]: { checksum } } })),
  };
  const server = http.createServer((req, res) => {
    if (paths[req.url]) {
      const body = paths[req.url]();
      res.writeHead(200, { 'content-length': body.length });
      res.end(body);
      return;
    }
    res.writeHead(200, { 'content-length': binary.length });
    let sent = 0;
    const drip = setInterval(() => {
      if (sent >= binary.length) { clearInterval(drip); res.end(); return; }
      res.write(binary.subarray(sent, sent + 16 * 1024));
      sent += 16 * 1024;
    }, 30);
    res.on('close', () => clearInterval(drip));
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => server.close());
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = nodePath.join(SANDBOX, 'no-such-claude-3');
  connect.setRunner(() => ({ ok: true, stdout: '' }));
  connect.setDryRun(false);
  let saturation = null;
  t.after(async () => {
    await connect.cancel().catch(() => {});
    // Review 1: a failure mid-loop must not leave the pool busy into the next test (the longest hold is seconds).
    if (saturation) await saturation;
    connect.resetForTests();
    connect.setRunner(null);
    delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE;
    delete process.env.AGENT_WORKFORCE_CLAUDE_BIN;
  });

  const dir = nodePath.join(process.env.AGENT_WORKFORCE_DATA, store.APP, 'downloads');
  const listing = () => {
    try { return fs.readdirSync(dir); } catch { return []; }
  };
  // Saturate the libuv pool (default four threads; crypto and fs share it)
  // BEFORE the flow starts, so the .part open queues behind all of them.
  // Held as promises: "every job finished" is the proof the queued open
  // has landed, which is the only moment the final assertion is meaningful.
  /* kosmos#5727: how long the pool stays busy is a fixed amount of work, and when the first bytes arrive depends on
     this process's event loop. Measured here: bytes at about 65 ms, the pool busy for about 320 ms. On a runner whose
     loop is held longer than that margin the open has already run when the test looks, and the precondition below
     went red on pull requests that do not touch this file (twice on CI, once locally). That is the harness missing
     its window, not the engine: so a missed window is tried again with the pool held four times longer, and only a
     window that cannot be opened at all is a failure. */
  const HOLDS = [800_000, 3_200_000, 12_800_000];
  let missed = [];
  for (const iterations of HOLDS) {
    saturation = Promise.all(Array.from({ length: 8 }, () =>
      new Promise((r) => { crypto.pbkdf2('load', 'salt', iterations, 64, 'sha512', r); })));
    await connect.start();
    await until(() => {
      const st = connect.state();
      return st.phase === connect.PHASE.DOWNLOADING && st.progress && st.progress.got > 0;
    }, 10000);
    // The race precondition, asserted rather than assumed: bytes have
    // arrived but the file does not exist yet, because its open is queued.
    missed = listing();
    if (missed.length === 0) break;
    // The open had already run: cancel, let this try's pool work finish, start the engine's state afresh, and hold
    // the pool longer. Said so in the output, so a runner that needs the longer holds is seen before all three miss.
    t.diagnostic('kosmos#5727: the ' + iterations + '-iteration hold missed its window; trying a longer one');
    await connect.cancel();
    await saturation;
    await until(() => listing().length === 0 && connect.state().phase === connect.PHASE.IDLE, 5000);
    connect.resetForTests();
    subscription.resetCache();
    connect.setRunner(() => ({ ok: true, stdout: '' }));
    connect.setDryRun(false);
  }
  assert.deepEqual(missed, [],
    'the .part open was expected to still be queued behind the saturated pool (tried ' + HOLDS.length + ' holds, the longest ' + HOLDS[HOLDS.length - 1] + ' iterations)');

  const st = await connect.cancel();
  assert.equal(st.phase, connect.PHASE.IDLE);
  // ⚠️ THE DIRECTORY IS EMPTY RIGHT NOW AND THAT PROVES NOTHING: the open
  // is still queued, and the whole bug is that the file appears AFTER every
  // cleanup has run. An eventually-empty wait started here resolves on that
  // vacuous emptiness instantly (this test's first version did exactly
  // that, and passed against the unfixed engine in 96ms). Wait for the
  // saturation jobs instead: the open was queued behind them, so all of
  // them finishing means the open has landed and the file either exists
  // (unfixed) or was created and swept (fixed).
  await saturation;
  await until(() => listing().length === 0 && connect.state().phase === connect.PHASE.IDLE, 5000)
    .catch(() => {
      assert.deepEqual(listing(), [], `the posthumously created file survived: ${listing().join(', ')}`);
      assert.equal(connect.state().phase, connect.PHASE.IDLE, 'something overwrote the cancel after the fact');
      throw new Error('the wait timed out with a clean dir and IDLE phase, which should be impossible');
    });
});

test('a fresh download sweeps other versions\' leftovers', async (t) => {
  /**
   * ⚠️ A server death between a download's rename and its install strands a
   * verified binary that only a same-version retry would otherwise clean; a
   * version bump before the retry stranded ~281MB permanently.
   */
  const binary = crypto.randomBytes(32 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = await serveRelease(t, { version: '9.9.5', binary, checksum });
  t.after(() => { delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });

  const dir = nodePath.join(process.env.AGENT_WORKFORCE_DATA, store.APP, 'downloads');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(nodePath.join(dir, `claude-0.0.1-${connect.platformKey()}`), 'stale corpse');
  fs.writeFileSync(nodePath.join(dir, 'claude-0.0.2-x.part'), 'stale partial');

  await connect.download();
  const left = fs.readdirSync(dir).sort();
  assert.deepEqual(left, [`claude-9.9.5-${connect.platformKey()}${BIN_SUFFIX}`],
    `stale leftovers survived the fresh download: ${left.join(', ')}`);
  fs.rmSync(nodePath.join(dir, `claude-9.9.5-${connect.platformKey()}${BIN_SUFFIX}`), { force: true });
});

driverTest('a binary that exists but does not run is re-downloaded, not trusted', async () => {
  /**
   * ⚠️ EXECUTABLE IS NOT WORKING: a truncated launcher from an interrupted
   * install passes X_OK forever, and trusting it dead-ended every Try again
   * on the same broken binary. The probe turns "a file is there" into "the
   * thing runs"; a probe failure must route to the download path.
   */
  const broken = nodePath.join(SANDBOX, 'broken-claude' + BIN_SUFFIX);   // kosmos#8378: Windows runs a file only by a PATHEXT name
  fs.writeFileSync(broken, '#!/no/such/interpreter\n');
  fs.chmodSync(broken, 0o755);
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = broken;

  const term = fakeTerminal();
  const calls = [];
  connect.setRunner((file, args) => {
    calls.push([file, args[0]]);
    if (file === broken && args[0] === '--version') return { ok: false, stdout: '', stderr: 'exec format error' };
    return term.runner(file, args);
  });
  connect.setDryRun(false);

  await connect.start();
  // The probe failed, so the flow must be DOWNLOADING (or stuck on the
  // fixture-less download), never a sign-in phase driven by the broken file.
  await until(() => {
    const p = connect.state().phase;
    return p === connect.PHASE.DOWNLOADING || p === connect.PHASE.STUCK;
  }, 5000);
  assert.ok(calls.some(([f, a]) => f === broken && a === '--version'),
    'the existing binary was trusted without ever being run');
  const p = connect.state().phase;
  assert.notEqual(String(p).startsWith('signin'), true,
    'a broken binary was handed to the sign-in flow');
});

/* ── the driver, against a scripted terminal ─────────────────────────────── */

/**
 * A fake tmux that behaves like the real CLI did when probed: Enter on the
 * theme screen advances to login method, Enter there brings the browser/paste
 * screen, and a pasted code "logs in" by flipping the sandboxed Claude config
 * -- which is exactly the side effect a real login has, and the only signal
 * the driver is allowed to trust.
 */
function fakeTerminal() {
  const f = {
    screen: SCREEN_THEME,
    sent: [],        // every send-keys, in order
    all: [],         // every tmux command verbatim, for target auditing
    killed: 0,
    made: 0,
    onCode: () => { writeClaudeConfig(CONNECTED_CONFIG); f.screen = SCREEN_LOGIN_DONE; },
    runner(file, args) {
      f.all.push(args.slice());
      const cmd = args[0];
      if (cmd === 'new-session') { f.made += 1; return { ok: true, stdout: '' }; }
      if (cmd === 'kill-session') { f.killed += 1; return { ok: true, stdout: '' }; }
      if (cmd === 'capture-pane') return { ok: true, stdout: f.screen };
      if (cmd === 'send-keys') {
        f.sent.push(args.slice(2));
        const literal = args.includes('-l');
        if (literal) { f.onCode(args[args.length - 1]); return { ok: true, stdout: '' }; }
        // An Enter: advance the way the real CLI was measured to.
        if (f.screen === SCREEN_THEME) f.screen = SCREEN_LOGIN_METHOD;
        else if (f.screen === SCREEN_LOGIN_METHOD) f.screen = SCREEN_PASTE;
        return { ok: true, stdout: '' };
      }
      return { ok: true, stdout: '' };
    },
  };
  return f;
}

// Each driver test starts from this; rearmAttempts below repeats it between its attempts.
function driverSetup() {
  connect.resetForTests();
  clearClaudeConfig();
  subscription.resetCache();
  connect.setTickInterval(15);
  connect.setUnknownGrace(300);
  connect.setAbandonedSigninMs(15 * 60 * 1000);
}

function driverTest(name, fn) {
  test(name, async (t) => {
    driverSetup();
    // The node binary exists and is executable, which is all "already
    // installed" means to `start` -- no download in these tests.
    process.env.AGENT_WORKFORCE_CLAUDE_BIN = process.execPath;
    t.after(async () => {
      await connect.cancel().catch(() => {});
      connect.resetForTests();
      connect.setRunner(null);
      connect.setTickInterval(700);
      connect.setUnknownGrace(10000);
      connect.setAbandonedSigninMs(15 * 60 * 1000);
      delete process.env.AGENT_WORKFORCE_CLAUDE_BIN;
      clearClaudeConfig();
      subscription.resetCache();
    });
    await fn(t);
  });
}

/**
 * #1922: THE DEFAULT-ACCOUNT LAUNCH MUST UNSET `CLAUDE_CONFIG_DIR`, NOT MERELY
 * DECLINE TO SET IT.
 *
 * 🛑 THE HOLE. A launch that merely OMITS the assignment still lets an ambient
 * `CLAUDE_CONFIG_DIR` reach the CLI. ⚠️ It arrives from the TMUX SERVER **when
 * one is already running** -- `tools/witness-pane-env.sh` records as measured on
 * tmux 3.6a that tmux does not hand a client's environment to a session on an
 * already-running server, and this launch uses the shared socket with no `-e`.
 * **On a COLD server it arrives from THIS process instead**, because
 * `new-session` starts the server and a fresh server inherits its launching
 * client's environment. The witness seeds a server first, so it measures only
 * the warm case. **The cold case is plausibly the first-run path, and that too is
 * unmeasured** -- nobody here has counted how often a Kosmos machine has no tmux
 * server when this launch runs.
 * ⚠️ THAT WITNESS RUNS ON A **PRIVATE** SOCKET WITH `-f /dev/null`, deliberately
 * (its header says a config extending `update-environment` would hide the
 * mechanism), so applying it to this launch's SHARED socket is an INFERENCE from
 * the mechanism, not a second measurement. The same qualifier is on the source
 * comment in `engine/connect.js`; it was added there first and not here, which
 * is the partial-sweep shape this branch keeps producing.
 * So on a warm server the pane inherits whichever account started it, and the
 * sign-in would write the refreshed credential there instead of into the default
 * account the person asked to repair. ⚠️ An earlier version ended this paragraph
 * "routinely a DIFFERENT one on a Kosmos machine". **Two problems: on the COLD
 * path the server was started by this very process, so it is not a different
 * account at all; and "routinely" was an unmeasured claim about typical machine
 * state, asserted flatly inside a comment whose whole subject is the
 * measured/unmeasured distinction.** The correction had been applied to the
 * premise paragraph above and not to the paragraph drawing the conclusion from
 * it, three lines later, in the same comment.
 *
 * ⭐ `env -u` is the right instrument precisely BECAUSE it runs inside the pane:
 * it strips the variable whatever its source, so it does not depend on knowing
 * which layer leaked it.
 *
 * ⭐ `subscription.checkLive` already defends the READ side and states the rule:
 * it builds its env and `delete env.CLAUDE_CONFIG_DIR` "rather than trusting it
 * to be unset". These arms are the WRITE side of the same guarantee.
 *
 * 🔑 WHY THIS SITS HERE AND NOT IN THE ROUTE SUITE, STATED AS A HARNESS FACT
 * RATHER THAN AN IMPOSSIBILITY. `server.connect.test.js` sets
 * `AGENT_WORKFORCE_DRY_RUN = '1'` at MODULE SCOPE, so `start()` returns at the
 * install-confirm guard and never reaches a launch decision **as that harness is
 * currently configured**.
 *
 * 🛑 IT IS NOT AN IMPOSSIBILITY, AND TWO EARLIER VERSIONS OF THIS PARAGRAPH SAID
 * IT WAS, IN THE SAME WAY, ONE ROUND APART:
 *   1. "both route harnesses SET `AGENT_WORKFORCE_CLAUDE_CONFIG_DIR`" -- wrong
 *      (12 of 44 `server.*.test.js` files set THAT variable, which is NOT the
 *      dry-run seam named above; the two were both called "the seam" here and
 *      that collision is the whole reason this row was misread. **The ratio goes
 *      stale silently, so re-count rather than trusting it:**
 *      `find . -maxdepth 1 -name 'server.*.test.js' -exec grep -l AGENT_WORKFORCE_CLAUDE_CONFIG_DIR {} + | wc -l`),
 *      not the blocker, and self-defeating, since THIS ARM DELETES THAT VARIABLE
 *      (see the `delete process.env...` below).
 *   2. "a launch arm CANNOT live there whatever the seam does" -- **carries the
 *      identical flaw**. `connect.setDryRun` is exported and the arm below
 *      escapes the dry run with it; the route suite already requires the same
 *      module and calls `resetForTests()`, so it could do exactly that.
 * ⇒ **Each replacement diagnosed its predecessor's absolute and then asserted a
 * new one.** The honest form names the configuration, not a law.
 *
 * ⚠️ WHAT THAT FORECLOSES, SO THE GAP IS VISIBLE RATHER THAN IMPLIED: **nothing
 * exercises the route's `known.isDefault ? null : known.dir` through to the
 * launch argv.** Route arms stop at the install-confirm guard; these engine arms
 * call `connect.start()` directly. Both halves are covered, their composition is
 * not. ⚠️ THAT MADE THIS LOOK UNGUARDABLE, AND
 * IT WAS NOT -- but not for the reason an earlier version of this docblock gave.
 * It said the fix was to observe the ARGV "rather than to remove the condition
 * that hides it". **This arm DOES remove it** (`delete
 * process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR`, below), and must: the `else`
 * branch is unreachable while the seam is set. What was actually wrong was the
 * belief that removing it would not be ENOUGH. It is enough, once the
 * observation point is the launch ARGV via `connect.setRunner` rather than a
 * config file. **"Unguardable" was "I picked the harder observation point."**
 */
driverTest('#1922: a DEFAULT-account sign-in unsets CLAUDE_CONFIG_DIR for the CLI', async () => {
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  /* `setDryRun(false)` is this file's universal convention for `driverTest`.
     ⚠️ NOT because "a dry run does not make a launch" -- with an injected runner
     it would: `run()` returns `runner(...)` BEFORE it consults DRY_RUN, so the
     `new-session` is recorded either way. `driverTest` clears the config, so
     `start()` falls through rather than taking the connected early exit. */
  connect.setDryRun(false);
  /* 🛑 THE WARNING IS CAPTURED AND ASSERTED, NOT LEFT TO PRINT. Removing the
     DIR seam while AGENT_WORKFORCE_CLAUDE_CONFIG stays set is exactly the
     mismatch launchSignin warns about, and this file's header says a warning
     firing on every green run trains people to ignore it. Deleting BOTH seams
     was tried and breaks the arm (the flow never reaches a launch), so the
     warning is turned into coverage instead: it MUST fire here, and asserting
     that also guards the warning itself against silent removal.

     📌 KEPT DELIBERATELY, THOUGH IT COUPLES A #1922 ARM TO A WARNING THAT IS NOT
     #1922's SUBJECT (so a legitimate future removal of that warning reddens this
     arm). The coupling is load-bearing rather than incidental: deleting the DIR
     seam is HOW this arm reaches the no-launch-dir branch at all, and the
     warning firing is the only observable proving it got there. Without it the
     arm could silently start exercising the assignment branch and still pass its
     other assertions. If the warning is ever removed, replace this assertion
     with another positive signal that the branch was taken -- do not simply
     delete it. */
  const saved = process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR;
  delete process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR;
  const warned = [];
  const realWarn = console.warn;
  /* Records and RE-EMITS: replacing console.warn globally while the driver tick
     is running would otherwise swallow any unrelated warning in this window. */
  console.warn = (...a) => {
    const line = a.join(' ');
    warned.push(line);
    /* Swallow ONLY the mismatch warning this arm deliberately provokes and
       asserts below; anything else still reaches the run, so replacing a global
       here cannot hide an unrelated warning. */
    if (!line.includes('AGENT_WORKFORCE_CLAUDE_CONFIG is set without')) realWarn.apply(console, a);
  };
  try {
    await connect.start();
    await until(() => term.all.some((a) => a[0] === 'new-session'), 5000);
    const made = term.all.find((a) => a[0] === 'new-session');
    assert.ok(made, 'no session was made, so this arm asserts nothing about the launch');
    const i = made.indexOf('env');
    assert.ok(i >= 0, 'the launch is not the measured multi-arg `env` form this assertion reads');
    /* Order-independent for DETECTION, and the `-u` SEARCH is bounded to the
       `env` slice like its sibling in the control: an unrelated `-u` elsewhere
       in the tmux invocation is not this card's business. (The
       no-re-assignment assertion below deliberately scans the WHOLE argv, not
       the slice. ⚠️ An earlier version justified that with "a tmux-level
       `-e CLAUDE_CONFIG_DIR=...` would put the value back". **It would not:**
       `-e` populates the SESSION environment and the `env -u` runs INSIDE the
       pane afterwards, so the key is still stripped before `claude` is exec'd.
       The wider scan is kept because it is fail-safe and costs nothing, not
       because that shape defeats the fix.)

       🛑 BUT ORDER IS NOT FREE, AND THE VERSION OF THIS COMMENT THAT SHIPPED
       FIRST SAID IT WAS -- it called an assignment ahead of `-u` a reddening
       "for a reason unrelated to this card". That is measurably false. `env`
       stops option parsing at its first operand, so an assignment pushed AHEAD
       of `-u` does not reorder the launch, it KILLS it. Measured, three arms:

         env -u LEAK sh -c ...        -> LEAK=[UNSET]                  exit 0
         env FOO=1 -u LEAK sh -c ...  -> env: -u: No such file or dir  exit 127
         env -u LEAK FOO=1 sh -c ...  -> LEAK=[UNSET] FOO=[1]          exit 0

       The middle arm is the one that matters: WITHOUT the ordering assertion
       below, this test passes on an argv that cannot launch at all. */
    const envSlice = made.slice(i);
    /* 📌 FIRST `-u` ONLY. `indexOf` stops at the first, so the
       "order-independent" claim above holds while the slice carries at most one
       `-u`; `['env','-u','OTHER','-u','CLAUDE_CONFIG_DIR',bin]` reddens this arm.
       The launch emits one, and the direction is fail-safe (false red, never
       false pass) -- same convention as the grammar walk's unrecognised
       options. */
    const u = envSlice.indexOf('-u');
    assert.ok(u >= 0 && envSlice[u + 1] === 'CLAUDE_CONFIG_DIR',
      'the default-account launch did not UNSET CLAUDE_CONFIG_DIR, so an ambient value '
      + '(from the tmux server, which this arm cannot see) reaches the CLI and the '
      + 'credential lands on another account');
    assert.ok(!made.some((a) => typeof a === 'string' && a.startsWith('CLAUDE_CONFIG_DIR=')),
      'the default launch both unsets and re-assigns CLAUDE_CONFIG_DIR, so the unset is undone');
    /* The ordering half of the pair above: `-u` must precede EVERY assignment in
       the `env` slice, or `env` treats it as a file to execute and exits 127. */
    const firstAssign = envSlice.findIndex(
      (a) => typeof a === 'string' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(a));
    assert.ok(firstAssign === -1 || u < firstAssign,
      'an assignment sits ahead of `-u` in the `env` slice (' + JSON.stringify(envSlice) + '): '
      + '`env` stops option parsing at its first operand, so this launch exits 127 with '
      + '"env: -u: No such file or directory" instead of signing anyone in');
    /* 🛑 THE ASSIGNMENT IS NOT THE ONLY OPERAND, AND THE OTHER ONE FAILS SILENTLY. The binary
       path is an operand too, so `['env', <bin>, '-u', 'CLAUDE_CONFIG_DIR']` satisfies every
       assertion above -- `-u` is present, followed by the right name, and there is no `NAME=`
       token anywhere -- while doing the opposite of what this arm exists to check.

       ⚠️ AND IT IS WORSE THAN THE ASSIGNMENT CASE, WHICH IS WHY IT NEEDS ITS OWN ASSERTION.
       Measured, both bad forms:
         env FOO=1 -u LEAK sh -c ...   -> "env: -u: No such file..."   exit 127   LOUD
         env sh -c '...' -u LEAK       -> LEAK=[present]               exit 0     SILENT
       The operand form LAUNCHES. `claude` receives `-u CLAUDE_CONFIG_DIR` as junk argv and the
       variable is never stripped, so the sign-in runs and writes to the leaked account -- exactly
       the #1922 defect, wearing a green test. */
    /* 🔑 WALK `env`'s ARGUMENT GRAMMAR TO FIND THE FIRST OPERAND, rather than assuming
       the operand is the last element. An earlier version asserted
       `u + 1 < envSlice.length - 1`, which says "the `-u` pair is not the final two
       elements". That equals the property we want ONLY while the launch pushes exactly
       one operand and pushes it last -- and **kosmos#1937's stated remedy is to add a
       login argument after the binary**, which would break that invariant and leave this
       arm passing on `['env', bin, '-u', 'CLAUDE_CONFIG_DIR', '<arg>']` while it leaks.
       Assert the property directly instead. ⚠️ THE WALK RECOGNISES EXACTLY TWO
       TOKEN KINDS: `-u NAME` and `NAME=value`. Any other legal `env(1)` option
       (`-i`, `-0`, `-v`, `-C`, `-P`, `-S`, `--`; macOS's synopsis is
       `env [-0iv] [-C workdir] [-P utilpath] [-S string]`) is classified as the OPERAND, so an
       argv using one would redden this arm. **The launch emits neither today, and
       the direction is fail-safe** (a false red, never a false pass), so this is
       a maintenance signal rather than a hole: whoever adds such an option must
       teach the walk about it. */
    let opIdx = 1;
    while (opIdx < envSlice.length) {
      const tok = envSlice[opIdx];
      if (tok === '-u') { opIdx += 2; continue; }
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(tok)) { opIdx += 1; continue; }
      break;
    }
    assert.ok(u < opIdx,
      'the command operand sits ahead of `-u` in the `env` slice (' + JSON.stringify(envSlice) + '): '
      + '`env` stops option parsing at its first operand, so this argv EXITS 0, launches the CLI '
      + 'with `-u CLAUDE_CONFIG_DIR` as junk flags, and never unsets the variable -- the defect '
      + 'this arm exists to catch, passing silently');
    assert.ok(warned.some((w) => w.includes('AGENT_WORKFORCE_CLAUDE_CONFIG is set without')),
      'the config/dir mismatch warning did not fire, so either the arm is no longer '
      + 'exercising the no-launch-dir path or the warning has been removed');
  } finally {
    console.warn = realWarn;
    if (saved !== undefined) process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = saved;
  }
});

/**
 * ⭐ THE CONTROL. Without it the arm above is satisfied by pushing `-u` on EVERY
 * launch, which would strip a labelled account's own directory and send its
 * sign-in to the ambient default -- a worse bug than the one being fixed.
 */
driverTest('#1922 CONTROL: a LABELLED-account sign-in still sets CLAUDE_CONFIG_DIR to that account', async () => {
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  const dir = nodePath.join(SANDBOX, 'labelled-acct');
  await connect.start({ configDir: dir });
  await until(() => term.all.some((a) => a[0] === 'new-session'), 5000);
  const made = term.all.find((a) => a[0] === 'new-session');
  assert.ok(made, 'no session was made, so this control asserts nothing');
  const i = made.indexOf('env');
  assert.ok(i >= 0, 'the launch is not the measured multi-arg `env` form');
  assert.equal(made[i + 1], `CLAUDE_CONFIG_DIR=${dir}`,
    'a labelled account lost its own config dir, so its sign-in would write to the ambient default');
  /* ⚠️ PRESENCE IS NOT ENOUGH: `env CLAUDE_CONFIG_DIR=<dir> -u CLAUDE_CONFIG_DIR
     <bin>` satisfies the assertion above. Assert nothing follows it.

     🛑 AND THE MECHANISM IS NOT WHAT THIS COMMENT SAID FOR SIX ITERATIONS. It
     claimed that argv "still strips the variable". It does not strip anything:
     `env` stops option parsing at its first operand, so `-u` after an assignment
     is read as a FILE TO EXECUTE. Measured, `env FOO=dir -u FOO /bin/sh -c ...`
     -> `env: -u: No such file or directory`, **exit 127**. The launch dies before
     `claude` is exec'd. Same table as the sibling arm above; the assertion was
     always right and only its reason was wrong. */
  /* Bounded to the `env` slice, like its sibling in the default arm: an
     unrelated `-u` elsewhere in the tmux invocation is not this card's business.

     📌 WHY THIS ARM IS POSITIONAL (`made[i + 1]`) WHILE ITS SIBLING IS NOT.
     ⚠️ An earlier rationale here said "an assignment MAY sit first, so pinning it
     at i+1 costs nothing". **That argues for PERMITTING other assignments, not
     for pinning THIS one**, and the sibling arm was deliberately made
     order-independent against exactly that hypothetical. The honest reason is
     narrower: this control exists to prove the labelled account's OWN directory
     is passed, the launch emits it as the first token after `env`, and pinning
     the position is the strictest available statement of that. If the launch
     ever emits another assignment first, this arm goes RED and a red here is
     fail-safe -- it is a false alarm, never a false pass. */
  assert.ok(!made.slice(i).includes('-u'),
    'a `-u` follows the assignment in the labelled launch\'s `env` slice. `env` stops option '
    + 'parsing at its first operand, so BOTH shapes are broken and they fail DIFFERENTLY: '
    + '`env VAR=x -u OTHER <bin>` exits 127 ("env: -u: No such file or directory") and opens '
    + 'nothing, while `env VAR=x <bin> -u OTHER` exits 0 and hands `-u OTHER` to the CLI as '
    + 'junk argv. This assertion catches both; do not assume the loud one');
});

driverTest('the driver walks the measured flow end to end', async () => {
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);

  const st = connect.state();
  assert.ok(st.url && st.url.includes('oauth'), 'the OAuth URL was on screen and was not captured');

  // Exactly one Enter per choosing screen, counted BEFORE any code is typed:
  // a second Enter on the theme screen would land on the next screen and pick
  // whatever was under the cursor.
  const entersSoFar = term.sent.filter((s) => s[s.length - 1] === 'Enter' && !s.includes('-l'));
  assert.equal(entersSoFar.length, 2, `expected one Enter for theme + one for login method, saw ${term.sent.map((s) => s.join(' ')).join(' | ')}`);

  const put = connect.submitCode('abCD1234#efGH5678');
  assert.equal(put.ok, true, put.because);

  const genBefore = require('./loginexpiry').loginGeneration();
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 5000);
  const done = connect.state();
  assert.equal(done.plan, 'Claude Max 20x', 'the plan the login produced is not reported');
  // #5018: a finished sign-in tells the login-date caches to read again (else the expiry notice stays until restart).
  assert.ok(require('./loginexpiry').loginGeneration() > genBefore, 'a completed sign-in did not mark the login dates stale');

  const literal = term.sent.find((s) => s.includes('-l'));
  assert.ok(literal && literal.includes('abCD1234#efGH5678'), 'the code was accepted but never typed');
  assert.ok(term.killed >= 1, 'the sign-in window was left running after success');

  /**
   * ⚠️ THE WALK-FORWARD ENTER ACTUALLY FIRES. The post-login screen says both
   * "Login successful" and "Press Enter to continue" and classifies as
   * login-done -- a guard keyed on the press-enter KIND never pressed Enter
   * on the one screen that asks, so onboarding was abandoned mid-screen for
   * the next claude run to trip over. Two Enters after the code: the one that
   * submits it, and the walk-forward.
   */
  const literalIdx = term.sent.findIndex((s) => s.includes('-l'));
  const entersAfterCode = term.sent.slice(literalIdx + 1)
    .filter((s) => s[s.length - 1] === 'Enter' && !s.includes('-l'));
  assert.ok(entersAfterCode.length >= 2,
    `the "Press Enter to continue" screen never got its Enter: ${term.sent.map((s) => s.join(' ')).join(' | ')}`);
});

driverTest('a rejected code is not a dead end: the screen asks again and a second code works', async () => {
  /**
   * ⚠️ THE FIRST VERSION SAT AT "signin-completing" FOREVER after a bad code:
   * the CLI re-showed the paste prompt, the phase never moved, submitCode
   * refused a corrected code while the terminal literally asked for one, and
   * the acted-guard meant a second code could never be typed anyway.
   */
  const term = fakeTerminal();
  let codes = 0;
  term.onCode = () => {
    codes += 1;
    if (codes <= 2) { term.screen = SCREEN_PASTE; return; }   // rejected: prompt again
    writeClaudeConfig(CONNECTED_CONFIG);
    term.screen = SCREEN_LOGIN_DONE;
  };
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
  assert.equal(connect.submitCode('firstCode#111111').ok, true);

  // The rejection surfaces: back to awaiting-code, with the reason carried.
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE
    && /did not work/.test(connect.state().because || ''), 15000);
  assert.doesNotMatch(connect.state().because, /still/,
    'the first rejection already used the escalated sentence, so the second cannot differ');

  // ⚠️ A SECOND identical failure must produce a DIFFERENT sentence: the page
  // repaints (and a screen reader re-announces) only when the reason text
  // changes, so an identical retry failure would otherwise show and say
  // nothing at all.
  assert.equal(connect.submitCode('secondCode#22222').ok, true);
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE
    && /still did not work/.test(connect.state().because || ''), 15000);

  // And a corrected code is ACCEPTED and completes the flow.
  const third = connect.submitCode('thirdCode#333333');
  assert.equal(third.ok, true, third.because);
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 10000);
  assert.equal(codes, 3, 'the third code was accepted but never typed into the terminal');
});

driverTest('the owning driver heartbeats its record while parked', async () => {
  /**
   * ⚠️ THE FRESHNESS BOUND IS ONLY SAFE BECAUSE OF THIS. A flow parked at
   * the paste prompt writes no phase changes; without the heartbeat, its
   * record ages past the bound and a second server would treat the LIVE
   * flow as interrupted -- and cancel could then kill it. Policy injected,
   * not read from comments: heartbeat 50ms for the test.
   */
  connect.setFreshnessForTests(60 * 1000, 50);
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  try {
    await connect.start();
    await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
    const first = JSON.parse(fs.readFileSync(connect.STATE_FILE(), 'utf8')).updatedAt;
    await new Promise((r) => setTimeout(r, 250));
    const later = JSON.parse(fs.readFileSync(connect.STATE_FILE(), 'utf8'));
    assert.equal(later.phase, 'signin-awaiting-code', 'the phase moved; this test needs a parked flow');
    assert.ok(Date.parse(later.updatedAt) > Date.parse(first),
      'the parked record was never re-stamped, so a second server would age it out');
  } finally {
    connect.setFreshnessForTests(null, null);
  }
});

driverTest('a code that starts with a dash is typed literally, not read as tmux flags', async () => {
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);

  const put = connect.submitCode('-abCD1234#efGH567');
  assert.equal(put.ok, true, put.because);
  await until(() => term.sent.some((s) => s.includes('-l')), 3000);
  const literal = term.sent.find((s) => s.includes('-l'));
  const dashIdx = literal.indexOf('--');
  assert.ok(dashIdx > -1 && literal[dashIdx + 1] === '-abCD1234#efGH567',
    `send-keys must end option parsing before the code: ${JSON.stringify(literal)}`);
});

driverTest('cancel beats a failure that lands after it, in either order', async () => {
  /**
   * ⚠️ Every stuck-path crosses an await, and cancel can run during it. The
   * defect: cancel destroyed the in-flight work, the aborted work rejected,
   * and the rejection wrote STUCK over the person's deliberate IDLE.
   */
  const term = fakeTerminal();
  let releaseCapture = null;
  const gate = new Promise((r) => { releaseCapture = r; });
  const baseRunner = term.runner.bind(term);
  connect.setRunner((file, args) => {
    if (args[0] === 'capture-pane') return gate.then(() => ({ ok: false, stdout: '', stderr: 'no server running' }));
    return baseRunner(file, args);
  });
  connect.setDryRun(false);

  await connect.start();
  await new Promise((r) => setTimeout(r, 60));   // a tick is now parked on the gate
  await connect.cancel();
  releaseCapture();                              // the aborted capture now fails
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(connect.state().phase, connect.PHASE.IDLE,
    'a failure from work the cancel itself aborted overwrote the cancel');
});

driverTest('a REPL with an unreadable subscription is an answer, not a forever-wait', async () => {
  /**
   * ⚠️ A machine whose CLI signs in fine but whose config names a plan we do
   * not recognise would have looped at "will notice when it is done" forever,
   * noticing nothing. A live REPL means Claude already wrote what it was
   * going to write.
   */
  const term = fakeTerminal();
  term.onCode = () => {
    // Signed in as far as the CLI is concerned; the config stays unreadable.
    writeClaudeConfig({ oauthAccount: { organizationType: 'claude_shiny_new_plan' } });
    term.screen = ' > try "help"\n ? for shortcuts';
  };
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
  assert.equal(connect.submitCode('someCode#123456').ok, true);

  await until(() => connect.state().phase === connect.PHASE.STUCK, 20000);
  const st = connect.state();
  assert.match(st.because, /could not confirm a subscription/,
    'the honest sentence is missing; whatever is there instead: ' + st.because);
  assert.ok(term.killed >= 1, 'the session was left running');
});

driverTest('a login that completes in the browser, with no code ever pasted, still connects', async () => {
  /**
   * ⚠️ PINS THE ANY-PHASE ARM. The browser flow can finish on its own; the
   * first version had no arm for "Login successful" arriving while the phase
   * was still awaiting-code, so the driver looped at "will notice when it is
   * done", noticing nothing. Reverting that arm must fail THIS test.
   */
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);

  // The browser completes; no code is ever submitted here. The config does
  // not flip yet, so the transition must come from the pane text alone.
  term.screen = SCREEN_LOGIN_DONE;
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_COMPLETING, 5000);

  // Now the CLI writes the config, and the flow finishes from evidence.
  writeClaudeConfig(CONNECTED_CONFIG);
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 10000);
});

driverTest('#897: a login that succeeds while the pane NEVER shows login-done still connects', async () => {
  /**
   * ⚠️ THE PANE TEXT NEVER CHANGES IN THIS TEST -- that is the point. The
   * prior test ("with no code ever pasted") still relies on the pane
   * eventually showing SCREEN_LOGIN_DONE; this one proves the config alone
   * is enough, because #897's report was exactly a pane that never got that
   * far ("the page kept showing 'Enter the code from your email'... though
   * the account had in fact been added in the background"). If the
   * config-outranks-screen check regresses back to only the unknown/
   * login-done arms, this test hangs at awaiting-code and times out.
   */
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);

  // The pane stays exactly SCREEN_PASTE. Only the config changes, as if the
  // browser leg finished on Anthropic's side with no local terminal signal.
  writeClaudeConfig(CONNECTED_CONFIG);
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 5000);
  assert.equal(term.screen, SCREEN_PASTE, 'the pane text changed; this test needs it to stay put');
});

driverTest('config-outranks-screen also applies to browser-open, not just awaiting-code', async () => {
  /**
   * ⚠️ PINS THE OTHER HALF OF THE OR. `seen.kind === 'browser-open' ||
   * seen.kind === 'awaiting-code'` is one condition, but the test above only
   * ever exercises the awaiting-code half -- a fresh review correctly flagged
   * that a future edit narrowing this back to just 'awaiting-code' (exactly
   * the shape of gap #897 already was) would have nothing catching it. This
   * terminal never advances past the browser-open screen on its own -- no
   * paste prompt, ever -- so only the config-outranks-screen check on the
   * browser-open kind can produce CONNECTED here.
   */
  const term = {
    screen: SCREEN_THEME,
    all: [],
    killed: 0,
    runner(file, args) {
      term.all.push(args.slice());
      const cmd = args[0];
      if (cmd === 'kill-session') { term.killed += 1; return { ok: true, stdout: '' }; }
      if (cmd === 'capture-pane') return { ok: true, stdout: term.screen };
      if (cmd === 'send-keys') {
        if (term.screen === SCREEN_THEME) term.screen = SCREEN_LOGIN_METHOD;
        else if (term.screen === SCREEN_LOGIN_METHOD) term.screen = SCREEN_SPINNER;
        // Once at SCREEN_SPINNER: no further Enters ever come from the
        // driver (browser-open takes no action), so the pane parks here.
        return { ok: true, stdout: '' };
      }
      return { ok: true, stdout: '' };
    },
  };
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_BROWSER_OPEN);

  writeClaudeConfig(CONNECTED_CONFIG);
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 5000);
  assert.equal(term.screen, SCREEN_SPINNER, 'the pane text changed; this test needs it to stay at browser-open');
});

driverTest('config-outranks-screen fires even mid the pre-existing reject-cycle grace window', async () => {
  /**
   * ⚠️ PROVES THE TWO PIECES OF ADJACENT LOGIC DO NOT FIGHT. Right after a
   * code is typed, mem.phase moves to SIGNIN_COMPLETING while the pane still
   * shows the paste prompt -- the pre-existing rejectTicks grace window
   * (engine/connect.js, "a paste prompt after a code was typed means the
   * code did not take") is mid-flight, deciding whether to call this a
   * rejection. If the account actually connects during that exact window,
   * config-outranks-screen must still win over the reject-cycle's own timer.
   */
  const term = fakeTerminal();
  term.onCode = () => { term.screen = SCREEN_PASTE; }; // looks rejected until the config says otherwise
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
  assert.equal(connect.submitCode('firstCode#111111').ok, true);
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_COMPLETING);

  writeClaudeConfig(CONNECTED_CONFIG);
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 5000);
});

driverTest('#727 item 4: an abandoned browser leg expires instead of waiting forever', async () => {
  /**
   * ⚠️ THE ACTUAL BUG REPRODUCTION. The pane sits at awaiting-code forever
   * (nobody ever pastes a code -- the browser leg went to claude.ai instead)
   * and the config never flips (nobody actually finished signing in). Before
   * this fix, nothing in this file ever declared this stuck; the record just
   * sat there, exactly matching Josh's "I've refreshed several times but I
   * can't get out of this".
   */
  connect.setAbandonedSigninMs(200);
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);

  await until(() => connect.state().phase === connect.PHASE.STUCK, 5000);
  const st = connect.state();
  assert.match(st.because, /expired/, `expected an honest expiry sentence, got: ${st.because}`);
  assert.ok(term.killed >= 1, 'the abandoned sign-in window was left running');
});

driverTest('#727 item 4: the SAME abandonment expiry applies to browser-open, not just awaiting-code', async () => {
  /**
   * ⚠️ PINS THE OTHER HALF OF THE OR, for the EXPIRY specifically. A fresh
   * review correctly noted the sibling config-outranks-screen test above
   * only exercises `browser-open` for that check, while every expiry/reset/
   * not-disturbed test still only ever drives `awaiting-code` -- so a future
   * edit narrowing the expiry's own `seen.kind === 'browser-open' ||
   * seen.kind === 'awaiting-code'` condition down to just 'awaiting-code'
   * would pass the whole suite. This terminal never advances past
   * browser-open (no code prompt ever appears), so only the expiry firing
   * on the browser-open kind can produce STUCK here.
   */
  connect.setAbandonedSigninMs(200);
  const term = {
    screen: SCREEN_THEME,
    killed: 0,
    runner(file, args) {
      const cmd = args[0];
      if (cmd === 'kill-session') { term.killed += 1; return { ok: true, stdout: '' }; }
      if (cmd === 'capture-pane') return { ok: true, stdout: term.screen };
      if (cmd === 'send-keys') {
        if (term.screen === SCREEN_THEME) term.screen = SCREEN_LOGIN_METHOD;
        else if (term.screen === SCREEN_LOGIN_METHOD) term.screen = SCREEN_SPINNER;
        return { ok: true, stdout: '' };
      }
      return { ok: true, stdout: '' };
    },
  };
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_BROWSER_OPEN);

  await until(() => connect.state().phase === connect.PHASE.STUCK, 5000);
  const st = connect.state();
  assert.match(st.because, /expired/, `expected an honest expiry sentence, got: ${st.because}`);
  assert.ok(term.killed >= 1, 'the abandoned sign-in window was left running');
});

driverTest('#727 item 4: a flickering blank capture does not restart the abandonment clock', async () => {
  /**
   * ⚠️ A fresh review caught this directly: browser-open is itself an
   * ANIMATED screen (a spinner frame), and a blank capture between two
   * screens is legitimate and already-documented elsewhere in this file
   * ("Blanks are legitimate between screens"). The `else` branch that clears
   * `browserWaitSince` on any non-browser-open/awaiting-code kind used to
   * include 'blank' -- so a single mid-repaint blank capture silently reset
   * the whole 15-minute clock to zero, and a flow that flickers blank even
   * occasionally while genuinely abandoned would never expire. This
   * terminal alternates the paste prompt with a blank capture on every
   * other tick; if the clock survives that (does not reset on 'blank'),
   * this still reaches STUCK by the bound. Before the fix, this test hangs
   * and times out -- the clock restarts every other tick, forever.
   */
  connect.setAbandonedSigninMs(200);
  const term = fakeTerminal();
  let flip = false;
  const realRunner = term.runner;
  term.runner = (file, args) => {
    if (args[0] === 'capture-pane' && term.screen === SCREEN_PASTE) {
      flip = !flip;
      if (flip) return { ok: true, stdout: '' }; // blank this tick
    }
    return realRunner(file, args);
  };
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);

  await until(() => connect.state().phase === connect.PHASE.STUCK, 5000);
  const st = connect.state();
  assert.match(st.because, /expired/, `expected an honest expiry sentence, got: ${st.because}`);
});

/* kosmos#10410: the re-arm test below races real time, and a stalled Windows runner (a run of 7157 ms against about
   3300 planned) slept past the reset window too, so a fixed checkpoint read STUCK for the right reason. Each attempt
   records when it reached the paste prompt, when the code went in and when the state was read, and is judged only
   when its timing can tell a reset from none:
     - the code went in inside the original window (else that window may have expired first: STUCK is correct, and
       submitCode is refused because the flow is no longer waiting for a code),
     - the state was read inside the reset window (measured from the submission, which is no later than the re-arm),
     - the state was read after the original window ended (else even no reset would read not-stuck).
   A stall that keeps start() from reaching the paste prompt in time is not judged either. An attempt that is not
   judged runs again; after three the test skips with the timings. `firstSleep` sets the first attempt's wait before
   submitting, so the next test can push it past the window and prove the retry path. */
async function rearmAttempts(t, firstSleep) {
  const WINDOW = 2500;
  const MARGIN = 150;
  const tries = [];
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (attempt > 1) {
      await connect.cancel().catch(() => {});
      driverSetup();
    }
    connect.setAbandonedSigninMs(WINDOW);
    const term = fakeTerminal();
    term.onCode = () => { term.screen = SCREEN_PASTE; }; // rejected: still parked, pane unchanged
    // What the flow did, timed where it did it: its first read of the paste screen (the original clock is armed on
    // that tick or later), its last read of the pane (proof a tick ran late enough to have seen an unreset expiry),
    // and the session kill that going STUCK sends.
    let firstPaste = 0, lastCapture = 0, killedAt = 0;
    const runner = (file, args) => {
      if (args[0] === 'capture-pane') {
        lastCapture = Date.now();
        if (!firstPaste && term.screen === SCREEN_PASTE) firstPaste = lastCapture;
      }
      // Only a kill after the paste screen was read: start() also kills any leftover session before it launches.
      if (args[0] === 'kill-session' && firstPaste && !killedAt) killedAt = Date.now();
      return term.runner(file, args);
    };
    connect.setRunner(runner);
    connect.setDryRun(false);

    const tStart = Date.now();
    await connect.start();
    try {
      await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
    } catch (e) {
      // A stalled runner gets there late; a flow that never gets there is a real failure. Wait longer to tell them
      // apart: arriving at the paste prompt, or having already sat there past the window (STUCK by the abandoned
      // sign-in expiry, on the paste screen), means a stall, so this attempt says nothing and runs again. Any other
      // outcome, STUCK for another reason included, is the real failure.
      // Only an expiry that came a whole window after the flow first read the paste screen: one sooner than that is
      // a broken clock, not a stall (timed when the flow killed the session, not when this looked).
      const expiredAtPrompt = () => connect.state().phase === connect.PHASE.STUCK && term.screen === SCREEN_PASTE
        && /code was entered/.test(String(connect.state().because || '')) && firstPaste > 0 && killedAt - firstPaste >= WINDOW;
      const late = await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE || expiredAtPrompt(), 10000)
        .then(() => true, () => false);
      if (!late) {
        const st = connect.state();
        throw new Error(`start() never reached the paste prompt: phase ${st.phase}, because ${JSON.stringify(st.because)} (${e.message})`);
      }
      tries.push({ attempt, reachedPrompt: false, after: Date.now() - tStart });
      continue;
    }
    // The original clock is armed on or before the tick that set this phase, so tAwait is no earlier than that arm.
    const tAwait = Date.now();

    // Submitted at about 1500 ms, well inside the original 2500 ms window.
    await new Promise((r) => setTimeout(r, attempt === 1 && firstSleep ? firstSleep : 1500));
    const tSubmit = Date.now();
    const submitted = connect.submitCode('retryCode#111111');
    // Measured from the flow's first read of the paste screen, no later than the original arm, so a slow start()
    // is still judged.
    const inOriginal = firstPaste > 0 && (tSubmit - firstPaste) < WINDOW - MARGIN;
    if (!inOriginal) {
      tries.push({ attempt, submitAfter: tSubmit - tStart, submitAfterPaste: tSubmit - firstPaste, submitted: submitted.ok });
      continue;
    }
    assert.equal(submitted.ok, true, `a code submitted inside the original window was refused (${JSON.stringify(submitted)})`);
    // Read at about 3250 ms since start: past the ORIGINAL window, about 1750 ms into the reset one.
    await new Promise((r) => setTimeout(r, 1750));
    const tRead = Date.now();
    const phase = connect.state().phase;

    const timing = { attempt, submitAfter: tSubmit - tStart, readAfterSubmit: tRead - tSubmit, readAfterAwait: tRead - tAwait, phase };
    timing.lastTickAfterAwait = lastCapture - tAwait;
    tries.push(timing);
    // A not-STUCK read is judged only if a tick read the pane after the original window ended (else a stall over that
    // stretch could hide a missing reset). A STUCK read needs no such tick: STUCK stops the ticks, and is the answer.
    const lateTick = phase === connect.PHASE.STUCK || (lastCapture - tAwait) > WINDOW + MARGIN;
    if ((tRead - tSubmit) >= WINDOW - MARGIN || (tRead - tAwait) <= WINDOW + MARGIN || !lateTick) continue;
    assert.notEqual(phase, connect.PHASE.STUCK,
      `a code submitted before the bound did not re-arm the expiry clock (${JSON.stringify(timing)})`);
    return { judgedOn: attempt, tries };
  }
  // Three slow starts in a row are a slow start(), not a stalled runner: red, not a skip. The skip is only for timing
  // misses after the prompt was reached.
  if (tries.every((x) => x.reachedPrompt === false)) {
    throw new Error(`start() took over 3 s to reach the paste prompt on all three attempts: ${JSON.stringify(tries)}`);
  }
  t.skip(`kosmos#10410: no attempt's timing could tell a reset from none (the runner stalled): ${JSON.stringify(tries)}`);
  return { judgedOn: 0, tries };
}

driverTest('#727 item 4: submitting a code re-arms the expiry, so an engaged retry is not punished', async (t) => {
  /**
   * ⚠️ PROVES THE RESET IS REAL, NOT A NO-OP. submitCode() clears
   * browserWaitSince the instant a code is accepted for typing; the very
   * next tick re-arms the clock from THAT moment. The state is read at a
   * moment where the ORIGINAL (un-reset) window has already expired but the
   * RESET window has not, so a passing assertion is only possible if the
   * reset actually happened, not just "nothing got stuck yet".
   */
  await rearmAttempts(t);
});

driverTest('kosmos#10410: a re-arm attempt that lands too late is run again, not judged', async (t) => {
  // The first attempt waits 2700 ms before submitting, past the 2500 ms window: the flow is STUCK and the code is
  // refused, which says nothing about the reset. The helper must run again and judge a later attempt: judgedOn >= 2
  // is what proves the retry path (red if the late attempt were judged, or if firstSleep stopped reaching it, since
  // a 1500 ms first attempt is then the judged one).
  const r = await rearmAttempts(t, 2700);
  if (!r.judgedOn) return; // skipped: this runner stalled on every attempt
  if (r.tries[0].reachedPrompt === false) return; // the first attempt stalled before its late submit: nothing to check
  assert.ok(r.judgedOn >= 2, `the late first attempt was judged (${JSON.stringify(r.tries)})`);
});

driverTest('#727 item 4: the expiry message is honest about a code that WAS tried and rejected', async () => {
  /**
   * "no code was entered" would overstate a flow that had real engagement
   * earlier -- a code was typed, it was rejected, and then the person gave
   * up rather than trying again. `owner.codeTyped` (the same flag the
   * rejection-message logic already uses) distinguishes this from a flow
   * where literally nothing was ever submitted.
   */
  connect.setAbandonedSigninMs(500);
  const term = fakeTerminal();
  term.onCode = () => { term.screen = SCREEN_PASTE; }; // rejected: still parked, pane unchanged
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
  assert.equal(connect.submitCode('onlyCode#111111').ok, true);
  // No further code is ever submitted -- let the (reset) clock run out.

  await until(() => connect.state().phase === connect.PHASE.STUCK, 3000);
  assert.match(connect.state().because, /did not work/,
    `expected a message honest about the earlier rejected code, got: ${connect.state().because}`);
  assert.doesNotMatch(connect.state().because, /^no code was entered/,
    'overstated "no code was entered" when a code actually was, and was rejected');
});

driverTest('#727 item 4: a person genuinely still there, well within the bound, is not disturbed', async () => {
  /**
   * The regression guard for this file's own pre-existing rule: the paste
   * prompt and the browser wait legitimately sit unchanged for as long as a
   * person dawdles, for any duration that is actually plausible.
   */
  connect.setAbandonedSigninMs(60 * 1000);
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(connect.state().phase, connect.PHASE.SIGNIN_AWAITING_CODE,
    'a flow well within the abandoned-signin bound was disturbed');
});

driverTest('#727 item 4: the abandonment clock survives the real-world browser-open -> awaiting-code transition, not restarted', async () => {
  /**
   * ⚠️ THE ACTUAL PATH #727/#897 LIVED IN: a person sees the browser-open
   * spinner first, and the paste-code fallback appears once the CLI prints
   * it -- with no keypress in between. `browserWaitSince` is set ONCE (the
   * `if (!owner.browserWaitSince)` guard, not a per-kind timestamp) and
   * must NOT restart when the screen advances from browser-open to
   * awaiting-code. The math below only lets the CORRECT (un-restarted)
   * behavior pass: by the time this test asserts STUCK, a clock that
   * restarted at the transition would still have most of its own fresh
   * 2000ms budget left and this would time out instead. Scaled up (rather
   * than kept at the suite's usual 200-500ms) so there is real headroom on
   * both sides against machine jitter -- a fresh review flagged the
   * original tighter version as flake-prone under load, and the fix is
   * more absolute margin, not a wider poll window (a wider window alone
   * would let the restarted-clock case pass too, defeating the point).
   */
  /* kosmos#10737: the ONE thing a busy runner can break here is the margin between the 60% spent at browser-open and
     the budget's end (800 ms at 2000). Measured: holding browser-open 2100 ms instead of 1200 (a stall of 900 ms)
     gives exactly the CI red: the clock runs out before the test sees the pasted screen, the phase is already STUCK
     ("expired"), and the wait for awaiting-code times out after 3 s, in 5.2 s in all (CI: 6.1 s). That is the
     harness missing its window, not the engine (an un-restarted clock expiring is the behaviour under test). So, as
     the .part test above does (kosmos#5727), a missed window is tried again with the budget doubled, every interval
     scaled with it, and only an expiry that is not "expired", or a window missed at every budget, is a failure.
     What stays discriminating: after the transition a correct clock has 40% of the budget left and the final wait
     allows 70%, while a clock that restarted needs a fresh 100%, so it still times out at every budget. */
  const BUDGETS = [2000, 4000, 8000];
  let missed = null;
  for (const budget of BUDGETS) {
    connect.setAbandonedSigninMs(budget);
    const term = {
      screen: SCREEN_THEME,
      killed: 0,
      runner(file, args) {
        const cmd = args[0];
        if (cmd === 'kill-session') { term.killed += 1; return { ok: true, stdout: '' }; }
        if (cmd === 'capture-pane') return { ok: true, stdout: term.screen };
        if (cmd === 'send-keys') {
          if (term.screen === SCREEN_THEME) term.screen = SCREEN_LOGIN_METHOD;
          else if (term.screen === SCREEN_LOGIN_METHOD) term.screen = SCREEN_SPINNER;
          return { ok: true, stdout: '' };
        }
        return { ok: true, stdout: '' };
      },
    };
    connect.setRunner(term.runner);
    connect.setDryRun(false);

    const t0 = Date.now();
    const seen = connectSeen(t0);
    await connect.start();
    await until(() => connect.state().phase === connect.PHASE.SIGNIN_BROWSER_OPEN, undefined, seen);

    // Spend 60% of the budget at browser-open, THEN the pane advances on its own (no code, no send-keys -- just the
    // CLI's own next line).
    await new Promise((r) => setTimeout(r, budget * 0.6));
    term.screen = SCREEN_PASTE;
    await until(() => [connect.PHASE.SIGNIN_AWAITING_CODE, connect.PHASE.STUCK].includes(connect.state().phase), undefined, seen);
    if (connect.state().phase === connect.PHASE.STUCK) {
      // Only the expiry itself counts as a missed window; any other way to STUCK is a real failure.
      assert.match(connect.state().because, /expired/, 'STUCK before awaiting-code, and not by the expiry: ' + seen());
      // A real expiry cannot come before the whole budget has passed since t0 (the clock starts after t0), so an engine
      // that expires early fails here instead of being retried as a slow runner.
      assert.ok(Date.now() - t0 >= budget, 'expired before its budget of ' + budget + ' ms: ' + seen());
      missed = 'budget ' + budget + ' ms: ' + seen();
      await connect.cancel().catch(() => {});
      connect.resetForTests();
      subscription.resetCache();
      continue;
    }

    // 40% of the budget remains. A correct (un-restarted) clock reaches STUCK inside this 70% window; a clock that
    // restarted at the transition would need its own fresh 100% and would still be at awaiting-code when it ends.
    await until(() => connect.state().phase === connect.PHASE.STUCK, budget * 0.7, seen);
    assert.match(connect.state().because, /expired/, 'expected an honest expiry sentence');
    missed = null;
    break;
  }
  assert.equal(missed, null, 'the runner was too slow to see awaiting-code before the clock ran out at every budget (' + BUDGETS.join(', ') + ' ms); the last: ' + missed);
});

driverTest('#727 item 4: a cancel mid-countdown leaves no late STUCK behind', async () => {
  /**
   * ⚠️ MAKES EXPLICIT WHAT A THIRD REVIEW TRACED BY HAND: cancel() nulls
   * `driver` and clears the tick interval synchronously before its first
   * await, and both tickBody's early return and becomeStuck's ownership
   * guard are identity-checked (`driver !== owner`), not existence-checked
   * -- so a tick already in flight when cancel lands cannot reach the
   * expiry logic, and becomeStuck refuses to write STUCK for a driver
   * that's already been nulled. This test proves it for the abandonment
   * path specifically: cancel lands with time still left on the clock, and
   * the record stays a clean IDLE, never a late STUCK arriving after the
   * person already walked away cleanly.
   */
  connect.setAbandonedSigninMs(300);
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);

  // Cancel with plenty of the 300ms window still remaining.
  await new Promise((r) => setTimeout(r, 60));
  await connect.cancel();
  assert.equal(connect.state().phase, connect.PHASE.IDLE, 'cancel did not clear the flow');

  // Wait past where the abandonment bound would have expired, and confirm
  // no late STUCK ever lands -- there is no owning driver left to write one.
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(connect.state().phase, connect.PHASE.IDLE,
    'a cancelled flow was declared STUCK after the person already walked away');
});

test('a secure fetch never follows a redirect down to plain http', () => {
  /**
   * The manifest carries the checksum everything is verified against; an
   * https→http hop would make "verified" mean "verified against whatever a
   * network attacker wrote". The rule is a pure function so it is testable
   * without standing up a TLS server; both fetchers route through it.
   */
  assert.equal(connect.redirectDowngrades('https://downloads.claude.ai/x', 'http://evil.example/x'), true);
  assert.equal(connect.redirectDowngrades('https://downloads.claude.ai/x', '//evil.example/x'), false,
    'a scheme-relative redirect from https stays https and is fine');
  assert.equal(connect.redirectDowngrades('https://downloads.claude.ai/x', 'https://cdn.claude.ai/x'), false);
  assert.equal(connect.redirectDowngrades('http://127.0.0.1:4000/x', 'http://127.0.0.1:4000/y'), false,
    'a test fixture served over http may redirect within http');
  assert.equal(connect.redirectDowngrades('https://downloads.claude.ai/x', '::junk::'), false,
    'garbage without a scheme resolves RELATIVE to the https base (it will just 404) -- '
    + 'measured: new URL treats it as a path, so it is not a downgrade');
  assert.equal(connect.redirectDowngrades('https://downloads.claude.ai/x', 'http://['), true,
    'a target that cannot parse at all is refused, not followed');

  // ⚠️ CONTROL that the rule is actually WIRED into the fetchers, not just
  // exported: both call sites reference it by name.
  const src = fs.readFileSync(nodePath.join(__dirname, 'connect.js'), 'utf8');
  const wired = (src.match(/redirectDowngrades\(/g) || []).length;
  assert.ok(wired >= 3, `redirectDowngrades is defined but wired into ${wired - 1} call sites`);
});

driverTest('every tmux target is pinned exact, so a near-name agent can never be hit', async () => {
  /**
   * ⚠️ tmux resolves `-t` by PREFIX when no exact session matches. After our
   * session dies, an unpinned kill/capture/send aimed at `kosmos-connect`
   * could land on an agent somebody named `kosmos-connect2` -- typing keys
   * into a Claude running with permissions bypassed. `=` makes the target
   * exact-or-nothing.
   */
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
  connect.submitCode('abCD1234#efGH5678');
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 5000);

  // Recorded from the seam: every -t across the whole flow, including kills.
  // ⚠️ Two exact-match spellings, both required (measured on tmux 3.6a):
  // session commands take `=name`; pane commands REFUSE it and need `=name:`
  // -- the bare form on capture/send shipped once and the live check caught
  // every capture failing while Claude sat there running.
  const targets = term.all.filter((a) => a.includes('-t'))
    .map((a) => [a[0], a[a.indexOf('-t') + 1]]);
  assert.ok(targets.length >= 5, `expected a flow's worth of targeted commands, saw ${targets.length}`);
  for (const [cmd, t] of targets) {
    if (cmd === 'kill-session') {
      assert.equal(t, '=' + connect.SESSION, `an unpinned session target went out: ${cmd} ${t}`);
    } else {
      assert.equal(t, '=' + connect.SESSION + ':', `a pane command without the colon form went out: ${cmd} ${t}`);
    }
  }
  // And session CREATION uses the bare name (a -s arg is a name, not a target).
  const made = term.all.find((a) => a[0] === 'new-session');
  assert.equal(made[made.indexOf('-s') + 1], connect.SESSION);
});

test('the connect session name is reserved: no agent can be created with it', () => {
  const create = require('./create');
  assert.match(String(create.nameProblem('kosmos-connect')), /reserved/,
    'create accepts the sign-in session name, so an agent and the driver would share a pane');
  // Control: a NEAR name stays allowed -- exact-match pins make it safe, and
  // over-reserving would refuse names people legitimately want.
  assert.equal(create.nameProblem('kosmos-connect2'), null);
});

driverTest('a stale failure cannot tear down the fresh flow that replaced it', async () => {
  /**
   * ⚠️ THE REPLACED CASE, which `!driver` cannot see: flow A parks on a
   * capture, cancel runs, flow B starts, and THEN A's aborted capture fails.
   * Existence says "a driver is there"; only identity knows it is not A's.
   */
  const term = fakeTerminal();
  let releaseA = null;
  let captures = 0;
  const gate = new Promise((r) => { releaseA = r; });
  const baseRunner = term.runner.bind(term);
  connect.setRunner((file, args) => {
    if (args[0] === 'capture-pane') {
      captures += 1;
      if (captures === 1) return gate.then(() => ({ ok: false, stdout: '', stderr: 'no server running' }));
    }
    return baseRunner(file, args);
  });
  connect.setDryRun(false);

  await connect.start();                       // flow A; its first capture parks
  await new Promise((r) => setTimeout(r, 40));
  await connect.cancel();
  await connect.start();                       // flow B, healthy
  await until(() => {
    const p = connect.state().phase;
    return p !== connect.PHASE.IDLE && p !== connect.PHASE.STUCK;
  });
  releaseA();                                  // A's aborted capture now fails
  await new Promise((r) => setTimeout(r, 120));
  const st = connect.state();
  assert.notEqual(st.phase, connect.PHASE.STUCK,
    'flow A\'s corpse wrote STUCK over flow B: ' + JSON.stringify(st));
});

driverTest('a recognised screen that never advances becomes stuck, not eternal progress', async () => {
  /**
   * ⚠️ THE THIRD HANG SHAPE: unknown screens and blank panes had bounds, but
   * a theme screen we pressed Enter on that keeps sitting there had none --
   * "Getting the sign-in ready" forever over a wedged CLI. Bound derived
   * from the same grace knob the others use (6x).
   */
  const term = fakeTerminal();
  const advance = term.runner.bind(term);
  connect.setRunner((file, args) => {
    const r = advance(file, args);
    term.screen = SCREEN_THEME;   // whatever was pressed, the CLI never moves
    return r;
  });
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.STUCK, 15000);
  assert.match(connect.state().because, /not moving past/,
    'the wedge went stuck for the wrong reason: ' + connect.state().because);
});

driverTest('a pane that stays blank forever becomes stuck, not eternal progress', async () => {
  /**
   * ⚠️ The never-drawing screen used to get ETERNITY while the unrecognised
   * screen got 10 seconds -- "Getting the sign-in ready" painted forever over
   * a hung Claude. The blank grace is 4.5x the unknown grace (45s real),
   * shrunk here through the same knob the unknown grace tests use.
   */
  const term = fakeTerminal();
  term.screen = '';
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  // Well inside the grace: a briefly blank pane is NOT a failure.
  await new Promise((r) => setTimeout(r, 300));
  assert.notEqual(connect.state().phase, connect.PHASE.STUCK,
    'a briefly blank pane was treated as a failure');

  await until(() => connect.state().phase === connect.PHASE.STUCK, 15000);
  assert.match(connect.state().because, /never drew/,
    'the blank hang went stuck for the wrong reason: ' + connect.state().because);
});

test('a version answer that tries to steer the file path is refused', async (t) => {
  const server = http.createServer((req, res) => {
    const body = Buffer.from('9.9.9/../../escape');
    res.writeHead(200, { 'content-length': body.length });
    res.end(body);
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => server.close());
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });
  await assert.rejects(() => connect.download(), /did not answer with a version/,
    'a path-traversal version string was accepted into the download path');
});

driverTest('a partial redraw cannot walk the phase backwards from the paste prompt', async () => {
  /**
   * ⚠️ The paste screen contains the "Use the url below" line too, so a
   * capture landing mid-repaint (prompt line not yet drawn) classifies as
   * browser-open. The unguarded version regressed the phase -- rebuilding
   * the panel under the person's typing, and (worse) bypassing the one arm
   * that resets the typed-code guard, so a later code was accepted but never
   * typed: a livelock only Cancel escaped.
   */
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);

  // The mid-repaint frame: browser-open text, no paste prompt.
  term.screen = SCREEN_SPINNER;
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(connect.state().phase, connect.PHASE.SIGNIN_AWAITING_CODE,
    'a partial redraw regressed the phase from the paste prompt');

  // The full screen returns, and a code still works end to end.
  term.screen = SCREEN_PASTE;
  const put = connect.submitCode('abCD1234#efGH5678');
  assert.equal(put.ok, true, put.because);
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 5000);
});

driverTest('a persistently failing capture earns "window closed"; a blip does not', async () => {
  /**
   * ⚠️ `!cap.ok` also covers a spawn failure on a loaded machine and the
   * exec timeout -- declaring "the sign-in window closed" off ONE transient
   * error was a settled sentence about a state nobody verified. A session
   * that is truly gone keeps failing; the short run of failures earns the
   * sentence honestly. Both halves pinned here.
   */
  const term = fakeTerminal();
  let failCaptures = false;
  const base = term.runner.bind(term);
  connect.setRunner((file, args) => {
    if (args[0] === 'capture-pane' && failCaptures) {
      return { ok: false, stdout: '', stderr: "can't find pane: =kosmos-connect:" };
    }
    return base(file, args);
  });
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);

  // One blip's worth of failures must NOT close the flow.
  failCaptures = true;
  await new Promise((r) => setTimeout(r, 120));
  assert.notEqual(connect.state().phase, connect.PHASE.STUCK,
    'a transient capture failure was declared a closed window');

  // Persistent failure earns the sentence (threshold ~3s wall-clock).
  await until(() => connect.state().phase === connect.PHASE.STUCK, 15000);
  assert.match(connect.state().because, /sign-in closed before/,
    'persistent capture failure went stuck for the wrong reason: ' + connect.state().because);
});

// #1922 + #2645 END-TO-END: `claude auth login` writes the credential and then EXITS,
// which closes the pane. If the "Login successful" screen fell between ticks, the driver
// used to report "the sign-in window closed" over a login that actually completed (Josh's
// reauth-completes-but-not-seen). The capture-fail path must re-check LIVE and report
// CONNECTED when the login landed. Start from a present-but-dead credential so #2645
// launches the real login, then the login lands (live -> signed-in) and the pane closes.
driverTest('#1922: a capture failure AFTER the login landed reports connected, not "window closed"', async () => {
  const term = fakeTerminal();
  let failCaptures = false;
  const base = term.runner.bind(term);
  connect.setRunner((file, args) => {
    if (args[0] === 'capture-pane' && failCaptures) {
      return { ok: false, stdout: '', stderr: "can't find pane: =kosmos-connect:" };
    }
    return base(file, args);
  });
  connect.setDryRun(false);
  // Present-but-dead at start (file CONNECTED, live signed-out) so #2645 launches the
  // real login; `loggedIn` flips to true when the login lands mid-flow.
  writeClaudeConfig(CONNECTED_CONFIG);
  let loggedIn = false;
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn }), err: null }));
  try {
    await connect.start();
    await until(() => String(connect.state().phase).startsWith('signin'), 5000);
    // The login lands (claude wrote the token) and its process exits, closing the pane.
    loggedIn = true;
    failCaptures = true;
    await until(() => connect.state().phase === connect.PHASE.CONNECTED, 15000);
    assert.equal(connect.state().phase, connect.PHASE.CONNECTED,
      'a session that closed AFTER the login landed must report connected, not "window closed": '
      + connect.state().because);
  } finally { subscription.setRunner(null); }
});

// #1922 + #1937 BLOCKER guard: a RE-AUTH of a STILL-LIVE credential reads checkLive
// CONNECTED off the OLD credential from the first tick. If its pane dies before the NEW
// login completes (sawLoginDone never set, deadCredential false), the capture-fail rescue
// must NOT finish it off the old credential -- that would report a success the new login
// never earned. It must go STUCK instead. (Present-but-dead first-run, by contrast, DOES
// finish via the deadCredential clause -- covered by the test above.)
driverTest('#1922: a re-auth on a still-live credential does NOT finish on a capture failure (no false connected)', async () => {
  const term = fakeTerminal();
  let failCaptures = false;
  const base = term.runner.bind(term);
  connect.setRunner((file, args) => {
    if (args[0] === 'capture-pane' && failCaptures) {
      return { ok: false, stdout: '', stderr: "can't find pane: =kosmos-connect:" };
    }
    return base(file, args);
  });
  connect.setDryRun(false);
  writeClaudeConfig(CONNECTED_CONFIG);
  // Credential is LIVE the whole time (reauth of a working account).
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  try {
    await connect.start({ reauth: true });
    await until(() => String(connect.state().phase).startsWith('signin'), 5000);
    // The pane dies before the NEW login completes; sawLoginDone was never set.
    failCaptures = true;
    await until(() => connect.state().phase === connect.PHASE.STUCK, 15000);
    assert.equal(connect.state().phase, connect.PHASE.STUCK,
      'a reauth-on-live whose pane died pre-login-done must NOT report connected off the old '
      + 'credential: ' + connect.state().because);
    assert.match(connect.state().because, /sign-in closed before/);
  } finally { subscription.setRunner(null); }
});

// #3326: sign-up now ALWAYS forces a fresh login (Josh, 2026-09-24), so the still-live case
// above is the common path, and going STUCK there is the 0.6.84 strand. The proof that the new
// login landed when the "Login successful" screen was missed and the pane died: the credential's
// refreshTokenExpiresAt moved past a baseline read before the launch (expiryMoved). The reader
// must be asked about the SAME CLAUDE_CONFIG_DIR the launch used, read here from the recorded
// tmux argv (not recomputed), in both the set arm and the unset (production default) arm.
function launchCcdFrom(all) {
  const made = all.find((a) => a[0] === 'new-session');
  if (!made) return { found: false };
  const set = made.find((x) => typeof x === 'string' && x.startsWith('CLAUDE_CONFIG_DIR='));
  if (set) return { found: true, ccd: set.slice('CLAUDE_CONFIG_DIR='.length) };
  const u = made.indexOf('-u');
  if (u !== -1 && made[u + 1] === 'CLAUDE_CONFIG_DIR') return { found: true, ccd: undefined };
  return { found: false };
}

function reauthOnLiveWithExpiry({ baseline = 1790000000000, afterLogin, unsetDir = false, expectReads }) {
  return async () => {
    const term = fakeTerminal();
    let failCaptures = false;
    const base = term.runner.bind(term);
    connect.setRunner((file, args) => {
      if (args[0] === 'capture-pane' && failCaptures) {
        return { ok: false, stdout: '', stderr: "can't find pane: =kosmos-connect:" };
      }
      return base(file, args);
    });
    connect.setDryRun(false);
    writeClaudeConfig(CONNECTED_CONFIG);
    subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
    let expiry = baseline;
    const asked = [];
    connect.setRefreshExpiryReader((ccd) => { asked.push(ccd); return expiry; });
    const savedDir = process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR;
    const realWarn = console.warn;
    if (unsetDir) {
      delete process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR;
      // The DIR-without-CONFIG mismatch warning is expected in this arm (see the #1922 test).
      console.warn = (...a) => { if (!a.join(' ').includes('AGENT_WORKFORCE_CLAUDE_CONFIG is set without')) realWarn.apply(console, a); };
    }
    try {
      await connect.start({ reauth: true });
      await until(() => String(connect.state().phase).startsWith('signin'), 5000);
      expiry = afterLogin(baseline);   // the login writes the credential (or does not)...
      failCaptures = true;             // ...and exits, closing the pane before login-done is seen
      await until(() => connect.state().phase === connect.PHASE.CONNECTED
        || connect.state().phase === connect.PHASE.STUCK, 15000);
      const launch = launchCcdFrom(term.all);
      assert.ok(launch.found, 'the launch argv did not show how CLAUDE_CONFIG_DIR was set: ' + JSON.stringify(term.all.find((a) => a[0] === 'new-session')));
      if (unsetDir) assert.equal(launch.ccd, undefined, 'this arm must launch with CLAUDE_CONFIG_DIR unset');
      // A null baseline must disable the proof: only the baseline read happens, none at pane death.
      if (expectReads !== undefined) assert.equal(asked.length, expectReads, `reader asked ${asked.length} times`);
      assert.ok(asked.length >= 1 && asked.every((c) => c === launch.ccd),
        `the expiry reader must read the entry the launch writes (${launch.ccd}); asked ${JSON.stringify(asked)}`);
      return connect.state();
    } finally {
      subscription.setRunner(null); connect.setRefreshExpiryReader(null);
      if (unsetDir) { process.env.AGENT_WORKFORCE_CLAUDE_CONFIG_DIR = savedDir; console.warn = realWarn; }
    }
  };
}

const MOVED = (b) => b + 30 * 86400000;

driverTest('#3326: a forced re-login of a LIVE credential whose pane closed finishes when the refresh expiry moved forward', async () => {
  const st = await reauthOnLiveWithExpiry({ afterLogin: MOVED })();
  assert.equal(st.phase, connect.PHASE.CONNECTED,
    'the new login landed (refreshTokenExpiresAt jumped ~30 days) but the flow did not finish: ' + st.because);
});

driverTest('#3326: the same proof works with CLAUDE_CONFIG_DIR unset (the production default launch)', async () => {
  const st = await reauthOnLiveWithExpiry({ afterLogin: MOVED, unsetDir: true })();
  assert.equal(st.phase, connect.PHASE.CONNECTED, 'unset-arm login did not finish: ' + st.because);
});

driverTest('#3326 CONTROL: an unchanged refresh expiry is not proof, so it still goes STUCK (no false connected)', async () => {
  const st = await reauthOnLiveWithExpiry({ afterLogin: (b) => b })();
  assert.equal(st.phase, connect.PHASE.STUCK,
    'an unchanged credential must not read as a completed login: ' + st.because);
});

driverTest('#3326 FAIL-CLOSED: a baseline read that failed (null) disables the proof, even if a later read succeeds', async () => {
  // null at the start can mean "the read failed", so a later good read of the OLD credential
  // must not look like a new login.
  const st = await reauthOnLiveWithExpiry({ baseline: null, afterLogin: () => 1790000000000, expectReads: 1 })();
  assert.equal(st.phase, connect.PHASE.STUCK,
    'a failed baseline read must fall back to stuck, never connected: ' + st.because);
});

driverTest('#3326: a flow cancelled while its baseline keychain read is in flight launches nothing', async () => {
  const term = fakeTerminal();
  connect.setRunner(term.runner.bind(term));
  connect.setDryRun(false);
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  let release;
  const gate = new Promise((r) => { release = r; });
  let reads = 0;
  connect.setRefreshExpiryReader(async () => { reads += 1; await gate; return 1790000000000; });
  try {
    await connect.start({ reauth: true });
    await until(() => reads === 1, 5000);
    await connect.cancel();
    release();
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(term.made, 0, 'a flow cancelled during the baseline read still opened a sign-in window');
  } finally { subscription.setRunner(null); connect.setRefreshExpiryReader(null); }
});

driverTest('#3326: a present-but-DEAD credential never reads the keychain (deadCredential is already the proof)', async () => {
  const term = fakeTerminal();
  connect.setRunner(term.runner.bind(term));
  connect.setDryRun(false);
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: false }), err: null }));
  let reads = 0;
  connect.setRefreshExpiryReader(() => { reads += 1; return 1790000000000; });
  try {
    await connect.start({ reauth: true });
    await until(() => term.made >= 1, 5000);
    assert.equal(reads, 0, 'a dead credential armed the keychain proof it does not need');
  } finally { subscription.setRunner(null); connect.setRefreshExpiryReader(null); }
});

// #1922 (reauth-on-DEAD, the complement of the still-live test above): a RE-AUTH of a
// credential that is DEAD at flow start (checkLive NONE) is the same dead->live proof case as a
// present-but-dead first-run. start()'s deadCredential detection is gated `!reauth`, so the reauth
// path computes deadCredential in its own block; without that this reauth would false-STICK on a
// capture-fail even though the login landed -- the exact "reauth-completes-but-not-seen" symptom
// the #1922 rescue comment names. checkLive is NONE at start, flips to signed-in when the login
// lands, then the pane dies before "Login successful" is captured: the rescue must finish CONNECTED
// because a dead->live transition is proof only a real login makes.
driverTest('#1922: a re-auth on a DEAD credential DOES finish on a capture failure (dead->live proves the login)', async () => {
  const term = fakeTerminal();
  let failCaptures = false;
  const base = term.runner.bind(term);
  connect.setRunner((file, args) => {
    if (args[0] === 'capture-pane' && failCaptures) {
      return { ok: false, stdout: '', stderr: "can't find pane: =kosmos-connect:" };
    }
    return base(file, args);
  });
  connect.setDryRun(false);
  writeClaudeConfig(CONNECTED_CONFIG);
  // DEAD at reauth start (live signed-out); flips to signed-in when the login lands.
  let loggedIn = false;
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn }), err: null }));
  try {
    await connect.start({ reauth: true });
    await until(() => String(connect.state().phase).startsWith('signin'), 5000);
    // The login lands (dead -> live) and its process exits, closing the pane before the
    // "Login successful" screen is captured.
    loggedIn = true;
    failCaptures = true;
    await until(() => connect.state().phase === connect.PHASE.CONNECTED, 15000);
    assert.equal(connect.state().phase, connect.PHASE.CONNECTED,
      'a reauth of a DEAD credential whose pane died after the login landed must report connected '
      + '(the dead->live transition proves it): ' + connect.state().because);
  } finally { subscription.setRunner(null); }
});

// #1922 + #2645 (the no-binary-at-start dead-credential BLOCKER): the OTHER detection site.
// A machine with NO claude binary yet AND a stranded present-but-dead credential (file CONNECTED,
// live NONE) -- exactly the post-migration state the plan names -- makes start() leave needsLogin
// false (its live check is UNKNOWN with no binary, not NONE), so the dead credential is caught only
// by runFlow's POST-INSTALL re-check. That site must set BOTH needsLogin (launch the real login)
// AND deadCredential (the proof the #1922 capture-fail rescue reads). If it set needsLogin alone, a
// login that lands and whose pane closes before "Login successful" is captured would false-STICK:
// (!needsLogin || sawLoginDone || deadCredential) = (false || false || false). Driven end to end
// through a real (fixture) download+install so the post-install site is genuinely reached.
test('#1922/#2645: a dead credential discovered AFTER an install still finishes a landed login on a capture failure', async (t) => {
  connect.resetForTests();
  clearClaudeConfig();
  subscription.resetCache();
  connect.setTickInterval(15);
  connect.setUnknownGrace(300);
  connect.setAbandonedSigninMs(15 * 60 * 1000);
  const binary = crypto.randomBytes(64 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = await serveRelease(t, { version: '9.9.6', binary, checksum });
  // No binary at start() -> start()'s live check is UNKNOWN (not NONE), so needsLogin stays false
  // and the dead credential must be caught by runFlow's post-install re-check, the site under test.
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = nodePath.join(SANDBOX, 'no-such-claude-postinstall' + BIN_SUFFIX);
  writeClaudeConfig(CONNECTED_CONFIG); // present-but-dead: file says CONNECTED, live says NONE (below)
  const term = fakeTerminal();
  let failCaptures = false;
  const base = term.runner.bind(term);
  connect.setRunner((file, args) => {
    // The installer runs `<downloaded-binary> install`; place a runnable stub at the target bin
    // path so the post-install "is anything runnable there?" verification passes and the flow
    // proceeds to its post-install re-check (the site under test), then return ok.
    if (args[0] === 'install') {
      const bp = process.env.AGENT_WORKFORCE_CLAUDE_BIN;
      fs.writeFileSync(bp, '#!/bin/sh\necho "9.9.6 (Claude Code)"\n');
      fs.chmodSync(bp, 0o755);
      return { ok: true, stdout: '' };
    }
    if (args[0] === 'capture-pane' && failCaptures) {
      return { ok: false, stdout: '', stderr: "can't find pane: =kosmos-connect:" };
    }
    return base(file, args);
  });
  connect.setDryRun(false);
  let loggedIn = false; // DEAD across start()+install; the post-install checkLive must read NONE
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn }), err: null }));
  t.after(async () => {
    await connect.cancel().catch(() => {});
    connect.resetForTests();
    connect.setRunner(null);
    connect.setTickInterval(700);
    connect.setUnknownGrace(10000);
    subscription.setRunner(null);
    delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE;
    delete process.env.AGENT_WORKFORCE_CLAUDE_BIN;
    clearClaudeConfig();
    subscription.resetCache();
  });

  await connect.start();
  // Install + the post-install dead-credential detection, then launchSignin.
  await until(() => String(connect.state().phase).startsWith('signin'), 15000);
  // The login lands (dead -> live) and `claude auth login` exits, closing the pane before capture.
  loggedIn = true;
  failCaptures = true;
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 15000);
  assert.equal(connect.state().phase, connect.PHASE.CONNECTED,
    'a dead credential discovered AFTER the install must set deadCredential so a landed login whose '
    + 'pane closed reports connected, not "window closed": ' + connect.state().because);
});

// #1922 (reauth + NO binary at start): the last reauth arm. A reauth on a box with no claude binary
// yet AND a dead credential: start()'s reauth deadCredential detection is gated `haveBinary` (skipped,
// no binary -> checkLive UNKNOWN), and the finish-capable post-install block is gated
// `!owner.needsLogin` (skipped, reauth has needsLogin true). The SET-ONLY post-install reauth block
// (`!haveBinary && owner.needsLogin`) must catch it: checkLive NONE after the install -> deadCredential.
// Without it a landed reauth login whose pane died before "Login successful" would false-STICK.
test('#1922: a reauth with NO binary at start still finishes a landed login on a capture failure (dead->live post-install)', async (t) => {
  connect.resetForTests();
  clearClaudeConfig();
  subscription.resetCache();
  connect.setTickInterval(15);
  connect.setUnknownGrace(300);
  connect.setAbandonedSigninMs(15 * 60 * 1000);
  const binary = crypto.randomBytes(64 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = await serveRelease(t, { version: '9.9.4', binary, checksum });
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = nodePath.join(SANDBOX, 'no-such-claude-reauth' + BIN_SUFFIX);
  writeClaudeConfig(CONNECTED_CONFIG); // dead: file CONNECTED, live NONE (below) until the login lands
  const term = fakeTerminal();
  let failCaptures = false;
  const base = term.runner.bind(term);
  connect.setRunner((file, args) => {
    if (args[0] === 'install') {
      const bp = process.env.AGENT_WORKFORCE_CLAUDE_BIN;
      fs.writeFileSync(bp, '#!/bin/sh\necho "9.9.4 (Claude Code)"\n');
      fs.chmodSync(bp, 0o755);
      return { ok: true, stdout: '' };
    }
    if (args[0] === 'capture-pane' && failCaptures) {
      return { ok: false, stdout: '', stderr: "can't find pane: =kosmos-connect:" };
    }
    return base(file, args);
  });
  connect.setDryRun(false);
  let loggedIn = false; // DEAD across start()+install; the post-install reauth checkLive must read NONE
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn }), err: null }));
  t.after(async () => {
    await connect.cancel().catch(() => {});
    connect.resetForTests();
    connect.setRunner(null);
    connect.setTickInterval(700);
    connect.setUnknownGrace(10000);
    subscription.setRunner(null);
    delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE;
    delete process.env.AGENT_WORKFORCE_CLAUDE_BIN;
    clearClaudeConfig();
    subscription.resetCache();
  });

  await connect.start({ reauth: true });
  await until(() => String(connect.state().phase).startsWith('signin'), 15000);
  // The reauth login lands (dead -> live) and its process exits, closing the pane before capture.
  loggedIn = true;
  failCaptures = true;
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 15000);
  assert.equal(connect.state().phase, connect.PHASE.CONNECTED,
    'a reauth with no binary at start, whose login landed after the install and whose pane then '
    + 'closed, must report connected via the post-install deadCredential set: ' + connect.state().because);
});

// #1937/#2645 (repl false-success guard): the repl completion arm reads the FILE, which is
// stale-CONNECTED for a present-but-dead credential. `claude auth login` EXITS on success, so a
// "? for shortcuts" REPL appearing in a needsLogin flow is auth-login failing back to a bare
// "Not logged in" REPL while the credential is still dead -- NOT a completed login (sawLoginDone
// never set). Finishing off the stale file would report connected over a dead credential, the
// exact false success this PR kills. The gate must NOT finish here without login evidence.
driverTest('#1937: a needsLogin flow that lands on a REPL without a login-done never false-finishes off the stale file', async () => {
  const term = fakeTerminal();
  let showRepl = false;
  const base = term.runner.bind(term);
  connect.setRunner((file, args) => {
    if (args[0] === 'capture-pane' && showRepl) {
      return { ok: true, stdout: ' > try "help"\n ? for shortcuts' };
    }
    return base(file, args);
  });
  connect.setDryRun(false);
  writeClaudeConfig(CONNECTED_CONFIG);           // file says CONNECTED (present-but-dead)
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: false }), err: null })); // stays DEAD
  try {
    await connect.start();                        // present-but-dead -> needsLogin + deadCredential, launches auth login
    await until(() => String(connect.state().phase).startsWith('signin'), 5000);
    showRepl = true;                              // auth-login errors back to a bare REPL; login never lands
    // The pre-fix code finishes on the first repl tick; the fix must NOT (no sawLoginDone, cred dead).
    await new Promise((r) => setTimeout(r, 600));
    assert.notEqual(connect.state().phase, connect.PHASE.CONNECTED,
      'a needsLogin flow must not report connected off the stale file when a REPL appears without a '
      + 'completed login (dead-credential false success): ' + JSON.stringify(connect.state()));
  } finally { subscription.setRunner(null); }
});

// #1937 CONTROL: a flow with NO login to run (needsLogin false) that lands on a signed-in REPL with
// a readable CONNECTED config STILL finishes -- the repl guard above must not over-reach and break
// the legitimate signed-in-person-runs-bare-claude finish (the non-vacuous positive control).
driverTest('#1937 CONTROL: a non-needsLogin REPL with a readable subscription still finishes connected', async () => {
  const term = fakeTerminal();
  let showRepl = false;
  const base = term.runner.bind(term);
  connect.setRunner((file, args) => {
    if (args[0] === 'capture-pane' && showRepl) {
      return { ok: true, stdout: ' > try "help"\n ? for shortcuts' };
    }
    return base(file, args);
  });
  connect.setDryRun(false);
  // Fresh machine at start (config cleared by driverTest) -> check() NONE -> needsLogin false.
  await connect.start();
  await until(() => String(connect.state().phase).startsWith('signin'), 5000);
  writeClaudeConfig(CONNECTED_CONFIG);            // signed in; config readable + CONNECTED
  showRepl = true;                                // a signed-in person's bare-claude REPL
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 5000);
  assert.equal(connect.state().phase, connect.PHASE.CONNECTED,
    'a non-needsLogin signed-in REPL with a readable config must still finish connected: '
    + connect.state().because);
});

driverTest('a code is refused while nothing is asking for one', async () => {
  const refusedCold = connect.submitCode('abCD1234#efGH5678');
  assert.equal(refusedCold.ok, false);
  assert.match(refusedCold.because, /not running/);

  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  await connect.start();
  // Still on the theme screen: the terminal is not asking for a code.
  const refusedEarly = connect.submitCode('abCD1234#efGH5678');
  assert.equal(refusedEarly.ok, false);
  assert.match(refusedEarly.because, /not asking/);
  assert.equal(refusedEarly.kind, 'state', 'the route needs the refusal KIND to pick 409 vs 400');

  // And the format refusal carries its own kind, at the moment the terminal
  // IS asking -- the case the route maps to 400.
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
  const badFormat = connect.submitCode('nope;`$(x)`');
  assert.equal(badFormat.ok, false);
  assert.equal(badFormat.kind, 'format');
});

driverTest('a screen nobody recognises becomes stuck, with the screen attached', async () => {
  const term = fakeTerminal();
  term.screen = 'A WHOLE NEW ONBOARDING\nnothing here matches any recogniser';
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.STUCK, 5000);
  const st = connect.state();
  assert.match(st.because, /do not recognise/);
  assert.match(st.tail, /WHOLE NEW ONBOARDING/, 'the pane content is not carried, so nobody can see what happened');
  assert.ok(term.killed >= 1, 'the session was left running after getting stuck');
});

driverTest('already connected means connected, without touching anything', async () => {
  writeClaudeConfig(CONNECTED_CONFIG);
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  const st = await connect.start();
  assert.equal(st.phase, connect.PHASE.CONNECTED);
  assert.equal(term.made, 0, 'a sign-in session was opened for somebody already signed in');
});

/**
 * #1560: the local file claiming a paid plan is not evidence the person is
 * signed in, and `start()` used to refuse to run the sign-in on that evidence
 * alone. That is a lockout with no way out from the UI: the one button that
 * would fix it is the one this branch declines to honour.
 *
 * 🛑 THESE TESTS EXIST BECAUSE THE SUITE COULD NOT SEE THE FIX. Measured before
 * writing them: replacing the new `live.state === NONE` branch with `if (false)`
 * left every existing test green, because `claude auth status` cannot run in the
 * sandbox, so `checkLive()` answers UNKNOWN and the new path is never taken.
 * The seam is `subscription.setRunner`.
 */
driverTest('#1560: a connected-looking FILE does not block sign-in when the world says signed out', async () => {
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: false }), err: null }));
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  try {
    const st = await connect.start();
    assert.notEqual(st.phase, connect.PHASE.CONNECTED,
      'the file said connected and the person is signed out: start must run the sign-in, not refuse it');
  } finally { subscription.setRunner(null); }
});

driverTest('#1560 CONTROL: when the world agrees, connected still means connected and nothing is opened', async () => {
  // Without this arm the test above is satisfied by a change that simply never
  // reports connected, which would break every genuinely connected person.
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  try {
    const st = await connect.start();
    assert.equal(st.phase, connect.PHASE.CONNECTED);
    assert.equal(term.made, 0, 'a sign-in session was opened for somebody already signed in');
  } finally { subscription.setRunner(null); }
});

driverTest('#1560 CONTROL: an UNVERIFIABLE live check keeps the old behaviour rather than forcing a sign-in', async () => {
  /**
   * The third state matters. `checkLive` answers UNKNOWN when it cannot reach
   * Claude Code, which is a statement about our instrument and not about the
   * person. Treating that as "signed out" would push a genuinely connected
   * customer into a sign-in every time the probe was flaky, which is this
   * card's own harm arriving from the other side.
   */
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.setRunner(async () => { throw new Error('claude is not reachable'); });
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  try {
    const st = await connect.start();
    assert.equal(st.phase, connect.PHASE.CONNECTED,
      'an unverifiable check must not be read as positive evidence the file is wrong');
  } finally { subscription.setRunner(null); }
});

/**
 * #1937: an EXPLICIT re-auth must run a REAL login, even when the file AND
 * `claude auth status` both say connected.
 *
 * 🛑 THE DANGEROUS ANSWER THIS ARM REJECTS. The tester's state was: the local file
 * names a paid plan (`check()` -> CONNECTED) and `claude auth status` reports
 * `loggedIn: true`. That status is expiry-blind (#874/#1916): it says a login
 * EXISTS, never that it WORKS, so it answers connected for a DEAD credential.
 * With that state and no reauth flag, `start()` takes the already-connected
 * short-circuit and never launches a sign-in -- so the one button that repairs
 * the account (its "Sign in again") does nothing, which is the lockout the card
 * is about. The CONTROL below is exactly that state without the flag, proving the
 * flag is the discriminant: before this fix, THIS arm behaved like the control.
 *
 * 🔑 THE SEAM IS `subscription.setRunner`, the same one #1560's tests use: without
 * a live runner `checkLive()` answers UNKNOWN in the sandbox and the CONNECTED
 * arm is never entered, so replacing the reauth bypass with `if (false)` would
 * leave every OTHER test green. This arm drives the runner to `loggedIn: true` so
 * the short-circuit is live and the bypass is actually exercised.
 */
driverTest('#1937: an EXPLICIT re-auth runs a REAL login even when file + auth-status say connected', async () => {
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  try {
    const st = await connect.start({ reauth: true });
    assert.notEqual(st.phase, connect.PHASE.CONNECTED,
      'an explicit re-auth was answered "already connected" and never ran the sign-in -- the #1937 lockout');
    await until(() => term.all.some((a) => a[0] === 'new-session'), 5000);
    const made = term.all.find((a) => a[0] === 'new-session');
    assert.ok(made, 'the re-auth launched no sign-in session at all, so nothing repairs the credential');
    /* The launch must run a REAL login. `launchSignin` pushes the login
       subcommand LAST, as three bare argv elements (multi-arg, never a quoted
       string -- the tmux 3.6a invariant this file's #1922 arms measure), so the
       final three tokens of the new-session argv are the login command. A bare
       `claude` (the pre-fix launch) would end at the binary and re-read the same
       config that already said CONNECTED. */
    assert.deepEqual(made.slice(-3), ['auth', 'login', '--claudeai'],
      're-auth did not launch `claude auth login --claudeai`; argv was ' + JSON.stringify(made.slice(-6)));
  } finally { subscription.setRunner(null); }
});

/* kosmos#8728: a sign-in started from a remote session gets claude's opener replaced by one that opens nothing, so no
   browser appears on this computer's screen (claude's self-opened link carries a localhost callback, so a press of
   Authorize there would sign in whichever claude.ai account that browser holds). Measured on 11-19 with Claude Code
   2.1.328 on macOS: claude calls the program named in BROWSER, and `open` only when BROWSER is unset. The assignment
   must come BEFORE the claude binary in the `env` argv, or env would pass it to claude as an argument. */
for (const remote of [true, false]) {
  driverTest('#8728: a ' + (remote ? 'remote-started' : 'local (CONTROL)') + ' sign-in ' + (remote ? 'gives claude an opener that opens nothing' : 'leaves claude its own opener'), async () => {
    writeClaudeConfig(CONNECTED_CONFIG);
    subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
    const term = fakeTerminal();
    connect.setRunner(term.runner);
    connect.setDryRun(false);
    try {
      await connect.start({ reauth: true, remoteStarted: remote });
      await until(() => term.all.some((a) => a[0] === 'new-session'), 5000);
      const made = term.all.find((a) => a[0] === 'new-session');
      assert.ok(made, 'no sign-in session was launched');
      const browser = made.filter((a) => /^BROWSER=/.test(String(a)));
      // The page reads this to show the link (no browser opens here) and to word the step as "open the sign-in page".
      assert.equal(connect.state().noOpener, remote, 'state() must say whether this sign-in opens a browser here');
      if (remote) {
        // /usr/bin/true, or /bin/true where only that exists (a Linux without a merged /usr).
        assert.equal(browser.length, 1, 'argv was ' + JSON.stringify(made));
        assert.match(browser[0], /^BROWSER=\/(usr\/)?bin\/true$/);
        const at = made.indexOf(browser[0]);
        assert.ok(at > made.indexOf('env') && at < made.indexOf('auth') - 1,
          'the assignment must sit between env and the claude binary: ' + JSON.stringify(made));
      } else {
        assert.deepEqual(browser, [], 'a local sign-in keeps the computer\'s own browser: ' + JSON.stringify(made));
      }
      assert.deepEqual(made.slice(-3), ['auth', 'login', '--claudeai']);
    } finally { subscription.setRunner(null); }
  });
}

/* kosmos#8728 review 5: the flag belongs to the flow that set it. A remote-started flow, cancelled, then a local start:
   the second flow's state says no and its launch keeps claude's own opener (writeState sets the flag from the owning
   flow on every write, so nothing carried over can say yes). */
driverTest('#8728: a local sign-in after a remote one carries no trace of the remote flag', async () => {
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  try {
    await connect.start({ reauth: true, remoteStarted: true });
    await until(() => term.all.some((a) => a[0] === 'new-session'), 5000);
    assert.equal(connect.state().noOpener, true, 'the remote flow said so');
    await connect.cancel();
    const before = term.all.filter((a) => a[0] === 'new-session').length;
    await connect.start({ reauth: true, remoteStarted: false });
    await until(() => term.all.filter((a) => a[0] === 'new-session').length > before, 5000);
    const second = term.all.filter((a) => a[0] === 'new-session')[before];
    assert.ok(second, 'the local start launched nothing');
    assert.equal(connect.state().noOpener, false, 'the remote flag outlived its flow');
    assert.deepEqual(second.filter((x) => /^BROWSER=/.test(String(x))), [], 'the local launch got the remote opener: ' + JSON.stringify(second));
  } finally { subscription.setRunner(null); }
});

/* kosmos#8741 (was #8728 review 5's "never on Windows"): the Windows host now skips opening the page for a remote
   start, so the flag is set there too. That host's own test (connect.win32signin.test.js) checks nothing opens. */
driverTest('#8741: on Windows a remote start sets noOpener too', async () => {
  connect.setSigninPlatformForTests('win32');
  try {
    await connect.start({ reauth: true, remoteStarted: true });
    assert.equal(connect.state().noOpener, true, 'the Windows remote flow did not say that no browser opens');
  } finally { connect.setSigninPlatformForTests('darwin'); }
});

/* kosmos#8728 review 1: the OTHER launch, a bare first-run claude (no credential, no re-auth: needsLogin false), gets
   the same opener when it was started remotely. Measured 11-19: the onboarding's own browser step honours BROWSER too. */
driverTest('#8728: a remote-started FIRST-RUN sign-in (bare claude, no auth login) gives claude an opener that opens nothing', async () => {
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: false }), err: null }));
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  try {
    await connect.start({ remoteStarted: true });
    await until(() => term.all.some((a) => a[0] === 'new-session'), 5000);
    const made = term.all.find((a) => a[0] === 'new-session');
    assert.ok(made, 'no sign-in session was launched');
    assert.ok(!made.includes('auth'), 'this is the bare launch, not auth login: ' + JSON.stringify(made));
    const at = made.findIndex((x) => /^BROWSER=\/(usr\/)?bin\/true$/.test(String(x)));
    assert.ok(at > made.indexOf('env') && at === made.length - 2, 'the assignment sits right before the claude binary: ' + JSON.stringify(made));
  } finally { subscription.setRunner(null); }
});

/**
 * ⭐ THE CONTROL. Without it the arm above is satisfied by a change that simply
 * stops short-circuiting for EVERYONE -- which would drag every genuinely
 * connected person through a needless sign-in. Same connected state, no reauth
 * flag: the short-circuit must still hold and nothing may open.
 */
driverTest('#1937 CONTROL: WITHOUT the reauth flag, a connected account still short-circuits and opens nothing', async () => {
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  try {
    const st = await connect.start();
    assert.equal(st.phase, connect.PHASE.CONNECTED,
      'a normal start on a connected account must still report connected, not run a sign-in');
    assert.equal(term.made, 0,
      'a sign-in session was opened for somebody already signed in -- the non-reauth path must be byte-identical');
  } finally { subscription.setRunner(null); }
});

/**
 * ⭐ THE SECOND CONTROL, on the LAUNCH rather than the gate. #2645 UPDATED THIS.
 * The login arguments used to be scoped to `owner.reauth`, so a present-but-dead
 * credential (file CONNECTED, live signed-out) launched a bare `claude` -- which
 * drops into the "Not logged in" REPL and wedges (Josh's first-run bug). #2645
 * broadened the scope to `owner.needsLogin` (reauth OR a present-but-dead
 * credential), so this exact scenario NOW appends the login subcommand and opens
 * the browser. The "not unconditional" invariant this originally guarded -- a
 * GENUINELY FRESH machine (no credential) stays bare -- is pinned by the #2645
 * CONTROL in server.connect.test.js (a fresh machine still launches a bare claude).
 */
driverTest('#2645 (was #1937 CONTROL): a present-but-dead credential now appends the login subcommand', async () => {
  // File claims CONNECTED, the world says signed out = a present-but-dead credential.
  // start() falls through the #1560 gate and #2645 makes the launch run a real login.
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: false }), err: null }));
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  try {
    await connect.start();
    await until(() => term.all.some((a) => a[0] === 'new-session'), 5000);
    const made = term.all.find((a) => a[0] === 'new-session');
    assert.ok(made, 'the sign-in launched no session, so this control asserts nothing');
    assert.deepEqual(made.slice(-3), ['auth', 'login', '--claudeai'],
      'a present-but-dead credential must run a real login (#2645) -- a bare claude wedges in the "Not logged in" REPL');
  } finally { subscription.setRunner(null); }
});

/**
 * #1937 END-TO-END: the fix cannot stop at start() + the launch argv. Once the
 * re-auth launches, the driver's tick loop meets the "config outranks screen"
 * guards (browser-open/awaiting-code and the unknown-escalation arm). Both call
 * the FILE-based `subscription.check()`, which is stale-CONNECTED for the tester's
 * account from the first tick -- so before the tick-loop fix the flow finished
 * instantly off the stale file and `killSession()`'d the still-running
 * `claude auth login`, reporting success with nothing repaired. This arm drives
 * the real tick loop and proves the re-auth WAITS for login-done.
 */
driverTest('#1937 END-TO-END: a re-auth waits for login-done, not the stale file, before finishing', async () => {
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  const term = fakeTerminal();
  /* Measurement B: `claude auth login --claudeai` opens straight on the browser
     screen (no theme/login-method chooser). Hold there -- the person has not yet
     finished authenticating -- while the file keeps reading its stale CONNECTED. */
  term.screen = SCREEN_SPINNER;
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  try {
    await connect.start({ reauth: true });
    await until(() => term.all.some((a) => a[0] === 'new-session'), 5000);
    const killsAfterLaunch = term.killed;
    /* Let the tick loop run many times on the browser screen with the stale
       file. Before the fix, the FIRST browser-open tick finished off the file. */
    await new Promise((resolve) => setTimeout(resolve, 15 * 15));
    assert.notEqual(connect.state().phase, connect.PHASE.CONNECTED,
      'the re-auth finished off the STALE file before login-done -- the #1937 blocker, moved into the tick loop');
    assert.equal(term.killed, killsAfterLaunch,
      'the re-auth tore down the running `claude auth login` session before the login completed');
    /* Now the browser auth completes and the CLI prints "Login successful". */
    term.screen = SCREEN_LOGIN_DONE;
    await until(() => connect.state().phase === connect.PHASE.CONNECTED, 5000);
    assert.equal(connect.state().phase, connect.PHASE.CONNECTED,
      'after a genuine login-done the re-auth still did not finish');
  } finally { subscription.setRunner(null); }
});

/**
 * #1937: the SECOND file-outranks-screen arm -- the unknown-escalation path --
 * carries the identical stale-file hazard and its own gate. This arm covers it
 * so a future refactor that drops the `(!owner.needsLogin || owner.sawLoginDone)`
 * condition there reds instead of silently re-opening the blocker. Without the
 * gate, a re-auth that sits on an UNRECOGNISED screen past the unknown grace
 * finishes off the stale-CONNECTED file; with it, and no login-done evidence, it
 * becomes stuck with an honest "we do not recognise" rather than a false success.
 */
driverTest('#1937 CONTROL: an UNRECOGNISED screen with no login-done makes a re-auth stuck, not falsely connected', async () => {
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  const term = fakeTerminal();
  // An unrecognised screen throughout -- the login-done signal never appears.
  term.screen = 'Something entirely new that no version has shown before';
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  try {
    await connect.start({ reauth: true });
    await until(() => term.all.some((a) => a[0] === 'new-session'), 5000);
    // Drive past the unknown grace (UNKNOWN_GRACE / TICK) into the escalation arm.
    await until(() => connect.state().phase === connect.PHASE.STUCK, 5000);
    assert.equal(connect.state().phase, connect.PHASE.STUCK,
      'a re-auth on an unrecognised screen with no login-done finished off the STALE file (unknown-escalation arm) instead of becoming stuck -- #1937, second arm');
    assert.match(connect.state().because, /do not recognise/,
      'the re-auth became stuck for the wrong reason');
  } finally { subscription.setRunner(null); }
});

/**
 * #1937: the THIRD file-outranks-screen arm (the login-done/press-enter/repl
 * switch case). `login-done`/`repl` are genuine login evidence, but `press-enter`
 * is not -- a PRE-login notice screen ("Press Enter to continue" with no "Login
 * successful") carries no login. This arm covers that gap: a re-auth sitting on a
 * pre-login press-enter with the file stale-CONNECTED must NOT finish off it via
 * the settleTicks path, because sawLoginDone was never set. Without the arm-3
 * gate it finishes after ~5 settle ticks -- the same false success as the other
 * two arms.
 */
driverTest('#1937 CONTROL: a re-auth on a PRE-login press-enter screen does NOT finish off the stale file', async () => {
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  const term = fakeTerminal();
  // Classifies as press-enter (NOT login-done: no "Login successful"), so the
  // login-evidence flag owner.sawLoginDone is never set. File stays stale-CONNECTED.
  term.screen = 'A security notice you should read first.\n\n Press Enter to continue';
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  try {
    await connect.start({ reauth: true });
    await until(() => term.all.some((a) => a[0] === 'new-session'), 5000);
    // Run the tick loop well past settleTicks>4. Before the arm-3 gate, the
    // re-auth finished off the stale file after ~5 settle ticks with no login-done.
    await new Promise((resolve) => setTimeout(resolve, 15 * 18));
    assert.notEqual(connect.state().phase, connect.PHASE.CONNECTED,
      'a re-auth finished off the STALE file on a PRE-login press-enter screen (no login-done seen) -- #1937 arm 3');
  } finally { subscription.setRunner(null); }
});

driverTest('cancel stops the flow and reports idle', async () => {
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  await connect.start();
  await until(() => connect.state().phase !== connect.PHASE.IDLE);

  const st = await connect.cancel();
  assert.equal(st.phase, connect.PHASE.IDLE);
  assert.ok(term.killed >= 1, 'cancel did not close the sign-in window');
});

/* ── interruption ────────────────────────────────────────────────────────── */

test('a mid-flight record from a dead process reads as interrupted, not as progress', () => {
  connect.resetForTests();
  const file = connect.STATE_FILE();
  fs.mkdirSync(nodePath.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    phase: connect.PHASE.DOWNLOADING,
    progress: { got: 12345, total: 99999 },
    pid: 999999999,
    updatedAt: new Date().toISOString(),
  }));

  const st = connect.state();
  assert.equal(st.phase, connect.PHASE.INTERRUPTED,
    'a progress bar nobody is moving would have been shown');
  assert.equal(st.before, connect.PHASE.DOWNLOADING);
  fs.rmSync(file, { force: true });
});

driverTest('#248: a flow with its own account directory reads and writes only that account', async () => {
  const flowDir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'connect-dir-'));
  /* THE DIFFERENTIAL THE CONTRACT EXISTS FOR: the global (sandboxed)
     config is CONNECTED, the flow's directory is empty. An unscoped check
     would early-exit this start as already done; the scoped flow must
     walk the whole sign-in instead. */
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.resetCache();

  assert.equal(subscription.check().state, subscription.STATE.CONNECTED,
    'the premise: the global account must read connected or this test proves nothing');
  const term = fakeTerminal();
  /* A login in THIS flow lands in the flow's own directory, exactly the
     side effect a real login under CLAUDE_CONFIG_DIR has. */
  term.onCode = () => {
    fs.writeFileSync(nodePath.join(flowDir, '.claude.json'), JSON.stringify(CONNECTED_CONFIG));
    term.screen = SCREEN_LOGIN_DONE;
  };
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start({ configDir: flowDir });
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE, 5000);
  assert.notEqual(connect.state().phase, connect.PHASE.CONNECTED,
    'the flow early-exited on the GLOBAL account: the scoped check is not scoped');

  /* The launch carries the FLOW's dir, outranking the env seam (which this
     suite sets globally): the CLI must write where the checker reads. */
  const launch = term.all.find((a) => a[0] === 'new-session');
  assert.ok(launch, 'no sign-in session was ever launched');
  assert.ok(launch.some((arg) => arg === `CLAUDE_CONFIG_DIR=${flowDir}`),
    `the launch does not carry the flow dir: ${launch.join(' ')}`);

  /* The record and the view say which account the flow is about. */
  assert.equal(connect.state().configDir, flowDir, 'the view does not name the account directory');

  const put = connect.submitCode('abCD1234#efGH5678');
  assert.equal(put.ok, true, put.because);
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 5000);
  assert.equal(connect.state().configDir, flowDir, 'the terminal verdict lost its account directory');
  fs.rmSync(flowDir, { recursive: true, force: true });
});

driverTest('#248: login-done on screen does not finish the flow until the flow DIR says connected', async () => {
  const flowDir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'connect-hold-'));
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.resetCache();
  const term = fakeTerminal();
  /* THE DISCRIMINATOR: the screen says Login successful while the flow's
     directory still holds nothing. An unscoped finish-line check reads
     the GLOBAL config, sees connected, and declares this flow done with
     the FIRST account's plan before any login landed. The scoped check
     must hold the phase until the flow dir itself says connected. */
  term.onCode = () => { term.screen = SCREEN_LOGIN_DONE; };
  connect.setRunner(term.runner);
  connect.setDryRun(false);

  await connect.start({ configDir: flowDir });
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE, 5000);
  const put = connect.submitCode('abCD1234#efGH5678');
  assert.equal(put.ok, true, put.because);
  /* Give the driver plenty of ticks to be wrong in. */
  await new Promise((r) => setTimeout(r, 400));
  assert.notEqual(connect.state().phase, connect.PHASE.CONNECTED,
    'the finish line read the GLOBAL account: login-done with an empty flow dir was declared connected');

  /* And the moment the flow dir itself says connected, it finishes. */
  fs.writeFileSync(nodePath.join(flowDir, '.claude.json'), JSON.stringify(CONNECTED_CONFIG));
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 5000);
  assert.equal(connect.state().configDir, flowDir);
  fs.rmSync(flowDir, { recursive: true, force: true });
});

driverTest('#248: a plain start still reads the global account and reports no directory', async () => {
  writeClaudeConfig(CONNECTED_CONFIG);
  subscription.resetCache();
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  /* The absent-arg behavior is the contract's other half: byte for byte
     what it was, including the already-connected early exit. */
  const st = await connect.start();
  assert.equal(st.phase, connect.PHASE.CONNECTED);
  assert.equal(st.configDir, null);
});

test('#248: a relative configDir is refused loudly before any state moves', async () => {
  await assert.rejects(() => connect.start({ configDir: 'relative/place' }), /absolute/);
});

// #5419: Linux fetches Anthropic's own linux build, verified against the manifest's checksum, executable, with the
// musl build where the C library is musl. Driven with the `linux` platform seam so it runs on this Mac.
test('#5419 a linux download fetches the linux build (glibc), verified and executable', async (t) => {
  connect.setMuslDetectForTests(() => false);
  connect.setTmuxCheckForTests(() => false);   // not the host's tmux (a Linux runner may have none)
  t.after(() => { connect.setMuslDetectForTests(null); connect.setTmuxCheckForTests(TMUX_PRESENT); });
  const binary = crypto.randomBytes(160 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = await serveRelease(t, { version: '9.9.4', binary, checksum, platform: 'linux' });
  t.after(() => { delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });
  const got = await connect.download(() => {}, undefined, 'linux');
  assert.match(nodePath.basename(got.path), /^claude-9\.9\.4-linux-(x64|arm64)$/, 'not the linux build: ' + got.path);
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(got.path)).digest('hex'), checksum);
  if (!NO_EXEC_BIT) assert.ok(fs.statSync(got.path).mode & 0o100, 'the binary is not executable');
});

test('#5419 the linux key follows the C library: linux-<arch> on glibc, linux-<arch>-musl on musl', () => {
  try {
    connect.setMuslDetectForTests(() => false);
    assert.match(connect.platformKey('linux'), /^linux-(x64|arm64)$/);
    connect.setMuslDetectForTests(() => true);
    assert.match(connect.platformKey('linux'), /^linux-(x64|arm64)-musl$/);
    assert.match(connect.platformKey('darwin'), /^darwin-(x64|arm64)$/, 'CONTROL: the Mac key ignores the musl seam');
  } finally { connect.setMuslDetectForTests(null); }
});

test('#5419: an arch Anthropic does not build keeps its own name on linux, a key no manifest carries', () => {
  try {
    connect.setMuslDetectForTests(() => false);
    assert.equal(connect.platformKey('linux', 'riscv64'), 'linux-riscv64');
    assert.equal(connect.platformKey('linux', 'arm'), 'linux-arm');
    assert.equal(connect.platformKey('linux', 'x64'), 'linux-x64', 'CONTROL: x64 is x64');
    assert.equal(connect.platformKey('linux', 'arm64'), 'linux-arm64', 'CONTROL: arm64 is arm64');
  } finally { connect.setMuslDetectForTests(null); }
});

test('#5419: musl detection, every branch (report with glibc, report without, no report)', () => {
  const none = () => false;
  assert.equal(connect.detectMusl({ platform: 'darwin', report: { header: {} }, exists: () => true }), false, 'off Linux, never musl');
  assert.equal(connect.detectMusl({ platform: 'linux', report: { header: { glibcVersionRuntime: '2.35' } }, exists: () => true }), false, 'glibc named: glibc');
  assert.equal(connect.detectMusl({ platform: 'linux', report: { header: {} }, exists: (f) => f === '/lib/ld-musl-aarch64.so.1' }), true, 'no glibc in the report and musl\'s loader: musl');
  assert.equal(connect.detectMusl({ platform: 'linux', report: { header: {} }, exists: none }), false, 'no glibc field but no musl loader either: glibc, not a guess at musl');
  assert.equal(connect.detectMusl({ platform: 'linux', report: () => { throw new Error('no report'); }, exists: (f) => f === '/lib/ld-musl-x86_64.so.1' }), true, 'no report: musl\'s loader decides');
  assert.equal(connect.detectMusl({ platform: 'linux', report: null, exists: none }), false, 'no report, no musl loader: glibc');
});

test('#5419 a manifest with no build for this linux key refuses before anything is placed', async (t) => {
  connect.setTmuxCheckForTests(() => false);   // not the host's tmux
  t.after(() => { connect.setMuslDetectForTests(null); connect.setTmuxCheckForTests(TMUX_PRESENT); });
  const binary = crypto.randomBytes(64 * 1024);
  const checksum = crypto.createHash('sha256').update(binary).digest('hex');
  connect.setMuslDetectForTests(() => false);
  const base = await serveRelease(t, { version: '9.9.3', binary, checksum, platform: 'linux' });
  connect.setMuslDetectForTests(() => true);
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = base;
  t.after(() => { delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; });
  // the matcher, so only the no-build refusal passes (a bare message argument accepted any throw).
  await assert.rejects(() => connect.download(() => {}, undefined, 'linux'), /no build for this kind of computer \(linux-(x64|arm64)-musl\)/);
});

test('#5419: on Linux the tmux for sign-in is create\'s picker (PATH, then the usual folders), never Homebrew\'s', { skip: NO_LINUX_HOST }, () => {
  // literal expectations, with the picker's PATH and runnable check injected, so a return of the hardcoded
  // Homebrew path fails here (on this Mac the real picker would find /opt/homebrew/bin/tmux and hide it).
  const onPath = '/opt/custom/bin/tmux';
  const runnable = (f) => f === onPath || f === '/usr/bin/tmux';
  assert.equal(connect.tmuxBinPath('linux', { PATH: '/opt/custom/bin' }, runnable), onPath, 'the tmux on PATH comes first');
  assert.equal(connect.tmuxBinPath('linux', { PATH: '/nowhere' }, runnable), '/usr/bin/tmux', 'then /usr/bin, under a minimal PATH');
  assert.equal(connect.tmuxBinPath('linux', { PATH: '/nowhere' }, () => false), 'tmux', 'none found: the bare name');
  assert.equal(connect.tmuxBinPath('linux', { AGENT_WORKFORCE_TMUX_BIN: '/x/tmux', PATH: '/opt/custom/bin' }, (f) => f === '/x/tmux' || runnable(f)), '/x/tmux', 'a runnable launcher pick wins');
  assert.equal(connect.tmuxBinPath('darwin', {}), '/opt/homebrew/bin/tmux', 'CONTROL: the Mac default is unchanged');
  assert.equal(connect.tmuxBinPath('win32', {}, () => false), '/opt/homebrew/bin/tmux', 'the Windows default is unchanged too');
});

test('#5419: with no report, a glibc box that also has musl installed (Debian musl package) is glibc', () => {
  const at = (...files) => (f) => files.includes(f);
  assert.equal(connect.detectMusl({ platform: 'linux', report: null, exists: at('/lib/ld-musl-x86_64.so.1', '/lib64/ld-linux-x86-64.so.2') }), false, 'x64 glibc + musl pkg');
  assert.equal(connect.detectMusl({ platform: 'linux', report: null, exists: at('/lib/ld-musl-aarch64.so.1', '/lib/ld-linux-aarch64.so.1') }), false, 'arm64 glibc + musl pkg');
  assert.equal(connect.detectMusl({ platform: 'linux', report: null, exists: at('/lib/ld-musl-x86_64.so.1', '/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2') }), false, 'multiarch glibc loader');
  assert.equal(connect.detectMusl({ platform: 'linux', report: null, exists: at('/lib/ld-musl-x86_64.so.1') }), true, 'CONTROL: musl loader alone (Alpine) is musl');
});

test('#5419: a readable report naming no glibc is musl even beside a glibc-named loader (Alpine with gcompat)', () => {
  const at = (...files) => (f) => files.includes(f);
  const muslNode = { header: {} };   // Alpine's nodejs: a report with no glibcVersionRuntime
  assert.equal(connect.detectMusl({ platform: 'linux', report: muslNode, exists: at('/lib/ld-musl-aarch64.so.1', '/lib/ld-linux-aarch64.so.1') }), true, 'gcompat vetoed a musl Node');
  assert.equal(connect.detectMusl({ platform: 'linux', report: muslNode, exists: at('/lib/ld-musl-x86_64.so.1', '/lib64/ld-linux-x86-64.so.2') }), true);
  assert.equal(connect.detectMusl({ platform: 'linux', report: { header: { glibcVersionRuntime: '2.39' } }, exists: at('/lib/ld-musl-x86_64.so.1') }), false, 'CONTROL: a report naming glibc is glibc');
});

test('#5419: on a real glibc Linux host the real detection picks the glibc build and asks for no musl libraries', (t) => {
  // Every other key test replaces detection with the seam, and the test servers build their key with platformKey itself,
  // so only this catches a regression that makes a glibc host read as musl. It runs on the Linux lane (ubuntu-latest,
  // glibc); a musl Linux host would need the opposite answer, so it is skipped there.
  if (process.platform !== 'linux') { t.skip('needs a real Linux host (the Linux lane)'); return; }
  if (['/lib/ld-musl-x86_64.so.1', '/lib/ld-musl-aarch64.so.1'].some((f) => fs.existsSync(f)) && !(process.report && process.report.getReport().header.glibcVersionRuntime)) { t.skip('a musl host'); return; }
  connect.setMuslDetectForTests(null);
  connect.setMuslLibsCheckForTests(null);
  try {
    assert.equal(connect.platformKey('linux'), 'linux-' + require('node:os').arch(), 'a glibc host read as musl');
    assert.equal(connect.muslLibsMissing('linux'), false, 'a glibc host was asked for musl libraries');
  } finally {
    connect.setMuslDetectForTests(null);
    connect.setMuslLibsCheckForTests(MUSL_LIBS_PRESENT);
  }
});

test('#5419: the C-library report is read with network handles excluded, and the setting is put back', () => {
  if (!process.report) return;   // a Node built without report support has nothing to read
  const prevGet = process.report.getReport;
  const prevEx = process.report.excludeNetwork;
  let seen = null;
  process.report.getReport = () => { seen = process.report.excludeNetwork; return { header: {} }; };
  try {
    connect.readReportQuietly();
    assert.equal(seen, true, 'the report walked network handles');
    assert.equal(process.report.excludeNetwork, prevEx, 'excludeNetwork was not put back');
  } finally { process.report.getReport = prevGet; }
});

test('#5419: on Linux a missing tmux is caught before a download, not at sign-in', { skip: NO_LINUX_HOST }, () => {
  const none = () => false;
  assert.equal(connect.tmuxMissingOnLinux({ PATH: '/nowhere' }, none), true, 'no tmux anywhere: missing');
  assert.equal(connect.tmuxMissingOnLinux({ AGENT_WORKFORCE_TMUX_BIN: '/k/tmux/bin/tmux', PATH: '/nowhere' }, none), true, 'the launcher named a tmux that is not there (a bundle with no Linux tmux): missing');
  assert.equal(connect.tmuxMissingOnLinux({ PATH: '/nowhere' }, (f) => f === '/usr/bin/tmux'), false, 'CONTROL: /usr/bin/tmux is found');
  assert.equal(connect.tmuxMissingOnLinux({ AGENT_WORKFORCE_TMUX_BIN: '/k/tmux', PATH: '/nowhere' }, (f) => f === '/k/tmux'), false, 'CONTROL: the launcher\'s runnable pick');
});

test('#5419: on Linux a launcher tmux pick that is not there falls through to the real picker', { skip: NO_LINUX_HOST }, () => {
  const runnable = (f) => f === '/usr/bin/tmux';
  const env = { AGENT_WORKFORCE_TMUX_BIN: '/home/u/.local/share/kosmos/tmux/bin/tmux', PATH: '/nowhere' };
  assert.equal(connect.tmuxBinPath('linux', env, runnable), '/usr/bin/tmux', 'a missing bundle path won over an installed tmux');
  assert.equal(connect.tmuxMissingOnLinux(env, runnable), false, 'an installed tmux was reported missing');
  assert.equal(connect.tmuxBinPath('darwin', env, runnable), env.AGENT_WORKFORCE_TMUX_BIN, 'CONTROL: on a Mac the launcher pick is used as before');
});

test('#5419: download refuses a Linux host with no tmux before any request is made', async (t) => {
  let requests = 0;
  const http = require('node:http');
  const server = http.createServer((req, res) => { requests += 1; res.writeHead(404); res.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const prev = process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE;
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;
  connect.setTmuxCheckForTests(() => true);
  t.after(() => {
    connect.setTmuxCheckForTests(TMUX_PRESENT);
    if (prev === undefined) delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; else process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = prev;
    server.close();
  });
  await assert.rejects(() => connect.download(() => {}, undefined, 'linux'), /needs tmux on this computer/);
  assert.equal(requests, 0, 'the download service was asked before the tmux check');
  connect.setTmuxCheckForTests(() => false);
  await assert.rejects(() => connect.download(() => {}, undefined, 'linux'), (e) => !/needs tmux/.test(e.message), 'CONTROL: with tmux present it goes on to the service');
  assert.ok(requests > 0, 'CONTROL: with tmux present the service is asked');
});

test('#5419: download refuses a musl host missing libstdc++/libgcc before any request; present, it goes on', async (t) => {
  let requests = 0;
  const http = require('node:http');
  const server = http.createServer((req, res) => { requests += 1; res.writeHead(404); res.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const prev = process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE;
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;
  connect.setTmuxCheckForTests(() => false);
  connect.setMuslLibsCheckForTests(() => true);
  t.after(() => {
    connect.setMuslLibsCheckForTests(MUSL_LIBS_PRESENT);
    connect.setTmuxCheckForTests(TMUX_PRESENT);
    if (prev === undefined) delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; else process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = prev;
    server.close();
  });
  await assert.rejects(() => connect.download(() => {}, undefined, 'linux'), /needs libstdc\+\+ and libgcc there.*apk add libstdc\+\+ libgcc/);
  assert.equal(requests, 0, 'the download service was asked before the library check');
  connect.setMuslLibsCheckForTests(() => false);
  await assert.rejects(() => connect.download(() => {}, undefined, 'linux'), (e) => !/libstdc/.test(e.message), 'CONTROL: with the libraries it goes on');
  assert.ok(requests > 0, 'CONTROL: with the libraries the service is asked');
});

test('#5419: muslLibsPresent needs both libraries, in any of the usual folders; off Linux nothing is asked', () => {
  const at = (...files) => (p) => files.includes(p);
  if (!NO_LINUX_HOST) {   // kosmos#8378: the /usr/lib spellings are POSIX; the off-Linux half below runs on Windows too
    assert.equal(connect.muslLibsPresent(at('/usr/lib/libstdc++.so.6', '/usr/lib/libgcc_s.so.1')), true);
    assert.equal(connect.muslLibsPresent(at('/usr/lib/libstdc++.so.6', '/lib/libgcc_s.so.1')), true, 'split across folders');
    assert.equal(connect.muslLibsPresent(at('/usr/lib/libstdc++.so.6')), false, 'libgcc_s missing');
    assert.equal(connect.muslLibsPresent(at('/usr/lib/libgcc_s.so.1')), false, 'libstdc++ missing');
    assert.equal(connect.muslLibsPresent(at()), false);
  }
  for (const p of ['darwin', 'win32']) assert.equal(connect.muslLibsMissing(p), false, p + ' is never asked');
  if (process.platform !== 'linux') assert.equal(connect.muslLibsMissing('linux'), false, 'a test host that is not Linux never reads its own folders');
});

test('#5419: the real Linux tmux pick is held between sign-in ticks, and a new launcher value is asked again', () => {
  const create = require('./create');
  const runners = require('./runners');
  const orig = create.linuxTmuxBin;
  const origRunnable = runners.isRunnable;
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  let asked = 0;
  create.linuxTmuxBin = () => { asked += 1; return '/usr/bin/tmux'; };
  // a held pick is re-checked on every hit, so the stubbed path must read as runnable on this machine too
  runners.isRunnable = (f) => (f === '/usr/bin/tmux' ? true : origRunnable(f));
  try {
    connect.resetForTests();   // no held pick from an earlier test, whatever its key
    process.env.AGENT_WORKFORCE_TMUX_BIN = '/nowhere/tmux-a';   // not runnable, so the picker is asked
    connect.tmuxBinPath('linux'); connect.tmuxBinPath('linux'); connect.tmuxBinPath('linux');
    assert.equal(asked, 1, 'the picker walked PATH on every tick');
    process.env.AGENT_WORKFORCE_TMUX_BIN = '/nowhere/tmux-b';
    connect.tmuxBinPath('linux');
    assert.equal(asked, 2, 'a changed launcher value reused the old answer');
  } finally {
    connect.resetForTests();   // and none left for a later test
    create.linuxTmuxBin = orig;
    runners.isRunnable = origRunnable;
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
  }
});

driverTest('#5419: a tmux that goes away after the flow started is caught before sign-in launches a session', async () => {
  // runFlow asks first (tmux present), launchSignin asks again (now gone): only launchSignin's check can go stuck here.
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  connect.setSigninPlatformForTests('linux');
  let asks = 0;
  connect.setTmuxCheckForTests(() => { asks += 1; return asks > 1; });
  try {
    await connect.start();
    await until(() => connect.state().phase === connect.PHASE.STUCK, 5000);
    assert.match(connect.state().because, /needs tmux on this computer to sign Claude in/);
    assert.equal(term.made, 0, 'a sign-in session was launched with no tmux: ' + JSON.stringify(term.all));
  } finally {
    connect.setSigninPlatformForTests('darwin');
    connect.setTmuxCheckForTests(TMUX_PRESENT);
  }
});

test('#5419: a "no tmux found" answer is not held, so a tmux installed after a refusal is found at once', () => {
  const create = require('./create');
  const orig = create.linuxTmuxBin;
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  let found = null;
  create.linuxTmuxBin = () => found;
  try {
    process.env.AGENT_WORKFORCE_TMUX_BIN = '/nowhere/tmux-c';
    assert.equal(connect.tmuxBinPath('linux'), 'tmux', 'CONTROL: nothing found is the bare name');
    found = '/usr/bin/tmux';   // the person installs tmux and tries again within 30 s
    assert.equal(connect.tmuxBinPath('linux'), '/usr/bin/tmux', 'the cached "not found" hid a tmux installed since');
  } finally {
    connect.resetForTests();   // the held /usr/bin/tmux must not reach a later test
    create.linuxTmuxBin = orig;
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
  }
});

driverTest('#5419: with no Claude on a musl host missing its libraries, the headline says so and nothing is downloaded', async (t) => {
  let requests = 0;
  const http = require('node:http');
  const server = http.createServer((req, res) => { requests += 1; res.writeHead(404); res.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const prevBase = process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE;
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = nodePath.join(SANDBOX, 'no-such-claude');   // nothing installed
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  connect.setSigninPlatformForTests('linux');
  connect.setTmuxCheckForTests(() => false);
  connect.setMuslLibsCheckForTests(() => true);
  t.after(() => {
    connect.setSigninPlatformForTests('darwin');
    connect.setTmuxCheckForTests(TMUX_PRESENT);
    connect.setMuslLibsCheckForTests(MUSL_LIBS_PRESENT);
    if (prevBase === undefined) delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; else process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = prevBase;
    server.close();
  });
  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.STUCK, 5000);
  assert.match(connect.state().because, /needs libstdc\+\+ and libgcc there/, 'the cause is not in the headline: ' + connect.state().because);
  assert.equal(requests, 0, 'the download service was asked before the library check');
});

driverTest('#5419: with no Claude and no tmux on Linux, the headline is the tmux sentence and nothing is downloaded', async (t) => {
  let requests = 0;
  const http = require('node:http');
  const server = http.createServer((req, res) => { requests += 1; res.writeHead(404); res.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const prevBase = process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE;
  process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = `http://127.0.0.1:${server.address().port}`;
  process.env.AGENT_WORKFORCE_CLAUDE_BIN = nodePath.join(SANDBOX, 'no-such-claude');   // nothing installed
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  connect.setSigninPlatformForTests('linux');
  connect.setTmuxCheckForTests(() => true);
  t.after(() => {
    connect.setSigninPlatformForTests('darwin');
    connect.setTmuxCheckForTests(TMUX_PRESENT);
    if (prevBase === undefined) delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; else process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = prevBase;
    server.close();
  });
  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.STUCK, 5000);
  assert.match(connect.state().because, /needs tmux on this computer to sign Claude in/, 'the cause is not in the headline: ' + connect.state().because);
  assert.equal(requests, 0, 'the download service was asked before the tmux check');
});

test('#5419: a found tmux pick is held: a second ask within the window does not search again', () => {
  const create = require('./create');
  const runners = require('./runners');
  const origPick = create.linuxTmuxBin;
  const origRunnable = runners.isRunnable;
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  let searches = 0;
  create.linuxTmuxBin = () => { searches += 1; return '/opt/held2/tmux'; };
  runners.isRunnable = (f) => (f === '/opt/held2/tmux' ? true : origRunnable(f));
  try {
    connect.resetForTests();
    process.env.AGENT_WORKFORCE_TMUX_BIN = '/nowhere/tmux-e';
    assert.equal(connect.tmuxBinPath('linux'), '/opt/held2/tmux');
    assert.equal(connect.tmuxBinPath('linux'), '/opt/held2/tmux');
    assert.equal(searches, 1, 'the found pick was not held: create.linuxTmuxBin ran ' + searches + ' times');
    process.env.AGENT_WORKFORCE_TMUX_BIN = '/nowhere/tmux-f';   // a different launcher value is a different key
    connect.tmuxBinPath('linux');
    assert.equal(searches, 2, 'CONTROL: a new launcher value searches again');
  } finally {
    create.linuxTmuxBin = origPick; runners.isRunnable = origRunnable;
    connect.resetForTests();
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
  }
});

test('#5419: a held tmux pick that has since gone away is not handed back', () => {
  const create = require('./create');
  const runners = require('./runners');
  const origPick = create.linuxTmuxBin;
  const origRunnable = runners.isRunnable;
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  let present = true;
  create.linuxTmuxBin = () => (present ? '/opt/held/tmux' : null);
  runners.isRunnable = (f) => (f === '/opt/held/tmux' ? present : origRunnable(f));
  try {
    connect.resetForTests();   // no held pick from an earlier test, whatever its key
    process.env.AGENT_WORKFORCE_TMUX_BIN = '/nowhere/tmux-d';
    assert.equal(connect.tmuxBinPath('linux'), '/opt/held/tmux', 'CONTROL: found and held');
    present = false;   // tmux removed within 30 s
    assert.equal(connect.tmuxBinPath('linux'), 'tmux', 'a tmux that is gone was handed back from the cache');
  } finally {
    connect.resetForTests();   // and none left for a later test
    create.linuxTmuxBin = origPick; runners.isRunnable = origRunnable;
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
  }
});

driverTest('#5419: with Claude installed and no tmux at the start, the flow stops at once with the tmux sentence', async () => {
  // Decided: every Kosmos agent runs in tmux, so a signed-in person reinstalling Claude without tmux is told now, plainly.
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  connect.setSigninPlatformForTests('linux');
  connect.setTmuxCheckForTests(() => true);
  try {
    await connect.start();
    await until(() => connect.state().phase === connect.PHASE.STUCK, 5000);
    assert.match(connect.state().because, /needs tmux on this computer to sign Claude in/);
    assert.equal(term.made, 0, 'a sign-in session was launched with no tmux');
  } finally {
    connect.setSigninPlatformForTests('darwin');
    connect.setTmuxCheckForTests(TMUX_PRESENT);
  }
});

driverTest('#5419: with Claude installed, a musl host missing its libraries still signs in (they matter to a download only)', async () => {
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  connect.setSigninPlatformForTests('linux');
  connect.setTmuxCheckForTests(() => false);
  connect.setMuslLibsCheckForTests(() => true);
  try {
    await connect.start();
    await until(() => term.made > 0 || connect.state().phase === connect.PHASE.STUCK, 5000);
    assert.doesNotMatch(String(connect.state().because || ''), /libstdc/, 'an installed Claude was refused over download-only libraries');
    assert.ok(term.made > 0, 'CONTROL: the flow reached sign-in: ' + JSON.stringify(connect.state()));
  } finally {
    connect.setSigninPlatformForTests('darwin');
    connect.setTmuxCheckForTests(TMUX_PRESENT);
    connect.setMuslLibsCheckForTests(MUSL_LIBS_PRESENT);
  }
});

test('#5419: the real (unseamed) no-tmux check: true on a Linux host with no tmux, false off Linux', (t) => {
  const create = require('./create');
  const runners = require('./runners');
  const origPick = create.linuxTmuxBin;
  const origRunnable = runners.isRunnable;
  const saved = process.env.AGENT_WORKFORCE_TMUX_BIN;
  connect.setTmuxCheckForTests(null);   // the production branch, not the seam
  t.after(() => {
    connect.setTmuxCheckForTests(TMUX_PRESENT);
    create.linuxTmuxBin = origPick; runners.isRunnable = origRunnable;
    if (saved === undefined) delete process.env.AGENT_WORKFORCE_TMUX_BIN; else process.env.AGENT_WORKFORCE_TMUX_BIN = saved;
  });
  if (process.platform !== 'linux') {
    // Off Linux the real branch must never refuse (a Mac or Windows board is not asked about Linux tmux).
    assert.equal(connect.tmuxMissingForSignin('linux'), false, 'a non-Linux host was refused for Linux tmux');
    assert.equal(connect.tmuxMissingForSignin(process.platform), false);
    return;
  }
  // On the Linux lane: no launcher pick that runs, and a picker that finds nothing, so the real answer is "missing".
  process.env.AGENT_WORKFORCE_TMUX_BIN = '/nowhere/tmux-real';
  create.linuxTmuxBin = () => null;
  runners.isRunnable = (f) => (f === '/nowhere/tmux-real' ? false : origRunnable(f));
  assert.equal(connect.tmuxMissingForSignin('linux'), true, 'the wired check said tmux is there when nothing runs');
  create.linuxTmuxBin = () => '/usr/bin/tmux';
  runners.isRunnable = (f) => (f === '/usr/bin/tmux' ? true : f === '/nowhere/tmux-real' ? false : origRunnable(f));
  assert.equal(connect.tmuxMissingForSignin('linux'), false, 'CONTROL: a found tmux is not missing');
});

/* kosmos#9604: the board runs as launchd Interactive, and a detached child keeps that class. The sign-in's tmux
   server must therefore be its own, never the shared one the agents' sessions join. Each of the four kinds of call
   (start, read, type, end) must be seen, and each names the sign-in's own socket. */
driverTest('#9604: every sign-in tmux call runs on the sign-in\'s own server, not the shared one', async () => {
  const term = fakeTerminal();
  const seen = [];
  connect.setRunner((file, args, opts) => { seen.push({ cmd: args[0], socket: opts && opts.tmuxSocket }); return term.runner(file, args, opts); });
  connect.setDryRun(false);
  await connect.start({});
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE, 5000);
  assert.equal(connect.submitCode('abCD1234#efGH5678').ok, true);
  await until(() => term.all.some((a) => a[0] === 'send-keys' && a.includes('-l')), 5000);
  const killsBefore = term.killed;
  await connect.cancel().catch(() => {});
  await until(() => term.killed > killsBefore, 5000);   // cancel's own kill, not the leftover one before the start
  const kinds = ['new-session', 'capture-pane', 'send-keys', 'kill-session'];
  const tmuxCalls = seen.filter((c) => kinds.includes(c.cmd));
  for (const k of kinds) assert.ok(tmuxCalls.some((c) => c.cmd === k), `no ${k} was made, so that path went unchecked`);
  const want = require('./tmuxsignin').homeSocket('kosmos-signin-', 'AGENT_WORKFORCE_CONNECT_SIGNIN_SOCKET');
  for (const c of tmuxCalls) assert.equal(c.socket, want, `${c.cmd} ran on another tmux server (socket ${c.socket})`);
});

test('#9604: the socket goes in front of the subcommand, and only when one is named', () => {
  assert.deepEqual(connect.tmuxArgv(['capture-pane', '-p'], { tmuxSocket: 'kosmos-signin-abc' }),
    ['-f', '/dev/null', '-L', 'kosmos-signin-abc', 'capture-pane', '-p']);
  assert.deepEqual(connect.tmuxArgv(['capture-pane', '-p'], {}), ['capture-pane', '-p'], 'a call with no socket named gained one');
  assert.deepEqual(connect.tmuxArgv(['capture-pane', '-p'], undefined), ['capture-pane', '-p']);
});

/* #9604: run() itself puts the socket in front (every other test stops at the runner seam above it). A fake program
   call records what run() hands it; nothing real is started. */
test('#9604: run() hands the program the socket in front of the subcommand', async () => {
  const seen = [];
  connect.setRunner(null);
  connect.setExecForTests((file, argv, opts, cb) => { seen.push(argv); setImmediate(() => cb(null, '', '')); return {}; });
  connect.setDryRun(false);
  try {
    assert.equal((await connect.runForTests('/nowhere/tmux', ['capture-pane', '-p'], { tmuxSocket: 'kosmos-signin-t' })).ok, true);
    await connect.runForTests('/nowhere/tmux', ['capture-pane', '-p'], {});
    assert.deepEqual(seen, [['-f', '/dev/null', '-L', 'kosmos-signin-t', 'capture-pane', '-p'], ['capture-pane', '-p']]);
  } finally {
    connect.setDryRun(true);
    connect.setExecForTests(null);
  }
});

/* #9604: taking the program-call seam away re-arms dry-run in any teardown order, as setRunner(null) does. */
test('#9604: dropping the exec seam first still leaves nothing able to run for real', async () => {
  connect.setRunner(null);
  connect.setExecForTests(() => { throw new Error('the fake ran after it was taken away'); });
  connect.setDryRun(false);
  connect.setExecForTests(null);   // the "wrong" order: the seam goes before dry-run is turned back on
  assert.throws(() => connect.setDryRun(false), /refusing to leave dry-run/);
  const got = await connect.runForTests('/bin/echo', ['x'], {});
  assert.equal(got.dryRun, true, 'run() executed a real program after the seam was taken away');
});

/* kosmos#10943: a sign-in the person finishes on the DEFAULT folder ends a removal of the default account, so the
   account they removed comes back when they deliberately sign in to it again. The control: a sign-in finished on a
   labelled account leaves the removal in place. */
function markDefaultRemoved() {
  const file = nodePath.join(require('./store').ROOT, 'claude-default-removed.json');
  fs.mkdirSync(nodePath.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ email: 'owner@example.com', organizationUuid: null, at: new Date().toISOString() }));
  return file;
}

driverTest('kosmos#10943: a finished sign-in on the default ends a removal of the default account', async () => {
  const accounts = require('./accounts');
  markDefaultRemoved();
  assert.ok(accounts.removedDefault(), 'the removal must be in place first, or this asserts nothing');
  const term = fakeTerminal();
  term.onCode = () => { writeClaudeConfig(CONNECTED_CONFIG); term.screen = SCREEN_LOGIN_DONE; };
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  await connect.start();
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
  assert.ok(accounts.removedDefault(), 'starting a sign-in alone must not end it');
  /* Review 7: a sign-in a Claude session writes into the folder mid-flow is not this flow's login: the file alone
     does not finish it, so the removal stays. */
  writeClaudeConfig(CONNECTED_CONFIG);
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(connect.state().phase, connect.PHASE.SIGNIN_AWAITING_CODE, 'the written file finished the flow with no login');
  assert.ok(accounts.removedDefault(), 'and ended the removal');
  assert.equal(connect.submitCode('realCode#555555').ok, true);
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 10000);
  assert.equal(accounts.removedDefault(), null, 'the seen login ends it');
});

driverTest('kosmos#10943 CONTROL: a finished sign-in on a labelled account leaves the default removed', async () => {
  const accounts = require('./accounts');
  const file = markDefaultRemoved();
  const term = fakeTerminal();
  connect.setRunner(term.runner);
  connect.setDryRun(false);
  const dir = nodePath.join(SANDBOX, '.claude-labelled-10943');
  fs.mkdirSync(dir, { recursive: true });
  await connect.start({ configDir: dir });
  await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
  fs.writeFileSync(nodePath.join(dir, '.claude.json'), JSON.stringify(CONNECTED_CONFIG));
  await until(() => connect.state().phase === connect.PHASE.CONNECTED, 5000);
  assert.ok(accounts.removedDefault(), 'a sign-in on another account must not bring the removed default back');
  fs.rmSync(file, { force: true });
});

/* kosmos#10943 review 4: a removed default that a Claude session wrote back (same account, still live) is NOT restored
   by a press of Connect taking the already-signed-in shortcut: the press runs a real sign-in, and the removal stays
   until that sign-in finishes. The control: with no removal, the same state finishes connected at once. */
const WRITTEN_BACK = { ...CONNECTED_CONFIG, oauthAccount: { ...CONNECTED_CONFIG.oauthAccount, emailAddress: 'owner@example.com' } };
/* The sign-in written back where BOTH readers look: connect's override file, and the default folder's file the account
   list reads (<home>/.claude.json, accounts.configFile's default branch). */
function writeBack() {
  writeClaudeConfig(WRITTEN_BACK);
  const f = nodePath.join(require('./accounts').homeDir(), '.claude.json');
  fs.mkdirSync(nodePath.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(WRITTEN_BACK));
  return f;
}
driverTest('kosmos#10943 review 4: Connect on a written-back removed default runs a real sign-in, and the removal stays', async () => {
  const accounts = require('./accounts');
  const file = markDefaultRemoved();
  const back = writeBack();
  assert.ok(accounts.hiddenDefault(), 'the written-back account must read as hidden first, or this asserts nothing');
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  try {
    const term = fakeTerminal();
    connect.setRunner(term.runner);
    connect.setDryRun(false);
    await connect.start();
    assert.notEqual(connect.state().phase, connect.PHASE.CONNECTED, 'the shortcut restored the removed account with no sign-in');
    await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE, 10000);   // review 5: a real sign-in, not stuck
    assert.ok(accounts.removedDefault(), 'the removal must still be in place');
  } finally { subscription.setRunner(null); fs.rmSync(file, { force: true }); fs.rmSync(back, { force: true }); }
});

driverTest('kosmos#10943 review 4 CONTROL: with no removal, the same written-back state finishes connected at once', async () => {
  const back = writeBack();
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  try {
    const term = fakeTerminal();
    connect.setRunner(term.runner);
    connect.setDryRun(false);
    await connect.start();
    await until(() => connect.state().phase === connect.PHASE.CONNECTED, 5000);
  } finally { subscription.setRunner(null); fs.rmSync(back, { force: true }); }
});

driverTest('kosmos#10943 review 5: a re-auth on a removed default finishes on the seen login, and that ends the removal', async () => {
  const accounts = require('./accounts');
  const file = markDefaultRemoved();
  const back = writeBack();
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  try {
    const term = fakeTerminal();
    term.onCode = () => { term.screen = SCREEN_LOGIN_DONE; };
    connect.setRunner(term.runner);
    connect.setDryRun(false);
    await connect.start();
    await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE, 10000);
    assert.ok(accounts.removedDefault(), 'still removed while the sign-in waits for its code');
    assert.equal(connect.submitCode('freshCode#444444').ok, true);
    await until(() => connect.state().phase === connect.PHASE.CONNECTED, 10000);
    assert.equal(accounts.removedDefault(), null, 'a sign-in the person finished ends the removal');
  } finally { subscription.setRunner(null); fs.rmSync(file, { force: true }); fs.rmSync(back, { force: true }); }
});

/* kosmos#10943 review 6: the same pane death after a moved expiry as #3326's test above (which FINISHES, its control),
   but on a removed default that a session wrote back: that session may renew its own token, so a moved expiry is no
   proof of a login here. The flow goes stuck and the removal stays. */
driverTest('kosmos#10943 review 6: a removed-default re-auth does not finish on a moved expiry when the login was not seen', async () => {
  const accounts = require('./accounts');
  const file = markDefaultRemoved();
  const back = writeBack();
  const term = fakeTerminal();
  let failCaptures = false;
  const base = term.runner.bind(term);
  connect.setRunner((f, args) => {
    if (args[0] === 'capture-pane' && failCaptures) return { ok: false, stdout: '', stderr: "can't find pane: =kosmos-connect:" };
    return base(f, args);
  });
  connect.setDryRun(false);
  subscription.setRunner(async () => ({ stdout: JSON.stringify({ loggedIn: true }), err: null }));
  let expiry = 1790000000000;
  connect.setRefreshExpiryReader(() => expiry);
  try {
    await connect.start();
    await until(() => String(connect.state().phase).startsWith('signin'), 5000);
    expiry = MOVED(expiry);   // the session that wrote it back renewed its token
    failCaptures = true;      // and the sign-in window closed before any login was seen
    await until(() => connect.state().phase === connect.PHASE.CONNECTED || connect.state().phase === connect.PHASE.STUCK, 15000);
    assert.equal(connect.state().phase, connect.PHASE.STUCK, 'it finished on the old sign-in: ' + connect.state().because);
    assert.ok(accounts.removedDefault(), 'the removal must stay');
    assert.match(connect.state().because, /stays hidden\. If you just signed in to it, press Show it/, 'review 7: the stuck verdict says where the way back is');
  } finally {
    subscription.setRunner(null); connect.setRefreshExpiryReader(null);
    fs.rmSync(file, { force: true }); fs.rmSync(back, { force: true });
  }
});

/* ── #11159: a program's own error text goes to the board's log, never to the person ─────────────────────────── */

const RAW_TMUX = 'no server running on /private/tmp/tmux-501/kosmos-signin-x';
/** Every line console.error was given while `fn` ran. */
async function loggedDuring(fn) {
  const real = console.error;
  const lines = [];
  console.error = (...a) => { lines.push(a.join(' ')); };
  try { await fn(); } finally { console.error = real; }
  return lines.filter((l) => l.startsWith('claude sign-in: stuck: '));
}
/** The person's side holds neither the raw line nor a path; the log holds the raw line, once. */
function plainForThePerson(lines, raw) {
  const st = connect.state();
  assert.equal(st.phase, connect.PHASE.STUCK);
  for (const said of [st.because, st.tail]) assert.doesNotMatch(String(said), /\/private|tmux|server running|ENOTFOUND|getaddrinfo/, 'the person reads raw text: ' + said);
  assert.equal(st.tail, null);
  assert.match(st.because, /try again/i, 'it does not say what to press next: ' + st.because);
  assert.equal(lines.length, 1, 'the log: ' + JSON.stringify(lines));
  assert.ok(lines[0].includes(raw), 'the technical line is not in the log: ' + lines[0]);
}

driverTest('#11159: the sign-in window closing says so in words, and the tmux line is in the log', async () => {
  const term = fakeTerminal();
  let closed = false;
  connect.setRunner((f, args) => (closed && args[0] === 'capture-pane' ? { ok: false, stdout: '', stderr: RAW_TMUX } : term.runner(f, args)));
  connect.setDryRun(false);
  const lines = await loggedDuring(async () => {
    await connect.start();
    await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
    closed = true;
    await until(() => connect.state().phase === connect.PHASE.STUCK, 15000);
  });
  plainForThePerson(lines, RAW_TMUX);
});

driverTest('#11159: a window that cannot be opened, and one that takes no code, the same; a typed code is not logged', async () => {
  const term = fakeTerminal();
  connect.setRunner((f, args) => (args[0] === 'new-session' ? { ok: false, stdout: '', stderr: RAW_TMUX } : term.runner(f, args)));
  connect.setDryRun(false);
  plainForThePerson(await loggedDuring(async () => {
    await connect.start();
    await until(() => connect.state().phase === connect.PHASE.STUCK, 15000);
  }), RAW_TMUX);

  const CODE = 'Zk3vQ9mT2xLp7WcR#stateB81nD04yHq';
  connect.setRunner((f, args) => (args[0] === 'send-keys' && args.includes('-l')
    ? { ok: false, stdout: '', stderr: RAW_TMUX + '\ncould not send ' + CODE } : term.runner(f, args)));
  const lines = await loggedDuring(async () => {
    await connect.start();
    await until(() => connect.state().phase === connect.PHASE.SIGNIN_AWAITING_CODE);
    assert.equal(connect.submitCode(CODE).ok, true);
    await until(() => connect.state().phase === connect.PHASE.STUCK, 15000);
  });
  plainForThePerson(lines, RAW_TMUX);
  assert.ok(lines[0].includes('could not send') && !lines[0].includes(CODE) && !lines[0].includes(CODE.split('#')[0]), 'the typed code is in the log: ' + lines[0]);
});

driverTest('#11159: a program that said nothing still leaves its ending in the log; a link, an address and a key do not', async () => {
  const KEY = 'sk-ant-' + 'oat01-' + 'A1b2C3d4E5f6G7h8';
  const command = 'tmux send-keys SECRETCODE';
  for (const [res, has] of [
    [{ ok: false, stdout: '', stderr: '', error: Object.assign(new Error('Command failed: ' + command), { code: 'ENOENT' }) }, '(code ENOENT)'],
    [{ ok: false, stdout: '', stderr: '', error: Object.assign(new Error('Command failed: ' + command), { killed: true, signal: 'SIGTERM' }) }, '(timed out or stopped, signal SIGTERM)'],
    [{ ok: false, stdout: '', stderr: '' }, 'it said nothing'],
    [{ ok: false, stdout: '', stderr: 'proxy http://me:PROXYPW@corp:8080/ Authorization: Bearer BEARER99 or Basic BASIC99 or claude.ai/oauth/authorize?code=true&state=BARESTATE \x1b[31m10%\r90%\x1b[0m see https://claude.com/cai/oauth/authorize?code=true&state=STATE1234 for a@b.example ' + KEY }, '10% / 90% see https://claude.com/cai/oauth/authorize?[cut] for [email]'],
  ]) {
    connect.setRunner((f, args) => (args[0] === 'new-session' ? res : { ok: true, stdout: '' }));
    connect.setDryRun(false);
    const lines = await loggedDuring(async () => {
      await connect.start();
      await until(() => connect.state().phase === connect.PHASE.STUCK, 15000);
    });
    plainForThePerson(lines, has);
    assert.doesNotMatch(lines[0], /[\x00-\x1f]/, 'a control character is in the log');
    for (const secret of ['PROXYPW', 'BEARER99', 'BASIC99', 'BARESTATE', 'SECRETCODE', 'STATE1234', 'a@b.example', KEY]) assert.ok(!lines[0].includes(secret), secret + ' is in the log: ' + lines[0]);
  }
});

driverTest('#11159: a very long line is cut before it is cleaned, without leaving half a key; a short one is whole', async () => {
  const KEY = 'sk-ant-' + 'oat01-' + 'A1b2C3d4E5f6G7h8'.repeat(20);
  const say = async (stderr) => {
    connect.setRunner((f, args) => (args[0] === 'new-session' ? { ok: false, stdout: '', stderr } : { ok: true, stdout: '' }));
    connect.setDryRun(false);
    return (await loggedDuring(async () => {
      await connect.start();
      await until(() => connect.state().phase === connect.PHASE.STUCK, 15000);
    }))[0];
  };
  const began = Date.now();
  assert.match(await say('x'.repeat(400000)), /one very long line, left out$/);
  assert.ok(Date.now() - began < 10000, 'the clean-up held the board for ' + (Date.now() - began) + ' ms');
  // The cut falls inside the key: 4000 characters from the end is past its "sk-ant-".
  const line = await say('START ' + KEY + ' ' + 'word '.repeat(760) + 'THE END');
  assert.ok(line.endsWith('THE END') && !line.includes('START'), line.slice(0, 200));
  assert.ok(!line.includes('A1b2C3d4'), 'part of a key is in the log');
  // The same with the cut between a label and its token: the token goes with it.
  const label = await say('Authorization: Bearer ' + 'LABELLED' + 'z'.repeat(40) + ' ' + 'w' + ' word'.repeat(788) + ' THE END');
  // (4020 characters, so the cut is inside "Bearer".)
  assert.ok(label.endsWith('THE END') && !label.includes('LABELLED'), label.slice(0, 200));
  assert.match(await say('short START THE END'), /\| short START THE END$/, 'control: a short line is whole');
});

driverTest('#11159: an error nobody planned for is logged, and the person is told what to do', async () => {
  connect.setRunner((f, args) => { if (args[0] === 'new-session') throw new Error('kaboom at /private/x'); return { ok: true, stdout: '' }; });
  connect.setDryRun(false);
  plainForThePerson(await loggedDuring(async () => {
    await connect.start();
    await until(() => connect.state().phase === connect.PHASE.STUCK, 15000);
  }), 'kaboom at /private/x');
});

driverTest('#11159: Claude\'s own screen is still shown, and nothing is logged for it', async () => {
  connect.setRunner((f, args) => (args[0] === 'capture-pane' ? { ok: true, stdout: 'Accept the new terms to go on' } : { ok: true, stdout: '' }));
  connect.setDryRun(false);
  const lines = await loggedDuring(async () => {
    await connect.start();
    await until(() => connect.state().phase === connect.PHASE.STUCK, 15000);
  });
  assert.match(connect.state().tail, /Accept the new terms/);
  assert.deepEqual(lines, []);
});

test('#11159: every kind of download failure says what to do, and never the raw error', () => {
  // Lifted: these faults (a full disk, a network's own certificate) cannot be made on a test machine.
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, 'connect.js'), 'utf8');
  const from = src.indexOf('function downloadErrorWords(');
  const to = src.indexOf('const tmuxSigninHost = {');
  assert.ok(from > 0 && to > from, 'downloadErrorWords was not found to lift');
  const words = new Function(src.slice(from, to) + '; return downloadErrorWords;')();
  const coded = (code) => words(Object.assign(new Error('RAW ' + code), { code }));
  assert.match(coded('ENOTFOUND'), /^Check that this computer is online/);
  assert.match(coded('ENOSPC'), /^This computer is out of space/);
  assert.match(coded('EACCES'), /did not let Kosmos save the file/);
  assert.match(coded('DEPTH_ZERO_SELF_SIGNED_CERT'), /Try again on another network$/);
  assert.equal(coded('SOMETHING_NEW'), 'Try again');
  for (const c of ['ENOTFOUND', 'ENOSPC', 'EACCES', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SOMETHING_NEW']) assert.doesNotMatch(coded(c), /RAW/);
  assert.equal(words(new TypeError('Cannot read properties of undefined')), 'Try again');
  assert.equal(words(new Error('the download stalled')), 'The download stalled. Try again in a few minutes');
  // The sentences trying again cannot fix, as connect.js throws them: each template is found in the source, then filled.
  const constant = (name) => { const m = src.match(new RegExp('^const ' + name + " = '((?:[^'\\\\]|\\\\.)*)'", 'm')); assert.ok(m, name + ' was not found'); return m[1]; };
  for (const [thrown, filled] of [
    ["'this platform (' + platform + ') has no published Claude Code build, so it was not downloaded'", 'this platform (x) has no published Claude Code build, so it was not downloaded'],
    ['the download service has no build for this kind of computer (${plat})', 'the download service has no build for this kind of computer (x)'],
    ['${LINUX_NO_TMUX}, so Claude was not downloaded. ${LINUX_TMUX_HINT}', constant('LINUX_NO_TMUX') + ', so Claude was not downloaded. ' + constant('LINUX_TMUX_HINT')],
    ['${MUSL_LIBS_MISSING}, so Claude was not downloaded. ${MUSL_LIBS_HINT}', constant('MUSL_LIBS_MISSING') + ', so Claude was not downloaded. ' + constant('MUSL_LIBS_HINT')],
  ]) {
    assert.ok(src.includes(thrown), 'connect.js no longer throws this: ' + thrown);
    assert.doesNotMatch(words(new Error(filled)), /in a few minutes/, filled);
  }
});

test('#11159: a download\'s system error is said in words, and our own download sentences are still shown', async () => {
  const hooks = { cancelled: () => false, maySweepDownloads: () => false, wantsProgress: () => false, onPhase: () => {}, onProgress: () => {} };
  const was = process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE;
  let drop = false;
  const server = require('node:http').createServer((q, res) => { if (drop) { q.socket.destroy(); return; } res.statusCode = 503; res.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = base;
    const ours = await connect.installClaudeCode(hooks);
    assert.equal(ours.message, 'we could not download Claude. The download service answered 503. Try again in a few minutes', 'our own sentence is for the person, in the line Settings shows too');
    assert.equal(ours.detail, null);
    assert.match(ours.tech, /answered 503/);
    drop = true;   // the connection is cut: a system error with a code
    const system = await connect.installClaudeCode(hooks);
    assert.equal(system.ok, false);
    assert.equal(system.message, 'we could not download Claude. Check that this computer is online, then try again', 'both sign-in screens show this sentence');
    assert.equal(system.detail, null);
    assert.match(system.tech, /ECONNRESET|socket hang up/);
  } finally {
    server.closeAllConnections(); server.close(() => {});
    if (was === undefined) delete process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE; else process.env.AGENT_WORKFORCE_CLAUDE_DOWNLOAD_BASE = was;
  }
});
