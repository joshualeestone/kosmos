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
const ADDRESS = /^[^\s@<>"']{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const LOG_LINE = /OAuth: authenticated successfully as (\S+)\s*$/m;

let homeForTests = null;
function home() {
  if (homeForTests) return homeForTests;
  if (require('./live-execution').inTestRun()) return null;   // a test never reads the person's own agy folder (their address)
  return path.join(os.homedir(), '.gemini', 'antigravity-cli');
}
function setHomeForTests(dir) { homeForTests = dir || null; }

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

function head(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(LOG_HEAD_BYTES);
    return buf.subarray(0, fs.readSync(fd, buf, 0, LOG_HEAD_BYTES, 0)).toString('utf8');
  } finally { fs.closeSync(fd); }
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
  try {
    const logDir = path.join(dir, 'log');
    logs = fs.readdirSync(logDir).filter((n) => /^cli-.*\.log$/.test(n))
      .map((n) => { const f = path.join(logDir, n); try { return { f, at: fs.statSync(f).mtimeMs }; } catch { return null; } })
      .filter(Boolean).sort((a, b) => b.at - a.at).slice(0, LOGS_READ);
  } catch { logs = []; }
  for (const l of logs) {
    try { const email = fromLog(head(l.f)); if (email) return { email, source: 'log' }; } catch { /* next */ }
  }
  return null;
}

/**
 * Whether agy's NEWEST run signed in (its newest log names the account it authenticated as). Stricter than read(): one
 * log only, so a run that did not sign in is never outvoted by an older one that did. engine/agyusage.js asks this
 * before it starts a usage reading on a computer where agy keeps its sign-in in the keychain and so has no token file.
 */
function newestRunSignedIn() {
  const dir = home();
  if (!dir) return false;
  try {
    const logDir = path.join(dir, 'log');
    let newest = null;
    for (const n of fs.readdirSync(logDir)) {
      if (!/^cli-.*\.log$/.test(n)) continue;
      const f = path.join(logDir, n);
      let at; try { at = fs.statSync(f).mtimeMs; } catch { continue; }
      if (!newest || at > newest.at) newest = { f, at };
    }
    return !!(newest && fromLog(head(newest.f)));
  } catch { return false; }
}

module.exports = { read, newestRunSignedIn, fromToken, fromLog, setHomeForTests, LOGS_READ };
