'use strict';
/**
 * kosmos#9809: which Google account Antigravity (agy) is signed in as on this computer.
 *
 * Josh, 12-03: he pressed connect for Gemini, was never asked for an account, and concluded it had failed. agy had
 * been signed in for weeks with one of his accounts, and nothing in Kosmos said which.
 *
 * agy keeps its sign-in in the system keychain, and only when it cannot reach the keychain in a file beside its
 * settings (measured 12-03: the file was absent while all of that day's runs said "authenticated via keyring"; agy's
 * own changelog names the file as the fallback). Kosmos never reads the keychain: that can put a password dialog in
 * front of the person. So the address comes from what agy itself leaves readable, newest fact first:
 *   1. the fallback token file, when it exists: its id_token's payload names the address;
 *   2. agy's own log: every start writes "OAuth: authenticated successfully as <address>". The newest logs are read,
 *      newest first, and the first one that names an address answers.
 * Neither readable: null, and the row shows no address. Never the Gemini CLI's google_accounts.json (another tool's
 * sign-in, which can be a different account).
 *
 * The answer is only ever shown beside a sign-in agystatus already holds; this module does not say whether agy is
 * signed in. The address is never logged and never leaves /api/accounts and the sign-in's own answers.
 * No date is returned: the token's issue time exists only in the fallback file and may move when agy refreshes it
 * (unmeasured), so "since when" would be a guess.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LOGS_READ = 5;                 // the newest logs looked at
const LOG_HEAD_BYTES = 64 * 1024;    // agy writes its sign-in lines in a run's first second
const LOG_TAIL_BYTES = 64 * 1024;    // and again when a long session signs in a second time (the hidden sign-in's own run)
/* agy names a run's log for the second it STARTED (measured: cli-20261203_095315.log). Logs are ordered by that, not by
   when they were last written (review 1): a run that began earlier as one account and is still writing would
   otherwise outrank the newer run that signed in as another, and the row would name the account just left. */
const LOG_NAME = /^cli-(\d{8}_\d{6})\.log$/;
const ADDRESS = /^[^\s@<>"']{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const LOG_LINE = /OAuth: authenticated successfully as (\S+)\s*$/m;

let homeForTests = null;
function home() {
  if (homeForTests) return homeForTests;
  if (require('./live-execution').inTestRun()) return null;   // a test never reads the person's own agy folder (their address)
  return path.join(os.homedir(), '.gemini', 'antigravity-cli');
}
function setHomeForTests(dir) { homeForTests = dir || null; signedOutAfter = null; }
/* #9809 review 7: after Kosmos saw agy signed out ("Use a different account"), the logs that existed then say who WAS
   signed in. The hidden sign-in's own log began as the account that was left, and whether agy writes the new account
   into it is not measured; so those logs name nobody from then on, and the row shows an address again only from a
   run that started later (the check that confirms the new sign-in is one). Kept in memory: a board restart forgets
   it, by which time that later run's log exists. */
let signedOutAfter = null;   // the newest log's name when agy was seen signed out, or null
function noteSignedOut() {
  const dir = home();
  if (!dir) return;
  try { const newest = logsNewestFirst(path.join(dir, 'log'))[0]; signedOutAfter = newest ? path.basename(newest) : ''; } catch { signedOutAfter = ''; }
}
const sinceSignOut = (f) => signedOutAfter === null || path.basename(f) > signedOutAfter;

function clean(address) {
  const a = typeof address === 'string' ? address.trim() : '';
  return ADDRESS.test(a) ? a : null;
}

/** The address in a token file's text (JSON with an id_token), or null. Reads the payload only; verifies nothing. */
function fromToken(text) {
  let j;
  try { j = JSON.parse(text); } catch { return null; }
  const parts = j && typeof j.id_token === 'string' ? j.id_token.split('.') : [];
  if (parts.length !== 3) return null;
  try { return clean(JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).email); } catch { return null; }
}

