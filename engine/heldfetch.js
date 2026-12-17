'use strict';
/* kosmos#10781 slice 2a: while the hold is on, a board fetches the Claude Code version the #10779 watch has checked
   into its held folder (engine/heldclaude.js), and points `current` at it. While the hold is off (everyone, until a
   later slice gives a person the setting) nothing here reads, downloads or writes anything.

   The passed file names a version and a sha256 per platform: {"version":"2.1.351","checksums":{"darwin-arm64":"<hex>"}}.
   The program itself always comes from Claude Code's own download host, the one the watch and the installer use, so
   the passed file cannot point a board anywhere else: the URL is a constant host, a digits-and-dots version and a
   platform from a fixed list.

   What a refresh guarantees, whatever fails: `<version>/claude` is either absent or a whole program whose checksum
   matched (it is renamed into place from a temp folder), `current` names only such a version, a version at or below the
   held one changes nothing, at most two versions are kept, and no temp folder is left. Each refresh writes refresh.json
   (when, which version, done or why not). */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const heldclaude = require('./heldclaude');

const HOST = 'https://downloads.claude.ai/claude-code-releases';
const PASSED_URL = 'https://installkosmos.com/dist/claude-passed.json';   // published by slice 2b; 404 until then
const EVERY_MS = 6 * 60 * 60 * 1000;
const KEEP = 2;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,5}$/;
const SHA = /^[0-9a-f]{64}$/;
const PLATFORMS = new Set(['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'linux-arm64-musl', 'linux-x64-musl']);
const SIGNER = 'Q6L2SF6YDW';   // Anthropic's signing team, as tools/claude-redraw.js checks it

const WHY = {
  DONE: 'fetched',
  HAVE: 'already-held',            // the passed version is the one held, or older: never older
  OFF: 'hold-off',
  NO_PASSED: 'passed-file-unreadable',
  BAD_PASSED: 'passed-file-not-understood',
  NO_PLATFORM: 'no-build-for-this-computer',
  DOWNLOAD: 'download-failed',
  CHECKSUM: 'checksum-mismatch',
  UNSIGNED: 'not-signed-by-anthropic',
  WRITE: 'could-not-write',
};

const cmp = (a, b) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

/* This computer's name in Claude Code's build list. Linux without glibc is the musl build. Windows: none (not offered). */
function platformKey(platform = process.platform, arch = process.arch, glibc) {
  if (platform !== 'darwin' && platform !== 'linux') return null;
  let key = `${platform}-${arch}`;
  if (platform === 'linux') {
    const g = glibc !== undefined ? glibc : (() => { try { return process.report.getReport().header.glibcVersionRuntime; } catch { return undefined; } })();
    if (!g) key += '-musl';
  }
  return PLATFORMS.has(key) ? key : null;
}

/* The passed file's text -> { version, sha } for this computer, or a WHY. */
function understand(text, key) {
  let j;
  try { j = JSON.parse(text); } catch { return { why: WHY.BAD_PASSED }; }
  if (!j || typeof j !== 'object' || !VERSION.test(String(j.version))) return { why: WHY.BAD_PASSED };
  const sha = j.checksums && typeof j.checksums === 'object' ? j.checksums[key] : undefined;
  if (!key || !SHA.test(String(sha || ''))) return { why: WHY.NO_PLATFORM, version: j.version };
  return { version: j.version, sha };
}

/* On a Mac, the program must be signed by Anthropic's team (the checksum only says the download is whole). */
function signedByAnthropic(file) {
  try {
    require('node:child_process').execFileSync('/usr/bin/codesign', ['--verify', '--strict', `-R=anchor apple generic and certificate leaf[subject.OU] = "${SIGNER}"`, file], { timeout: 120000, stdio: 'ignore' });
    return true;
  } catch { return false; }
}

function versionsIn(r) {
  try { return fs.readdirSync(r).filter((n) => VERSION.test(n)).sort(cmp); } catch { return []; }
}

/* Keep `current` and the version it replaced; remove every other version folder (only digits-and-dots names). */
function prune(r, keepNames) {
  for (const n of versionsIn(r)) {
    if (keepNames.includes(n)) continue;
    try { fs.rmSync(path.join(r, n), { recursive: true, force: true }); } catch { /* the next refresh tries again */ }
  }
}

function note(r, out, now) {
  try { heldclaude.saveText(path.join(r, 'refresh.json'), JSON.stringify({ at: new Date(now).toISOString(), ...out }) + '\n', 0o600); } catch { /* best effort */ }
  return out;
}

/* One refresh. opts: { root, get (fetch), key (platform), verify (file -> bool), now, url }. Never throws. */
async function refresh(opts = {}) {
  const r = opts.root || heldclaude.root();
  const now = opts.now || Date.now();
  if (!heldclaude.isOn(r)) return { done: false, why: WHY.OFF };   // nothing read, nothing written
  const get = opts.get || fetch;
  const key = opts.key !== undefined ? opts.key : platformKey();
  const verify = opts.verify || (process.platform === 'darwin' ? signedByAnthropic : () => true);
  let text;
  try {
    const res = await get(opts.url || PASSED_URL, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return note(r, { done: false, why: WHY.NO_PASSED, status: res.status }, now);
    text = await res.text();
  } catch { return note(r, { done: false, why: WHY.NO_PASSED }, now); }
  const want = understand(text, key);
  if (want.why) return note(r, { done: false, why: want.why, version: want.version || null }, now);
  const cur = heldclaude.currentVersion(r);
  // Never older. The same version again only when its program is gone or damaged (pick would fall back for ever).
  const curWhole = (() => { try { return Boolean(cur) && require('./runners').isRunnable(path.join(r, cur, 'claude')); } catch { return false; } })();
  if (cur && (cmp(want.version, cur) < 0 || (cmp(want.version, cur) === 0 && curWhole))) return note(r, { done: false, why: WHY.HAVE, version: cur }, now);

  let tmp = null;
  try {
    fs.mkdirSync(r, { recursive: true, mode: 0o700 });
    tmp = fs.mkdtempSync(path.join(r, '.fetch-'));
    const file = path.join(tmp, 'claude');
    let res;
    try { res = await get(`${HOST}/${want.version}/${key}/claude`, { signal: AbortSignal.timeout(10 * 60000) }); } catch { res = null; }
    if (!res || !res.ok || !res.body) return note(r, { done: false, why: WHY.DOWNLOAD, version: want.version, status: res ? res.status : null }, now);
    const hash = crypto.createHash('sha256');
    const fd = fs.openSync(file, 'wx', 0o700);
    try { for await (const c of res.body) { hash.update(c); fs.writeSync(fd, c); } fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    if (hash.digest('hex') !== want.sha) return note(r, { done: false, why: WHY.CHECKSUM, version: want.version }, now);
    fs.chmodSync(file, 0o755);
    if (!verify(file)) return note(r, { done: false, why: WHY.UNSIGNED, version: want.version }, now);
    const dest = path.join(r, want.version);
    fs.rmSync(dest, { recursive: true, force: true });   // only a version newer than the held one, or the held one whose program is not whole
    fs.renameSync(tmp, dest);
    tmp = null;
    heldclaude.saveText(path.join(r, 'current'), want.version + '\n', 0o600);
    prune(r, [...new Set([want.version, ...(cur ? [cur] : [])])].slice(0, KEEP));
    return note(r, { done: true, why: WHY.DONE, version: want.version, was: cur || null }, now);
  } catch {
    return note(r, { done: false, why: WHY.WRITE, version: want.version }, now);
  } finally {
    if (tmp) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* reaped by the next refresh's sweep */ } }
    // Temp folders a killed refresh left behind (none can be in use: refreshes are serialised by `running`).
    try { for (const n of fs.readdirSync(r)) if (n.startsWith('.fetch-')) fs.rmSync(path.join(r, n), { recursive: true, force: true }); } catch { /* none */ }
  }
}

/* The board's timer: a refresh now and every 6 hours, one at a time. It costs nothing while the hold is off. */
let running = null;
function start(opts = {}) {
  const once = () => { if (!running) running = refresh(opts).catch(() => null).finally(() => { running = null; }); return running; };
  once();
  const t = setInterval(once, opts.every || EVERY_MS);
  if (t.unref) t.unref();
  return { once, stop: () => clearInterval(t) };
}

module.exports = { WHY, HOST, PASSED_URL, KEEP, platformKey, understand, refresh, start, prune };
