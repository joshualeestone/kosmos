'use strict';
/**
 * #5953: sign Meta's Muse Code in on WINDOWS, out of sight, with the same surface as the Mac's engine/musesignin.js
 * (start / status / retry / stop, the same states and fields), so Settings > AI Models and the first-run Meta row
 * drive either one unchanged. server.js picks this module on Windows.
 *
 * WHY NOT THE MAC'S WAY. The Mac runs `muse login` in a hidden tmux pane, reads the screen and presses Enter, because
 * Muse 1.4.0 only started polling after Enter. Windows has no tmux. MEASURED on Windows 11 with Muse Code
 * 1.4.6-R6000.1 (2026-10-12), with its output on pipes and a LOCAL stand-in for Meta's auth server
 * (TBH_AUTH_BASE_URL; Meta was never contacted):
 *   - with stdout a pipe, `muse login` prints plain lines and polls AT ONCE, no Enter:
 *         Open this page to sign in:
 *           https://auth.meta.com/activate?user_code=ABCD-EFGH
 *         confirm this code matches:
 *           ABCD-EFGH
 *
 *         Waiting for approval…
 *   - it opens no browser in this mode, so Kosmos opens Meta's page itself (rundll32, outside the board's job, the
 *     win32signin rule), and the screen shows the same link;
 *   - an approval prints "Logged in. Credential saved to <file>." and then mints Muse's API key; a failure after that
 *     line still exits 1. So done is exit 0 AND "Logged in.", never the words alone;
 *   - expiry prints "The login request expired before it was approved." and exits 1 (no "r then Enter" in this mode),
 *     so "Get a new code" starts a fresh `muse login` under the same sign-in id;
 *   - "The login request was denied." exits 1;
 *   - September's real sign-in (1.4.0) could not save through the default Windows store ("login succeeded but saving
 *     failed"); win32muse.museEnv sets the file store, and a save failure is still read and named.
 * Exact wording against META's server was not captured in pipe mode; the screens are matched with the Mac's
 * patterns (musesignin.SCREENS, tryOf), which were taken from the real 1.4.0 screens.
 *
 * Muse Code not installed: the start refuses with musestatus's words, as the Mac's does. Installing is its own press
 * (the #6004 route, engine/museinstall.js, which on Windows runs runners.installMuseWin32). Homer's first build put
 * the install inside this start (state 'installing'); kosmos#5953 slice 4 dropped that for main's one install press.
 *
 * Never logged: the code, the address, the credential. The sign-in lands in Muse's own file
 * (musestatus.authFile(), one per Windows user, the #3939 v1 call); Kosmos records only that its sign-in finished
 * (musestatus.markKosmosSignedIn), as on the Mac.
 */
const fs = require('node:fs');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const musestatus = require('./musestatus');
const mac = require('./musesignin');   // the shared words and parsers only; nothing of its tmux runs here

const NOT_MINE = mac.NOT_MINE;
const NOT_ON = mac.NOT_ON;
const COULD_NOT_START = mac.COULD_NOT_START;
const EXPIRED = 'The code expired before it was approved';
const DENIED = 'Meta said no to that sign-in, so it did not finish';
const UNSAVED = 'Muse Code signed in but could not save the sign-in on this computer';
const NOT_RECORDED = 'Muse Code signed in, but Kosmos could not record it on this computer';
const NOT_FINISHED = 'Muse Code signed in to Meta but could not finish setting itself up, so start the sign-in again';
const CLOSED = 'Muse Code\'s sign-in closed before it finished';
const GAVE_UP = 'The sign-in waited too long, so start it again';
const NO_EXPIRED = 'There is no expired code to replace';
const NO_FOLDER = 'Kosmos could not make a folder for the sign-in';
const UNKNOWN = 'Muse Code is showing a step Kosmos does not recognise';
/* Muse's own words on this screen (measured against the stand-in server). */
const DENIED_WORDS = /login request was denied/;
/* A cold start of the ~450 MB exe can be slow while it is first scanned; past this with no code it is named. */
const STUCK_MS = 60000;
const GIVE_UP_MS = mac.GIVE_UP_MS;   // the same 20 minutes as the Mac
const OUTPUT_CAP = 64 * 1024;
/* Meta's sign-in page is opened only on Meta's own hosts, and only a link that rides safely on rundll32's raw
   command line (win32signin.UNSAFE_ON_COMMAND_LINE). Any other address is still SHOWN, as the Mac shows it. */
const PAGE_HOSTS = Object.freeze(['meta.com', 'meta.ai', 'facebook.com']);

