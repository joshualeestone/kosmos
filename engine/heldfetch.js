'use strict';
/* kosmos#10781 slice 2a: while the hold is on, a board fetches the Claude Code version the #10779 watch has checked
   into its held folder (engine/heldclaude.js), and points `current` at it. While the hold is off (everyone, until a
   later slice gives a person the setting) a refresh reads only that switch: it downloads and writes nothing.

   Slice 3a adds the 3-day limit (overLimit): a newer Claude Code than the held one, out 3 days, is fetched though the
   watch has not checked it; Claude Code's own `latest` names it.

   The passed file only CHOOSES a version: {"version":"2.1.351"}. Everything about the program itself comes from Claude
   Code's own download host, the one the watch and the installer use: that version's manifest gives the sha256 and the
   size for this computer, and the program is downloaded beside it. Those URLs, and `latest`, are a constant host, a digits-and-dots
   version and a platform from a fixed list, and refuse redirects. The passed file is asked of our own address and
   follows its redirects (it only names a version). On a Mac the program must also be signed by Anthropic's team.

   A refresh never moves `current` to an older version, keeps the new version, the one it replaced and any an agent
   started on, and puts a program in place only by renaming a whole, checked download into it. Its outcome goes in
   refresh.json (when, which version, done or why not), except while the hold is off and while a lasting failure
   waits out its day: those leave the last refresh.json as it was. */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const heldclaude = require('./heldclaude');

