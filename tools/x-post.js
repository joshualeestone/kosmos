#!/usr/bin/env node
'use strict';
/*
 * kosmos#11479: post to the Kosmos X account, as that account, from this fleet Mac.
 *
 *   node tools/x-post.js authorize <creds.env>
 *       Prints one Authorize link (for Splinter to send Josh), then waits up to 30 minutes for the
 *       installkosmos.com/x-callback page to park X's code (chaoskosmos-site api/_xcallbackcore.js),
 *       takes it once, exchanges it HERE with the PKCE verifier and the client secret, and writes
 *       X_REFRESH_TOKEN into <creds.env>. The verifier lives only in this process.
 *   node tools/x-post.js post <creds.env> <post.txt> --approved-by <name>
 *       Refreshes the access token (X rotates the refresh token on every use, so the new one replaces
 *       the old in <creds.env>), posts the file's text, and prints only the new post's id.
 *
 * <creds.env> is passed BY PATH (`secrets-map.sh path kosmos-x-post`): KEY=value lines and # header
 * lines. It is rewritten in place, mode 600, header kept, through a temp file in the same folder.
 * Nothing here prints a code, a token or a secret. The Authorize link it prints carries `state`, and
 * whoever holds the link can take the parked code first; that code is useless without this process's
 * verifier and the client secret, so the worst case is a failed sign-in and a fresh link.
 * Nothing is posted without --approved-by: Josh sees the first drafts and says yes before any post.
 * Errors go to stderr. A lock file beside <creds.env> holds a whole `post` (refresh, save, post) and
 * `authorize`'s save: two posts racing would both spend the same refresh token. A lock left by a run
 * that is no longer alive is reported as stale for a person to delete. `authorize` refuses an X account
 * other than the expected one (X_EXPECTED_USERNAME in <creds.env>, else InstallKosmos) before saving
 * anything; that account's token is dropped, not revoked, so it stays valid on X until it expires.
 * The wait for the callback rides out a passing 429, 500 or 504 (backing off, at most 5 without a normal
 * answer between); an empty lock older than 5 s is reported stale like a dead pid's (kosmos#11481).
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const AUTHORIZE = 'https://x.com/i/oauth2/authorize';
const TOKEN = 'https://api.x.com/2/oauth2/token';
const TWEETS = 'https://api.x.com/2/tweets';
const ME = 'https://api.x.com/2/users/me';
const DEFAULT_USERNAME = 'InstallKosmos';
const CALLBACK = 'https://installkosmos.com/x-callback';
const TAKE = 'https://installkosmos.com/api/x-callback';
const SCOPES = 'tweet.read tweet.write users.read offline.access';
const MAX_POST = 280;
/** Every request gives up after this, so a hung connection cannot outlast the wait. */
const REQUEST_MS = 30 * 1000;
/** authorize waits this long, this many times, for a running post to let go of the lock before saving. */
const LOCK_WAIT_MS = 1000;
const LOCK_TRIES = 60;
/** An empty lock older than this was left by a run killed before it wrote its pid. */
const EMPTY_LOCK_MS = 5000;
/** A passing 429, 500 or 504 from the callback is waited out, up to this many in a row. */
const BLIP_LIMIT = 5;
const BLIP_MAX_WAIT_MS = 30 * 1000;

/** A word from outside (X, the callback) is printed only if it is plain words (letters, digits, spaces, dots,
 *  hyphens, at most 64), and always after this tool's own prefix, on stderr: never control bytes or a new line. */
const word = (v) => (typeof v === 'string' && /^[A-Za-z_][A-Za-z0-9_ .-]{0,63}$/.test(v) ? v : '(unrecognised)');
const handle = (v) => (typeof v === 'string' && /^[A-Za-z0-9_]{1,15}$/.test(v) ? v : '(unrecognised)');

/** Runs fn holding <creds.env>.lock; a second run refuses rather than spend the same token. A lock left
 *  by a run that has ended is reported as stale, never taken over: two runs taking it over at once could
 *  both end up holding it. */