function pageToOpen(url) {
  let u;
  try { u = new URL(String(url || '')); } catch { return null; }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || !PAGE_HOSTS.some((h) => host === h || host.endsWith('.' + h))) return null;
  const link = u.toString();
  return require('./win32signin').UNSAFE_ON_COMMAND_LINE.test(link) ? null : link;
}

/* ---- seams ------------------------------------------------------------------------------------ */
let spawnFn = null;
let openFn = null;
let museBin = () => musestatus.installed();
/* Whether Muse is on here. A seam: until Windows has its own switch (kosmos#5953 slice 5), musestatus.enabled() is
   false on Windows, and the real-login arms below need it on. */
let isOn = () => musestatus.enabled();
let now = () => Date.now();
let stuckMs = STUCK_MS;
let giveUpMs = GIVE_UP_MS;
let killFn = null;

function logLine(what) { try { console.error('muse sign-in: ' + what); } catch { /* nothing to log to */ } }
function live(file, args) {
  const gate = require('./live-execution');
  if (gate.liveExecutionAllowed()) return true;
  gate.refuseOrWarn('win32musesignin', file, args);
  return false;
}
function killTree(child) {
  if (!child) return;
  if (killFn) { try { killFn(child); } catch { /* best effort */ } return; }
  require('./win32agy').killTree(child);
}
function openPage(link) {
  if (openFn) { try { openFn(link); } catch { /* the screen's link is the fallback */ } return; }
  require('./win32signin').openInDefaultBrowser(link);
}

/* ---- one sign-in at a time ------------------------------------------------------------------- */
/* { id, state, url, code, because, child, out, opened, ended, startedAt, giveUp, stuck } */
let S = null;

function status() {
  if (!S) return { state: 'idle' };
  const o = { id: S.id, state: S.state };
  if (S.url) o.url = S.url;
  if (S.code) o.code = S.code;
  if (S.because) o.because = S.because;
  return o;
}

function clearTimers(s) {
  if (s.giveUp) { clearTimeout(s.giveUp); s.giveUp = null; }
  if (s.stuck) { clearTimeout(s.stuck); s.stuck = null; }
}
/* The end of the sign-in (not of one try: an expired try keeps the sign-in alive for "Get a new code"). */
function end(s, state, because) {
  if (!s || s.ended) return;
  s.ended = true;
  clearTimers(s);
  s.state = state;
  s.because = because || null;
  s.url = null; s.code = null;
  if (s.child && s.alive) killTree(s.child);
  logLine('ended ' + state + (because ? ' (' + because + ')' : ''));
}

/* Read what the current try printed: the address and code, once, then Meta's page is opened. */
function seen(s) {
  if (s.ended || s.code) return;
  /* Whole lines only: a pipe can split the address mid-way, and a cut "?user_code=ABCD-EF" still looks like a code. */
  const p = mac.tryOf(s.out.slice(0, s.out.lastIndexOf('\n') + 1));
  if (!p.url || !p.code) return;
  s.url = p.url; s.code = p.code; s.state = 'code'; s.because = null;
  if (s.stuck) { clearTimeout(s.stuck); s.stuck = null; }
  const link = pageToOpen(p.url);
  if (link && !s.opened) { s.opened = true; openPage(link); }
}

/* How one try ended: exit code and everything it printed. */
function closed(s, code, text) {
  s.alive = false;
  if (s.ended) return;
  const screens = mac.SCREENS;
  if (screens.unsaved.test(text)) {
    musestatus.markSaveFailed(now());   // an older mark must not answer yes beside a failed save (the Mac rule)
    end(s, 'failed', UNSAVED); return;
  }
  if (code === 0 && screens.done.test(text)) {
    try { musestatus.markKosmosSignedIn(now()); } catch (e) { logLine('could not record the sign-in (' + ((e && e.code) || 'unknown') + ')'); end(s, 'failed', NOT_RECORDED); return; }
    end(s, 'done'); return;
  }
  if (screens.done.test(text)) { end(s, 'failed', NOT_FINISHED); return; }
  if (screens.expired.test(text)) {
    clearTimers(s);
    s.state = 'expired'; s.because = EXPIRED; s.url = null; s.code = null; s.child = null;
    /* The sign-in itself still ends on its limit if nobody asks for a new code. */
    s.giveUp = setTimeout(() => end(s, 'failed', GAVE_UP), giveUpMs);
    if (s.giveUp.unref) s.giveUp.unref();
    return;
  }
  if (DENIED_WORDS.test(text)) { end(s, 'failed', DENIED); return; }
  end(s, 'failed', CLOSED);
}