const HOST = 'https://downloads.claude.ai/claude-code-releases';
const PASSED_URL = 'https://installkosmos.com/dist/claude-passed.json';   // the version the kosmos#10779 watch has checked; served since slice 2b
const EVERY_MS = 6 * 60 * 60 * 1000;
const SMALL = 256 * 1024;                   // the passed file and the manifest are a few hundred bytes
const MAX_PROGRAM = 1024 * 1024 * 1024;     // a manifest naming a larger program is refused
const IDLE_MS = 60 * 1000;                  // a download that receives nothing for this long is given up
const LONGEST_MS = 3 * 60 * 60 * 1000;     // and any download, however slow, after this long
const LIMIT_MS = 3 * 24 * 60 * 60 * 1000;   // kosmos#10781 slice 3a: how long a newer Claude Code is seen before the board moves to it
const RETRY_MS = 24 * 60 * 60 * 1000;      // a version that failed for a reason that will not pass by itself: tried again after
const STALE_MS = 30 * 60 * 1000;            // a temp folder untouched this long: its download was given up (IDLE_MS)
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,5}$/;
const SHA = /^[0-9a-f]{64}$/;
const PLATFORMS = new Set(['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'linux-arm64-musl', 'linux-x64-musl']);
const SIGNER = 'Q6L2SF6YDW';   // Anthropic's signing team, as tools/claude-redraw.js checks it

const WHY = {
  DONE: 'fetched',
  HAVE: 'already-held',            // nothing to fetch: the passed version is held or older, and no limit is due
  OFF: 'hold-off',
  NO_PASSED: 'passed-file-unreadable',
  BAD_PASSED: 'passed-file-not-understood',
  NO_MANIFEST: 'manifest-unreadable',
  NO_PLATFORM: 'no-build-for-this-computer',
  DOWNLOAD: 'download-failed',
  CHECKSUM: 'checksum-mismatch',
  UNSIGNED: 'not-signed-by-anthropic',
  WONT_RUN: 'does-not-start-here',      // checked, but `claude --version` did not answer on this computer
  WRITE: 'could-not-write',
  LIMIT: 'hold-limit',                  // fetched a newer Claude Code than held, seen for 3 days (slice 3a, overLimit says which)
  REQUIRED: 'required-update',          // fetched because Anthropic refused the held version (slice 3b, heldclaude required.json)
};

const cmp = (a, b) => heldclaude.cmp(a, b);   // one comparison for the pick and the refresh

/* Whether this Linux is musl, by the same rule connect.js uses to pick Claude Code's build for an install
   (connect.detectMusl), so the two can never choose different builds for one computer. Asked once per process. */
let muslSeen;
function muslHere() {
  if (muslSeen === undefined) {
    const connect = require('./connect');
    muslSeen = connect.detectMusl({ platform: 'linux', report: connect.readReportQuietly, exists: fs.existsSync });
  }
  return muslSeen;
}

/* This computer's name in Claude Code's build list. Windows: none (not offered). */
function platformKey(platform = process.platform, arch = process.arch, musl) {
  if (platform !== 'darwin' && platform !== 'linux') return null;
  let key = `${platform}-${arch}`;
  if (platform === 'linux' && (musl !== undefined ? musl : muslHere())) key += '-musl';
  return PLATFORMS.has(key) ? key : null;
}

/* The passed file's text -> { version } or { why }. */
function understand(text) {
  let j;
  try { j = JSON.parse(text); } catch { return { why: WHY.BAD_PASSED }; }
  if (!j || typeof j !== 'object' || typeof j.version !== 'string' || !VERSION.test(j.version)) return { why: WHY.BAD_PASSED };
  return { version: j.version };
}

/* A version's manifest text -> { sha, size } for this computer, or { why }. */
function fromManifest(text, version, key) {
  let j;
  try { j = JSON.parse(text); } catch { return { why: WHY.NO_MANIFEST }; }
  if (!j || typeof j !== 'object' || j.version !== version) return { why: WHY.NO_MANIFEST };
  const p = key && j.platforms && typeof j.platforms === 'object' ? j.platforms[key] : undefined;
  if (!p || typeof p.checksum !== 'string' || !SHA.test(p.checksum) || !Number.isSafeInteger(p.size) || p.size <= 0 || p.size > MAX_PROGRAM) return { why: WHY.NO_PLATFORM };
  return { sha: p.checksum, size: p.size };
}

/* A small reply's text, refused past `max` bytes. */
async function smallText(res, max = SMALL) {
  if (!res.body) { const t = await res.text(); if (Buffer.byteLength(t) > max) throw new Error('too big'); return t; }
  const got = []; let n = 0;
  for await (const c of res.body) { n += c.length; if (n > max) throw new Error('too big'); got.push(Buffer.from(c)); }
  return Buffer.concat(got).toString('utf8');
}

async function getSmall(get, url, redirect = 'error') {
  try {
    const res = await get(url, { signal: AbortSignal.timeout(20000), redirect });
    if (typeof res.url === 'string' && res.url && !res.url.startsWith('https://')) { try { if (res.body && typeof res.body.cancel === 'function') res.body.cancel().catch(() => {}); } catch { /* nothing to free */ } return {}; }   // only the final address is checked
    if (!res.ok) { try { if (res.body && typeof res.body.cancel === 'function') res.body.cancel().catch(() => {}); } catch { /* nothing to free */ } return { status: res.status }; }
    return { text: await smallText(res) };
  } catch { return {}; }
}

/* The program answers `--version` on this computer (the right build: libc, architecture). It runs in an empty home and
   working folder of its own, so no settings file of the person's or a project's is read and none can turn the updater
   back on, with the updater off in its environment as well. */
function startsHere(file) {
  const home = path.join(path.dirname(file), 'home');
  try { fs.mkdirSync(home, { mode: 0o700 }); } catch { return Promise.resolve(false); }
  const env = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: home, CLAUDE_CONFIG_DIR: home, DISABLE_AUTOUPDATER: '1' };
  return new Promise((resolve) => {
    require('node:child_process').execFile(file, ['--version'], { timeout: 60000, cwd: home, env }, (err) => {
      try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* swept with its temp folder */ }
      resolve(!err);
    });
  });
}

/* On a Mac, the program must be signed by Anthropic's team. Asynchronous, so the board keeps answering meanwhile. */
function signedByAnthropic(file) {
  return new Promise((resolve) => {
    require('node:child_process').execFile('/usr/bin/codesign', ['--verify', '--strict', `-R=anchor apple generic and certificate leaf[subject.OU] = "${SIGNER}"`, file], { timeout: 120000 }, (err) => resolve(!err));
  });
}