async function withLock(file, fn) {
  const lock = fs.realpathSync(file) + '.lock';
  let fd;
  for (let tries = 0; fd === undefined; tries += 1) {
    try { fd = fs.openSync(lock, 'wx', 0o600); } catch (e) {
      if (!e || e.code !== 'EEXIST' || tries >= 3) throw e;
      let held;
      try { held = String(fs.readFileSync(lock, 'utf8')).trim(); } catch (r) { if (r && r.code === 'ENOENT') continue; throw r; }   // released meanwhile: try again
      const pid = Number(held);
      let alive = true;
      // An empty lock is a run between creating it and writing its pid (a moment), or one killed in that moment.
      if (held === '') {
        let age = 0;
        try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch (r) { if (r && r.code === 'ENOENT') continue; throw r; }   // released meanwhile: try again
        if (age > EMPTY_LOCK_MS) alive = false;
      }
      if (Number.isInteger(pid) && pid > 0) { try { process.kill(pid, 0); } catch (k) { alive = !(k && k.code === 'ESRCH'); } }
      if (alive) throw new Error('another x-post run (pid ' + (pid || '?') + ') holds ' + path.basename(lock) + '; if no x-post run is going, delete that file and run again');
      throw new Error('a stale ' + path.basename(lock) + ' is left by ' + (held === '' ? 'a run that stopped before writing its pid' : 'pid ' + pid + ', which is no longer running') + ': delete that file and run again');
    }
  }
  try { fs.writeSync(fd, String(process.pid)); fs.closeSync(fd); return await fn(); } finally { try { fs.unlinkSync(lock); } catch { /* gone */ } }
}

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function readCreds(file) {
  const vals = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (m) vals[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return vals;
}

/** Sets one KEY in the file, keeping every other line (line endings become LF). Atomic: temp file, then rename. */
function writeCred(file, key, value) {
  // Only what could break the file or be stripped on read is refused; a token is otherwise kept as X sent it.
  if (typeof value !== 'string' || !/^[^\s"'\0]+$/.test(value)) throw new Error('refusing a value with unexpected characters');
  file = fs.realpathSync(file);   // replace the file a link points at, never the link itself
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  let done = false;
  const out = lines.map((l) => { if (l.startsWith(key + '=')) { done = true; return key + '=' + value; } return l; });
  if (!done) { if (out.length && out[out.length - 1] === '') out.splice(out.length - 1, 0, key + '=' + value); else out.push(key + '=' + value); }
  const tmp = path.join(path.dirname(file), '.' + path.basename(file) + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp');
  try {
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.fchmodSync(fd, 0o600); fs.writeSync(fd, out.join('\n')); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
    try { const d = fs.openSync(path.dirname(file), 'r'); try { fs.fsyncSync(d); } finally { fs.closeSync(d); } } catch { /* not on every platform */ }
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* already gone */ }
    throw e;
  }
}

function authorizeLink(clientId, state, verifier) {
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, scope: SCOPES,
    state, code_challenge: challenge, code_challenge_method: 'S256',
  });
  return AUTHORIZE + '?' + q.toString();
}

async function tokenCall(fetchFn, creds, form) {
  // RFC 6749 2.3.1: each part form-encoded before joining.
  const enc = (v) => encodeURIComponent(v).replace(/%20/g, '+');
  const basic = Buffer.from(enc(creds.X_CLIENT_ID) + ':' + enc(creds.X_CLIENT_SECRET)).toString('base64');
  const r = await fetchFn(TOKEN, {
    method: 'POST', signal: AbortSignal.timeout(REQUEST_MS),
    headers: { authorization: 'Basic ' + basic, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  });
  let j = {};
  try { j = await r.json(); } catch { j = {}; }
  // X's own error name only (never the body: it can echo what was sent).
  if (!r.ok || typeof j.access_token !== 'string') throw new Error('token call refused: HTTP ' + r.status + (typeof j.error === 'string' ? ' ' + word(j.error) : ''));
  return j;
}

async function authorize(file, { fetchFn = fetch, say = console.log, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), waitMs = 30 * 60 * 1000, pollMs = 2000 } = {}) {
  const creds = readCreds(file);
  if (!creds.X_CLIENT_ID || !creds.X_CLIENT_SECRET) throw new Error('the creds file has no X_CLIENT_ID or X_CLIENT_SECRET');
  const state = b64url(crypto.randomBytes(32));
  const verifier = b64url(crypto.randomBytes(48));
  say('Authorize link (send to the person signed in as the Kosmos X account):');
  say(authorizeLink(creds.X_CLIENT_ID, state, verifier));
  say('waiting up to ' + Math.round(waitMs / 60000) + ' min for the callback');
  const end = Date.now() + waitMs;
  let tries = 0; let failed = 0; let blips = 0; let erred = 0;
  while (Date.now() < end) {
    let r = null;
    tries += 1;
    try { r = await fetchFn(TAKE, { method: 'POST', signal: AbortSignal.timeout(REQUEST_MS), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state }) }); } catch { r = null; failed += 1; }
    if (r && r.status === 200) {
      let j = null;
      try { j = await r.json(); } catch { j = null; }
      if (j && typeof j.error === 'string') throw new Error('X said the sign-in did not go ahead: ' + word(j.error));
      if (!j || typeof j.code !== 'string') throw new Error('the callback answered 200 without a code');
      let t;
      try {
        t = await tokenCall(fetchFn, creds, { grant_type: 'authorization_code', code: j.code, redirect_uri: CALLBACK, code_verifier: verifier, client_id: creds.X_CLIENT_ID });
      } catch (e) {
        if (e && /^token call refused/.test(e.message)) throw e;
        throw new Error('no answer from X to the code exchange; the code is spent, start again for a new link');
      }
      if (typeof t.refresh_token !== 'string') throw new Error('X gave no refresh token: is offline.access in the app\'s scopes?');
      // Which account said yes: anyone can open the link signed in as anyone.
      let me = null;
      try {
        const m = await fetchFn(ME, { signal: AbortSignal.timeout(REQUEST_MS), headers: { authorization: 'Bearer ' + t.access_token } });
        const mj = await m.json();
        me = mj && mj.data && typeof mj.data.username === 'string' ? mj.data.username : null;
      } catch { me = null; }
      const want = (creds.X_EXPECTED_USERNAME || '').trim().replace(/^@\s*/, '') || DEFAULT_USERNAME;
      if (!me) throw new Error('could not read which X account signed in, so nothing was saved: start again');
      if (me.toLowerCase() !== want.toLowerCase()) throw new Error('the link was approved by @' + handle(me) + ', not @' + handle(want) + ': nothing was saved; start again signed in as @' + handle(want));
      if (typeof t.scope !== 'string') throw new Error('X did not say which permissions it granted, so nothing was saved: start again');
      const got = t.scope.split(/\s+/);
      const missing = SCOPES.split(' ').filter((w) => !got.includes(w));
      if (missing.length) throw new Error('X granted no ' + missing.join(', ') + ': nothing was saved; check the app\'s permissions on X, then start again');
      // A post holds the lock for seconds; the code is already spent, so wait for it rather than lose the approval.
      for (let i = 0; ; i += 1) {
        try { await withLock(file, async () => writeCred(file, 'X_REFRESH_TOKEN', t.refresh_token)); break; } catch (e) {
          if (!(e && /^another x-post run/.test(e.message)) || i >= LOCK_TRIES) {
            throw new Error('the approval went through but its token could not be saved (' + (e && e.message) + '); the code is spent: start again for a new link');
          }
          await sleep(LOCK_WAIT_MS);
        }
      }
      const scope = /^[a-z.]+( [a-z.]+)*$/.test(t.scope) ? t.scope : '(unrecognised)';
      say('Connected as @' + handle(me) + ': X_REFRESH_TOKEN written to the creds file (scopes: ' + scope + ')');
      return true;
    }
    if (r && r.status === 410) throw new Error('the code arrived but went stale before it was taken: start again');
    if (r && [429, 500, 504].includes(r.status)) {
      blips += 1;
      if (r.status !== 429) {   // a 429 is refused before the callback takes anything
        // A 500 or 504 may come after the callback took the code; then only 404s follow, so say so now.
        if (!erred) say('the callback answered HTTP ' + r.status + '; if no code arrives in a minute or two, start again for a new link');
        erred += 1;
      }
      if (blips > BLIP_LIMIT) throw new Error('the callback answered HTTP 429/500/504 ' + blips + ' times with no normal answer between (last: ' + r.status + ')' + (erred ? ': the link may have been used, start again for a new one' : ': start again later'));
    } else if (r && r.status !== 404 && r.status !== 503) throw new Error('the callback answered HTTP ' + r.status);
    else if (r) blips = 0;
    // Back off while the callback is erroring: 2, 4, 8, 16, 30 s at the default poll, so the five allowed cover
    // about a minute of a rate limit rather than ten seconds.
    await sleep(blips ? Math.min(BLIP_MAX_WAIT_MS, pollMs * 2 ** (blips - 1)) : pollMs);
  }
  if (tries > 0 && failed === tries) throw new Error('the callback could not be reached at all during the wait (' + failed + ' tries): check the network, then start again');
  // A request that threw, or one the callback answered 500/504, may have taken the code and lost the answer.
  const lost = failed + erred;
  throw new Error('no code arrived within the wait (nobody used the link' + (lost ? ', or a lost answer took it: ' + lost + (lost === 1 ? ' try' : ' tries') + ' failed or errored' : '') + '): start again for a new one');
}