/* One `muse login` try. False when it could not be started (the sign-in is then ended with the reason). */
function launch(s, bin) {
  const args = ['login'];
  if (!live(bin, args)) { end(s, 'failed', COULD_NOT_START); return false; }
  const folder = musestatus.signinFolder();
  try { fs.mkdirSync(folder, { recursive: true }); } catch { end(s, 'failed', NO_FOLDER); return false; }
  let child;
  try {
    child = (spawnFn || spawn)(bin, args, {
      cwd: folder,
      env: require('./win32muse').museEnv(process.env, { forLogin: true }),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    logLine('could not start (' + ((e && e.code) || 'unknown') + ')');
    end(s, 'failed', COULD_NOT_START); return false;
  }
  s.child = child; s.alive = true; s.out = ''; s.opened = false;
  s.state = 'starting'; s.because = null; s.url = null; s.code = null;
  const take = (d) => { if (s.child !== child) return; if (s.out.length < OUTPUT_CAP) s.out += String(d); seen(s); };
  if (child.stdout) { child.stdout.on('data', take); child.stdout.on('error', () => {}); }
  if (child.stderr) { child.stderr.on('data', take); child.stderr.on('error', () => {}); }
  child.on('error', (e) => {
    if (s.child !== child) return;
    s.alive = false;
    logLine('could not start (' + ((e && e.code) || 'unknown') + ')');
    end(s, 'failed', COULD_NOT_START);
  });
  child.on('close', (code) => { if (s.child === child) closed(s, code, s.out); });
  clearTimers(s);
  s.stuck = setTimeout(() => { if (!s.ended && !s.code && s.state === 'starting') { s.state = 'stuck'; s.because = UNKNOWN; } }, stuckMs);
  if (s.stuck.unref) s.stuck.unref();
  s.giveUp = setTimeout(() => end(s, 'failed', GAVE_UP), giveUpMs);
  if (s.giveUp.unref) s.giveUp.unref();
  return true;
}

/** Start a sign-in (replacing any other). { ok, id } or { ok: false, because }. */
function start() {
  if (!isOn()) return { ok: false, because: NOT_ON };
  if (S && !S.ended) end(S, 'stopped');
  let inst;
  try { inst = museBin(); } catch { inst = null; }
  const s = { id: crypto.randomBytes(8).toString('hex'), state: 'starting', url: null, code: null, because: null,
    child: null, alive: false, out: '', opened: false, ended: false, startedAt: now(), giveUp: null, stuck: null };
  /* Not installed: refused with musestatus's words, and nothing is started (the install is its own press). */
  if (!inst || !inst.installed) return { ok: false, because: (inst && inst.because) || musestatus.NOT_INSTALLED_BECAUSE };
  S = s;
  if (!launch(s, inst.bin)) return { ok: false, because: s.because };
  return { ok: true, id: s.id };
}

function isMine(id) { return !!S && typeof id === 'string' && id === S.id; }

/** After "expired": a fresh `muse login` (a new code) under the same sign-in. */
function retry(id) {
  if (!isMine(id)) return { ok: false, because: NOT_MINE };
  if (S.ended || S.state !== 'expired') return { ok: false, because: NO_EXPIRED };
  let inst;
  try { inst = museBin(); } catch { inst = null; }
  if (!inst || !inst.installed) { end(S, 'failed', (inst && inst.because) || musestatus.NOT_INSTALLED_BECAUSE); return { ok: false, because: S.because }; }
  if (!launch(S, inst.bin)) return { ok: false, because: S.because };
  return { ok: true };
}

function stop(id) {
  if (!isMine(id)) return { ok: false, because: NOT_MINE };
  end(S, 'stopped');
  return { ok: true };
}

/* ---- tests ------------------------------------------------------------------------------------ */
const REAL = { museBin, now, isOn };
function setForTests(o) {
  if (o.spawn) spawnFn = o.spawn;
  if (o.open) openFn = o.open;
  if (o.museBin) museBin = o.museBin;
  if (o.enabled) isOn = o.enabled;
  if (o.now) now = o.now;
  if (o.stuckMs) stuckMs = o.stuckMs;
  if (o.giveUpMs) giveUpMs = o.giveUpMs;
  if (o.kill) killFn = o.kill;
}
function resetForTests() {
  if (S && !S.ended) end(S, 'stopped');
  S = null;
  spawnFn = null; openFn = null; killFn = null;
  ({ museBin, now, isOn } = REAL);
  stuckMs = STUCK_MS; giveUpMs = GIVE_UP_MS;
}

module.exports = { start, status, retry, stop, NOT_MINE, NOT_ON, COULD_NOT_START, EXPIRED, DENIED, UNSAVED, NOT_RECORDED, NOT_FINISHED, CLOSED, GAVE_UP, NO_EXPIRED, UNKNOWN, STUCK_MS, pageToOpen,
  setForTests, resetForTests };