function versionsIn(r) {
  try { return fs.readdirSync(r).filter((n) => VERSION.test(n)).sort(cmp); } catch { return []; }
}

/* Versions an agent started on and may still be running (its record says held; a removed agent's record goes with it,
   and an agent started while the hold is off has none). */
function inUse(r) {
  const out = new Set();
  let names = [];
  try { names = fs.readdirSync(path.join(r, 'agents')).filter((n) => n.endsWith('.json')); } catch { return out; }
  for (const n of names) {
    try { const j = JSON.parse(fs.readFileSync(path.join(r, 'agents', n), 'utf8')); if (j && j.copy === 'held' && typeof j.version === 'string') out.add(j.version); } catch { /* unreadable: nothing to keep */ }
  }
  return out;
}

/* Keep the named versions and every version an agent may be running; remove every other version folder (only
   digits-and-dots names). */
function prune(r, keepNames) {
  const used = inUse(r);
  for (const n of versionsIn(r)) {
    if (keepNames.includes(n) || used.has(n)) continue;
    try { fs.rmSync(path.join(r, n), { recursive: true, force: true }); } catch { /* the next refresh tries again */ }
  }
}

/* Temp folders a stopped refresh left: only those whose newest file is older than STALE_MS. */
function sweep(r, now) {
  let names = [];
  try { names = fs.readdirSync(r).filter((n) => n.startsWith('.fetch-')); } catch { return; }
  for (const n of names) {
    const d = path.join(r, n);
    try {
      let newest = fs.statSync(d).mtimeMs;
      for (const f of fs.readdirSync(d)) newest = Math.max(newest, fs.statSync(path.join(d, f)).mtimeMs);
      if (now - newest > STALE_MS) fs.rmSync(d, { recursive: true, force: true });
    } catch { /* the next refresh tries again */ }
  }
}

function lastNote(r) {
  try { const j = JSON.parse(fs.readFileSync(path.join(r, 'refresh.json'), 'utf8')); return j && typeof j === 'object' ? j : null; } catch { return null; }
}
/* A lasting failure's day: an `at` in the future (a clock that was wrong) counts as over. */
const fresh = (at, now) => { const age = now - Date.parse(at); return age >= 0 && age < RETRY_MS; };
// Failures that leave the agents on the copy they have: our own tested-versions list, and a version whose details could
// not be read from Anthropic's site (one not published yet, or the site not reached at all).
const QUIET = new Set([WHY.NO_PASSED, WHY.BAD_PASSED, WHY.NO_MANIFEST]);
const LASTING = new Set([WHY.CHECKSUM, WHY.UNSIGNED, WHY.WONT_RUN, WHY.NO_PLATFORM]);

/* Writes refresh.json. A failure that repeats the last one counts its attempts (holding the checked version is not a
   failure). The last lasting failure is kept across other notes until a fetch succeeds, so the day's wait survives a
   refresh that failed for another reason in between. lastingBy keeps one such record per version (slice 3a: a refresh
   can chase the passed version and the limit's newest, and one's failure must not end the other's wait). */
function note(r, out, now) {
  const last = lastNote(r);
  const same = (a, b) => (a || null) === (b || null);
  if (!out.done && out.why !== WHY.HAVE) out = { ...out, attempts: last && !last.done && last.why === out.why && same(last.version, out.version) ? (Number(last.attempts) || 1) + 1 : 1 };
  // kosmos#10781 slice 3c: failures in a row whatever the version (a stuck version makes the board try another and come
  // back, so attempts alone restarts at 1). A success or nothing to fetch ends the streak; a QUIET failure neither adds
  // to it nor ends it.
  if (!out.done && out.why !== WHY.HAVE) {
    const prev = !last || last.done || last.why === WHY.HAVE ? 0
      : typeof last.failing === 'number' && Number.isFinite(last.failing) ? last.failing
        : (QUIET.has(last.why) ? 0 : Number(last.attempts) || 1);
    out = { ...out, failing: QUIET.has(out.why) ? prev : prev + 1 };
  }
  const lasting = LASTING.has(out.why) ? { version: out.version || null, why: out.why, at: new Date(now).toISOString() } : (out.done ? null : (last && last.lasting) || null);
  if (lasting) out = { ...out, lasting };
  const prevBy = !out.done && last && last.lastingBy && typeof last.lastingBy === 'object' ? last.lastingBy : {};
  const by = {};
  for (const [v, rec] of Object.entries(prevBy)) if (VERSION.test(v) && rec && LASTING.has(rec.why) && fresh(rec.at, now)) by[v] = { why: rec.why, at: rec.at };
  if (LASTING.has(out.why) && typeof out.version === 'string' && VERSION.test(out.version)) by[out.version] = { why: out.why, at: new Date(now).toISOString() };
  if (Object.keys(by).length) out = { ...out, lastingBy: by };
  try { heldclaude.saveText(path.join(r, 'refresh.json'), JSON.stringify({ at: new Date(now).toISOString(), ...out }) + '\n', 0o600); } catch { /* best effort */ }
  return out;
}