async function post(file, textFile, approvedBy, { fetchFn = fetch, say = console.log } = {}) {
  if (typeof approvedBy !== 'string' || !approvedBy.trim()) throw new Error('refusing to post without --approved-by <name>: Josh approves drafts first');
  if (/[\x00-\x1f\x7f]/.test(approvedBy)) throw new Error('refusing an --approved-by name with control characters');
  const text = fs.readFileSync(textFile, 'utf8').replace(/^\uFEFF/, '').replace(/\s+$/, '');
  if (!text) throw new Error('the post file is empty');
  // A plain code-point count: stricter than X's for links and joined emoji, looser for CJK and single
  // emoji. A post X refuses can be sent again: the rotated token is saved before the post goes out.
  if ([...text].length > MAX_POST) throw new Error('the post is ' + [...text].length + ' characters; this tool sends at most ' + MAX_POST);
  return withLock(file, () => postLocked(file, text, approvedBy, fetchFn, say));
}

async function postLocked(file, text, approvedBy, fetchFn, say) {
  const creds = readCreds(file);
  if (!creds.X_CLIENT_ID || !creds.X_CLIENT_SECRET) throw new Error('the creds file has no X_CLIENT_ID or X_CLIENT_SECRET');
  if (!creds.X_REFRESH_TOKEN) throw new Error('no X_REFRESH_TOKEN yet: run authorize first');
  let t;
  try {
    t = await tokenCall(fetchFn, creds, { grant_type: 'refresh_token', refresh_token: creds.X_REFRESH_TOKEN, client_id: creds.X_CLIENT_ID });
  } catch (e) {
    if (e && /^token call refused/.test(e.message)) throw e;
    throw new Error('no answer from X to the token refresh: the saved refresh token may be spent; if the next post says invalid_grant, run authorize again');
  }
  // The old refresh token is spent the moment X answers: save the new one before anything else can fail.
  if (typeof t.refresh_token === 'string') {
    try { writeCred(file, 'X_REFRESH_TOKEN', t.refresh_token); } catch (e) {
      throw new Error('X rotated the refresh token but the new one could not be saved (' + (e && e.code ? e.code : 'refused') + '): the old one is spent, run authorize again');
    }
  }
  let r;
  try {
    r = await fetchFn(TWEETS, { method: 'POST', signal: AbortSignal.timeout(REQUEST_MS), headers: { authorization: 'Bearer ' + t.access_token, 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
  } catch {
    throw new Error('no answer from X to the post, so it may or may not be up: look at the account before posting again');
  }
  let j = {};
  try { j = await r.json(); } catch { j = {}; }
  const id = j && j.data && j.data.id;
  if (!r.ok || typeof id !== 'string') throw new Error('X refused the post: HTTP ' + r.status + (j && typeof j.title === 'string' ? ' ' + word(j.title) : ''));
  if (!/^[0-9]{1,30}$/.test(id)) throw new Error('X answered with an id this tool does not recognise');
  say('posted ' + id + ' (approved by ' + approvedBy.trim() + ')');
  return id;
}

module.exports = { authorize, post, readCreds, writeCred, authorizeLink, CALLBACK, SCOPES };

if (require.main === module) {
  const args = process.argv.slice(2);
  const [verb, file, a, b, c] = args;
  const usage = 'usage: x-post.js authorize <creds.env> | post <creds.env> <post.txt> --approved-by "<name>"';
  let run;
  if (verb === 'authorize' && file && args.length === 2) run = authorize(file);
  else if (verb === 'post' && file && a && b === '--approved-by' && args.length === 5) run = post(file, a, c);
  else { console.error(usage); process.exit(2); }
  // exitCode, not exit(): stdout to a pipe is asynchronous, and the printed post id must not be dropped.
  run.then(() => { process.exitCode = 0; }, (e) => { console.error('x-post: ' + (e && e.message)); process.exitCode = 1; });
}