/** The address in one agy log's text, or null. The LAST such line wins (a run that signs in again names the new one). */
function fromLog(text) {
  let found = null;
  for (const line of String(text).split('\n')) {
    const m = LOG_LINE.exec(line);
    if (m) found = clean(m[1]) || found;
  }
  return found;
}

/* A log's first and last stretch (the whole file when it is small). fromLog takes the LAST sign-in line in it. */
function head(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(LOG_HEAD_BYTES);
    /* Review 3: a file both stretches cover is read whole, so no line in it is lost to a stretch's edge. */
    if (size <= LOG_HEAD_BYTES + LOG_TAIL_BYTES) {
      const all = Buffer.alloc(size);
      return wholeLines(all.subarray(0, fs.readSync(fd, all, 0, size, 0)).toString('utf8'));
    }
    let text = buf.subarray(0, fs.readSync(fd, buf, 0, LOG_HEAD_BYTES, 0)).toString('utf8');
    if (size > LOG_HEAD_BYTES) {
      /* Only whole lines (review 2): a line cut where a stretch ends would end early, and an address cut there
         ("someone@example.co") would be shown as the account. The head loses its last partial line; the tail is read
         from one byte earlier and loses everything up to its first line end, so a line that begins exactly at the
         tail's start is kept. */
      text = text.slice(0, text.lastIndexOf('\n') + 1);
      const n = Math.min(LOG_TAIL_BYTES + 1, size - LOG_HEAD_BYTES + 1);
      const tail = Buffer.alloc(n);
      const t = tail.subarray(0, fs.readSync(fd, tail, 0, n, size - n)).toString('utf8');
      const nl = t.indexOf('\n');
      text += nl === -1 ? '' : t.slice(nl + 1);
    }
    return wholeLines(text);
  } finally { fs.closeSync(fd); }
}
/* Only lines agy has finished writing (review 3): a last line with no line end yet may be an address still being
   written, and would be shown as a shorter one. */
function wholeLines(text) { return text.slice(0, text.lastIndexOf('\n') + 1); }
/* agy's logs in a folder, newest STARTED first. Only names agy itself writes. */
function logsNewestFirst(logDir) {
  return fs.readdirSync(logDir).filter((n) => LOG_NAME.test(n)).sort().reverse().map((n) => path.join(logDir, n));
}

/** { email, source: 'token' | 'log' } for the account agy is signed in as, or null when nothing readable says. */
function read() {
  const dir = home();
  if (!dir) return null;
  try {
    const email = fromToken(fs.readFileSync(path.join(dir, 'antigravity-oauth-token'), 'utf8'));
    if (email) return { email, source: 'token' };
  } catch { /* the usual case: agy keeps it in the keychain */ }
  let logs = [];
  try { logs = logsNewestFirst(path.join(dir, 'log')).slice(0, LOGS_READ).filter(sinceSignOut); } catch { logs = []; }
  for (const f of logs) {
    try { const email = fromLog(head(f)); if (email) return { email, source: 'log' }; } catch { /* next */ }
  }
  return null;
}

/**
 * Whether agy's NEWEST run signed in (its newest log names the account it authenticated as). Stricter than read(): one
 * log only, so a run that did not sign in is never outvoted by an older one that did. engine/agyusage.js asks this
 * before it starts a usage reading on a computer where agy keeps its sign-in in the keychain and so has no token file.
 * It cannot see a sign-OUT in the log: agy writes nothing there when /logout runs (measured 12-03). A sign-out Kosmos
 * itself saw is remembered (noteSignedOut), and the logs from before it answer no; one done outside Kosmos still
 * answers yes here.
 */
function newestRunSignedIn() {
  const dir = home();
  if (!dir) return false;
  try {
    const newest = logsNewestFirst(path.join(dir, 'log'))[0];
    return !!(newest && sinceSignOut(newest) && fromLog(head(newest)));
  } catch { return false; }
}

module.exports = { read, newestRunSignedIn, noteSignedOut, fromToken, fromLog, setHomeForTests, LOGS_READ };