/* Download `url` into `file`, exactly `size` bytes. Returns { sha } of what was written, or { fail }. */
async function download(get, url, file, size, idleMs = IDLE_MS) {
  const ac = new AbortController();
  let idle = null;
  const quiet = () => { clearTimeout(idle); idle = setTimeout(() => ac.abort(), idleMs); };
  const longest = setTimeout(() => ac.abort(), LONGEST_MS);
  const cancel = (res) => { try { if (res && res.body && typeof res.body.cancel === 'function') res.body.cancel().catch(() => {}); } catch { /* nothing to free */ } };
  let res = null; let fh = null; let it = null;
  try {
    quiet();
    const abandoned = new Promise((_, reject) => { const no = () => reject(new Error('stalled')); if (ac.signal.aborted) no(); else ac.signal.addEventListener('abort', no, { once: true }); });
    abandoned.catch(() => {});
    res = await get(url, { signal: ac.signal, redirect: 'error' });
    if (!res || !res.ok || !res.body) { cancel(res); return { fail: true, status: res ? res.status : null }; }
    const hash = crypto.createHash('sha256');
    const opening = fs.promises.open(file, 'wx', 0o700);
    opening.then((h) => { if (ac.signal.aborted) h.close().catch(() => {}); }, () => {});   // opened after a stall: closed, not left open
    fh = await Promise.race([opening, abandoned]);
    let n = 0;
    it = res.body[Symbol.asyncIterator]();
    for (;;) {
      quiet();
      const step = await Promise.race([it.next(), abandoned]);
      if (step.done) break;
      n += step.value.length;
      if (n > size) { cancel(res); return { fail: true }; }
      const b = Buffer.from(step.value);
      hash.update(b);
      await fh.writeFile(b);
    }
    await fh.sync();
    if (n !== size || (await fh.stat()).size !== size) return { fail: true };
    return { sha: hash.digest('hex') };
  } catch { cancel(res); return { fail: true }; } finally {
    clearTimeout(idle); clearTimeout(longest);
    ac.abort();   // ends the transfer on every early return (a no-op once the body was read to the end)
    if (it && typeof it.return === 'function') { try { it.return().catch(() => {}); } catch { /* already ended */ } }
    if (fh) { try { await fh.close(); } catch { /* the size check above already read it */ } }
  }
}

/* One refresh. opts: { root, get (fetch), key (platform), verify and starts (file -> bool or Promise), now, url, idleMs }.
   Never throws. */
async function refresh(opts = {}) {
  try { return await refreshOnce(opts); } catch { return { done: false, why: WHY.WRITE }; }
}

const defaultVerify = (platform = process.platform) => (platform === 'darwin' ? signedByAnthropic : () => true);

async function refreshOnce(opts) {
  const r = opts.root || heldclaude.root();
  const now = opts.now || Date.now();
  if (!heldclaude.isOn(r)) return { done: false, why: WHY.OFF };   // only the switch was read; nothing fetched or written
  sweep(r, now);
  const get = opts.get || fetch;
  const verify = opts.verify || defaultVerify();

  // A version that failed for a lasting reason (wrong bytes, unsigned, will not start, no build here) is not downloaded
  // again for a day; refresh.json keeps that attempt, so the day counts from it.
  const last = lastNote(r);
  const held = last && last.lasting;
  const lastingFor = (v) => {
    const by = last && last.lastingBy && typeof last.lastingBy === 'object' ? last.lastingBy : {};
    const rec = Object.prototype.hasOwnProperty.call(by, v) ? by[v] : (held && held.version === v ? held : null);
    return rec && LASTING.has(rec.why) && fresh(rec.at, now) ? rec : null;
  };
  const waits = (v) => Boolean(lastingFor(v));
  // A version that cannot be had: waiting out its day, not offered (no manifest), or failing the same way again. One
  // failed download is not enough (a network blip must not send the board to an hour-old release).
  const stuck = (v) => waits(v) || Boolean(last && last.done === false && last.version === v
    && (last.why === WHY.NO_MANIFEST || LASTING.has(last.why) || (last.why !== WHY.HAVE && Number(last.attempts) >= 2)));
  const cur = heldclaude.currentVersion(r);
  // Never older. The same version again only when its program is gone or damaged (pick would fall back for ever).
  const curWhole = (() => { try { return Boolean(cur) && require('./runners').isRunnable(path.join(r, cur, 'claude')); } catch { return false; } })();
  const passed = await getSmall(get, opts.url || PASSED_URL, 'follow');   // ours, and it only chooses a version
  let want = passed.text === undefined ? { why: WHY.NO_PASSED, status: passed.status || null } : understand(passed.text);
  // Slice 3b: Anthropic refused the held version (heldclaude.markRequired). Its agents already run the person's own copy
  // (the pick), so this refresh fetches one at or above the version asked for, with no 3-day wait: the passed version if
  // it is high enough and can be had, else Claude Code's latest if that is and can be had, else the version asked
  // for itself. The record is removed only once the held version is at or above it: while it stands, the pick keeps
  // agents off the refused copy (each start would otherwise be refused again), so an ask whose version is not yet
  // offered is simply asked for again at the next refresh. The one exception: an ask above Claude Code's own readable
  // latest whose version has no manifest (404) is not a real one (a misread screen), so it is removed; were it real,
  // the next refused start records it again, at the cost of that one start.
  const need = heldclaude.requiredVersion(r);
  // Removed only while the file still names a version at or below `atMost`, which narrows (does not close) the window
  // in which a supervisor's higher ask, recorded since `need` was read, is lost; a lost one is recorded again by the
  // next refused start.
  const dropNeed = (atMost) => {
    const still = heldclaude.requiredVersion(r);
    if (!still || cmp(still, atMost) > 0) return;
    try { fs.rmSync(path.join(r, 'required.json'), { force: true }); } catch { /* removed by a later refresh */ }
  };
  let aboveLatest = false;
  // An expired or unreadable record (requiredVersion gives null) is removed too, while it still reads that way.
  if (!need && fs.existsSync(path.join(r, 'required.json')) && !heldclaude.requiredVersion(r)) {
    try { fs.rmSync(path.join(r, 'required.json'), { force: true }); } catch { /* removed by a later refresh */ }
  }
  if (need && cur && cmp(cur, need) >= 0) dropNeed(cur);
  else if (need) {
    let to = !want.why && cmp(want.version, need) >= 0 && !stuck(want.version) ? want.version : null;
    if (!to) {
      const latest = await getSmall(get, `${HOST}/latest`);
      const v = typeof latest.text === 'string' ? latest.text.trim() : '';
      to = VERSION.test(v) && cmp(v, need) >= 0 && !stuck(v) ? v : need;
      aboveLatest = VERSION.test(v) && cmp(v, need) < 0;
    }
    want = { version: to, required: true, passed: want.why ? null : want.version, ...(want.why ? { passedWhy: want.why } : {}) };
  }
  if (want.why) {
    // An unusable passed file still lets the limit move a whole held version (slice 3a decision).
    const newest = cur && curWhole && VERSION.test(cur) ? await overLimit(get, r, cur, now, stuck) : null;
    if (!newest) return note(r, { done: false, ...want }, now);
    want = { version: newest, limit: true, passedWhy: want.why };
  }
  const passedVersion = want.limit ? null : want.required ? want.passed : want.version;   // read before the limit can replace want below
  if (!want.limit && !want.required && cur && cmp(want.version, cur) <= 0) {
    if (!VERSION.test(cur)) return note(r, { done: false, why: WHY.HAVE, version: cur }, now);
    if (curWhole) {
      const newest = await overLimit(get, r, cur, now, stuck);
      if (!newest) return note(r, { done: false, why: WHY.HAVE, version: cur }, now);
      want.version = newest; want.limit = true;
    } else want.version = cur;   // the held version's program is gone or damaged: fetch the held one again, never an older one
  }
  // After a refresh that failed (whatever it was fetching), a passed version must not hold the board for ever: the
  // limit still applies.
  // A held program whose repair failed is rescued the same way (repair is still tried first).
  if (!want.limit && !want.required && cur && VERSION.test(cur) && last && last.done === false && last.why !== WHY.HAVE) {
    const newest = await overLimit(get, r, cur, now, stuck);
    // Only when it helps: the limit's version is above the passed one, or the passed one failed last time or is waiting
    // out its day (a pulled passed version above latest must not hold the board either).
    if (newest && newest !== want.version && !waits(newest) && (cmp(newest, want.version) > 0 || stuck(want.version))) want = { version: newest, limit: true };
  }
  if (waits(want.version)) return { done: false, why: lastingFor(want.version).why, version: want.version, waiting: true };
  const key = opts.key !== undefined ? opts.key : platformKey();   // asked only when there is something to fetch
  if (!key) return note(r, { done: false, why: WHY.NO_PLATFORM, version: want.version }, now);

  const man = await getSmall(get, `${HOST}/${want.version}/manifest.json`);
  if (man.text === undefined && aboveLatest && want.version === need && man.status === 404) dropNeed(need);
  if (man.text === undefined) return note(r, { done: false, why: WHY.NO_MANIFEST, version: want.version, status: man.status || null }, now);
  const build = fromManifest(man.text, want.version, key);
  if (build.why) return note(r, { done: false, why: build.why, version: want.version }, now);

  let tmp = null;
  try {
    fs.mkdirSync(r, { recursive: true, mode: 0o700 });
    tmp = fs.mkdtempSync(path.join(r, '.fetch-'));
    const file = path.join(tmp, 'claude');
    const got = await download(get, `${HOST}/${want.version}/${key}/claude`, file, build.size, opts.idleMs);
    if (got.fail) return note(r, { done: false, why: WHY.DOWNLOAD, version: want.version, status: got.status || null }, now);
    if (got.sha !== build.sha) return note(r, { done: false, why: WHY.CHECKSUM, version: want.version }, now);
    fs.chmodSync(file, 0o755);
    let signed = false;
    try { signed = await verify(file); } catch { signed = false; }
    if (!signed) return note(r, { done: false, why: WHY.UNSIGNED, version: want.version }, now);
    if (!(await (opts.starts || startsHere)(file))) return note(r, { done: false, why: WHY.WONT_RUN, version: want.version }, now);
    if (!heldclaude.isOn(r)) return { done: false, why: WHY.OFF };   // turned off while it downloaded: change nothing
    const dest = path.join(r, want.version);
    let isDir = false;
    try { isDir = fs.lstatSync(dest).isDirectory(); } catch { /* not there */ }
    if (isDir) fs.renameSync(file, path.join(dest, 'claude'));   // replaces the program only: an agent running the old one keeps it
    else { fs.renameSync(tmp, dest); tmp = null; }
    heldclaude.saveText(path.join(r, 'current'), want.version + '\n', 0o600);
    prune(r, [want.version, ...(cur ? [cur] : [])]);
    if (want.required) return note(r, { done: true, why: WHY.REQUIRED, version: want.version, was: cur || null, required: need, passed: passedVersion, ...(want.passedWhy ? { passedWhy: want.passedWhy } : {}) }, now);
    if (want.limit) return note(r, { done: true, why: WHY.LIMIT, version: want.version, was: cur, passed: passedVersion, ...(want.passedWhy ? { passedWhy: want.passedWhy } : {}) }, now);
    return note(r, { done: true, why: WHY.DONE, version: want.version, was: cur || null, repaired: want.version === cur }, now);
  } catch {
    return note(r, { done: false, why: WHY.WRITE, version: want.version }, now);
  } finally {
    if (tmp) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* swept by a later refresh */ } }
  }
}

/* Slice 3a, the 3-day limit. newer.json records the first refresh that saw Claude Code's latest above the held one; the
   3 days count from then. Once they have passed it returns the version first seen, the one out 3 days, or `latest` if
   that is lower (the first one was pulled), or `latest` when the first one failed last time or is waiting out its day;
   else null. */
const newerFile = (r) => path.join(r, 'newer.json');
function readNewer(r) {
  try {
    const j = JSON.parse(fs.readFileSync(newerFile(r), 'utf8'));
    if (j && typeof j.version === 'string' && VERSION.test(j.version) && typeof j.since === 'string' && Number.isFinite(Date.parse(j.since))) return j;   // a since in the future is dropped by the caller
  } catch { /* none, or not ours */ }
  return null;
}
async function overLimit(get, r, cur, now, stuck = () => false) {
  const latest = await getSmall(get, `${HOST}/latest`);
  const v = typeof latest.text === 'string' ? latest.text.trim() : '';
  if (!VERSION.test(v)) return null;   // digits and dots only, unlike connect.js (no prereleases on purpose); unreadable: nothing moves, and a first sighting already recorded is kept
  if (cmp(v, cur) <= 0) { try { fs.rmSync(newerFile(r), { force: true }); } catch { /* removed by a later refresh */ } return null; }
  let seen = readNewer(r);
  if (!seen || cmp(seen.version, cur) <= 0 || Date.parse(seen.since) > now) {
    seen = { version: v, since: new Date(now).toISOString() };
    try { heldclaude.saveText(newerFile(r), JSON.stringify(seen) + '\n', 0o600); } catch { return null; }   // not counted, so never moved
  }
  if (now - Date.parse(seen.since) < LIMIT_MS) return null;
  // The version out 3 days cannot be had: take latest. If both keep failing for reasons that pass by themselves, the
  // refreshes alternate between them (never older, only downloads).
  if (cmp(seen.version, v) < 0 && stuck(seen.version)) return v;
  return cmp(seen.version, v) <= 0 ? seen.version : v;
}

/* The board's timer: a refresh now and every 6 hours, one at a time. While the hold is off each one reads only the switch. */
let running = null;
let timer = null;
let started = null;   // start()'s refresh, for kick
let soon = null;      // start()'s first pass, until it runs
function start(opts = {}) {
  const once = () => { if (!running) running = refresh(opts).finally(() => { running = null; }); return running; };
  if (!timer) {
    soon = setImmediate(() => { soon = null; once(); });   // after the board's start has finished
    timer = setInterval(once, opts.every || EVERY_MS);
    if (timer.unref) timer.unref();
  }
  started = once;
  return { once, stop: () => { clearInterval(timer); timer = null; started = null; if (soon) { clearImmediate(soon); soon = null; } } };
}
/* kosmos#10781 slice 4b: a refresh now, when the hold was just turned on. Only once the board's timer has started, so
   a test or a script that loads this module never fetches anything. */
function kick() {
  if (!started) return null;
  const go = started;
  // A refresh already running may have read the switch before it was turned on, so a fresh one follows it.
  const next = () => (started === go ? go() : null);
  return running ? running.then(next, next) : go();
}

module.exports = { lastNote, note, QUIET, WHY, HOST, PASSED_URL, STALE_MS, RETRY_MS, LIMIT_MS, EVERY_MS, LONGEST_MS, signedByAnthropic, defaultVerify, platformKey, understand, fromManifest, refresh, start, kick, prune };
