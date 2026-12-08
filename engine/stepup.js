'use strict';
/* kosmos#8728: which remote sessions have typed the account's second step on this board.
 *
 * A window opened from another of the person's computers is let in by that computer's ticket, so the Kosmos+ gate has no
 * sign-in to vouch for and every gated route refused it with nothing the person could do there. Here the person types the
 * second step on the page that was refused: this computer asks Kosmos+, under its own key, whether the code is right
 * (remote.macRequest; nothing is minted, kosmos-relay coordinator/src/stepup.rs), and a right one is remembered for that
 * one session.
 *
 * kosmos#9852 (Josh 2026-12-03): one ask holds for the WINDOW'S SESSION, not ten minutes. The board never hears a session
 * end; it does not need to. Read from kosmos-relay crates/tunnel at fe5f45d6d9 (Ice Cream Kitty): the gate's id is a hash
 * of a cookie minted fresh for every session, so it is never used again, and a session that has ended (Log out, Remove,
 * Sign out everywhere, an unpairing, a new pairing, its expiry) is shown the gate's own page and nothing of it is
 * forwarded here. So an entry whose id stops arriving is simply never asked for again, and a new window is a new id that
 * was never raised. The ceiling, HELD_MS, is the longest a window from another computer can live (24 hours from its
 * opening, PEER_SESSION_TTL_SECS there); it bounds any other kind of session whose id is ever raised. Not sliding.
 * One case no ceiling fixes: a sign-out done elsewhere while this computer cannot reach Kosmos+ is not heard, and the
 * gate itself keeps letting that session in until it is.
 *
 * FRESH_MS, ten minutes, is still asked by a caller for which one ask a day is too little (letting in another device).
 *
 * kosmos#9852 (Josh's ruling of 11-19, "A full sign in should basically hold forever", and Splinter 12-08 09:28: long and
 * rolling): a right code also TRUSTS THE BROWSER that typed it, for TRUSTED_MS (thirty days) from its last use, slid by
 * each use. The trust is the hash of the random cookie this browser already holds, kept on disk (TRUSTED_FILE, mode 600)
 * so an update or a restart does not ask again, and it is read only:
 *   - for a request the Kosmos+ gate let in with a session of its own (SESSION_HEADER), so the cookie alone, from
 *     anywhere else, is worth nothing: a window exists only if one of the account's own computers minted its ticket;
 *   - for a caller that takes the day's hold (never one that asks FRESH_MS: letting in a device, what outlives the window);
 *   - never on a time-bounded route (server.js asks for none of those here).
 * KILL SWITCH, from any of the account's computers: Sign out everywhere, or a second-step reset (which Kosmos+ treats
 * as one), ends every gate session issued before it on every computer, and the trust is read only inside a gate
 * session. A session admitted after that is a fresh full sign-in, which passes these routes without the trust, or a
 * window from a ticket minted after it. Read from kosmos-relay (coordinator tests kosmos_r03_a_reset_ends_every_
 * session_issued_before_it and a_handoff_is_refused_after_sign_out_everywhere_4779; gate test a_session_issued_before_
 * the_account_signed_out_everywhere_is_refused_4803), not measured across two computers here.
 * The cookie's own life is longer than the trust (COOKIE_MAX_AGE_S), so the server's record is what ends it. What ends it
 * early: thirty days unused; resetting the second step from this computer; the Remove button on this computer's Devices list, forgetting this computer, or signing
 * it in to an account, each of which forgets every trusted browser (forgetTrusted; windows that already typed a code
 * keep their own day, as before); a new code typed in a trusted browser, which ends its previous cookie's trust;
 * and, at the gate, Sign out everywhere or removing the laptop, after which no window from it is let in until it signs in
 * again with its second step.
 *
 * Remembered beside two things, and both must match: the gate's own id for the session (SESSION_HEADER, which the gate
 * writes over any visitor's copy) and a random value only this browser holds (an HttpOnly cookie). The raised session
 * itself is in memory only, so a restart drops it; the trusted browser below is kept on disk. What a raised session may do is server.js's decision (never a time-bounded route).
 */
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

const SESSION_HEADER = 'x-kosmos-session-id';
const CAPABILITY = 'session-id';
const COOKIE = '__Host-kosmos_stepup';
const HELD_MS = 24 * 60 * 60 * 1000;   // the ceiling; see above
const TRUSTED_MS = 30 * 24 * 60 * 60 * 1000;   // kosmos#9852: a trusted browser, from its last use
const COOKIE_MAX_AGE_S = 400 * 24 * 60 * 60;   // longer than the trust: the record on disk decides, not the cookie
const TRUSTED_SAVE_EVERY_MS = 60 * 60 * 1000;   // a use moves the record on disk at most hourly
const MAX_TRUSTED = 200;
const FRESH_MS = 10 * 60 * 1000;
const PENDING_SLACK_MS = 30 * 1000;   // a challenge this close to its end is not offered again
const MAX_KEPT = 200;
const START = '/v1/mac/step-up/start';
const VERIFY = '/v1/mac/step-up/verify';

const raised = new Map();    // session id -> { hash, at, until }
let trusted = null;          // cookie hash (hex) -> { at: when trusted, last: last use, saved: last written }; read on first use
let forgets = 0;             // bumped by forgetTrusted, so a code checked across a forget does not trust its browser
const pending = new Map();   // session id -> { challenge, second, sentTo, until }
const busy = new Set();      // session ids with a start or a verify out

/* The gate's id for this session, or null. Exactly one plain value: Node joins repeated headers with ", ". */
function sessionOf(headers) {
  const v = headers && headers[SESSION_HEADER];
  return typeof v === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(v) ? v : null;
}
/* The cookie's value, or null when it is missing, malformed or sent twice. */
function cookieOf(headers) {
  const raw = headers && headers.cookie;
  if (typeof raw !== 'string') return null;
  const got = [...raw.matchAll(/(?:^|;)\s*__Host-kosmos_stepup=([^;]*)/g)].map((m) => m[1].trim());
  return got.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(got[0]) ? got[0] : null;
}
const hashOf = (v) => crypto.createHash('sha256').update(v).digest();

/* kosmos#9852: the trusted browsers' file, beside this board's other data. Required lazily: store resolves its root on
   first use, and a test's sandbox is set before that. */
function trustedFile() { return path.join(require('./store').ROOT, 'remote-stepup-trusted.json'); }
function loadTrusted() {
  if (trusted) return trusted;
  trusted = new Map();
  try {
    const got = JSON.parse(fs.readFileSync(trustedFile(), 'utf8'));
    if (got && typeof got === 'object' && !Array.isArray(got)) {
      for (const [k, v] of Object.entries(got)) {
        if (trusted.size >= MAX_TRUSTED) break;   // a hand-edited or damaged file: the first MAX_TRUSTED, no more
        if (/^[0-9a-f]{64}$/.test(k) && v && Number.isSafeInteger(v.at) && Number.isSafeInteger(v.last)) trusted.set(k, { at: v.at, last: v.last, saved: v.last });
      }
    }
  } catch { /* none yet, or unreadable: nobody is trusted, which only asks for a code */ }
  return trusted;
}
function saveTrusted() {
  const out = {};
  for (const [k, v] of trusted) out[k] = { at: v.at, last: v.last };
  try {
    fs.mkdirSync(path.dirname(trustedFile()), { recursive: true, mode: 0o700 });
    require('./securewrite').writeSecret(trustedFile(), JSON.stringify(out), 0o600, { atomicOnly: true });
  }
  catch (e) { process.stderr.write('stepup: could not save the trusted browsers (' + String(e && e.message) + '); a restart asks again\n'); }
}
function trust(hashHex, now) {
  const t = loadTrusted();
  for (const [k, v] of t) if (!(now - v.last < TRUSTED_MS) || v.last - now > 60 * 1000) t.delete(k);
  t.delete(hashHex);
  while (t.size >= MAX_TRUSTED) t.delete(t.keys().next().value);   // the oldest
  t.set(hashHex, { at: now, last: now, saved: now });
  saveTrusted();
}
function untrust(hashHex) {
  const t = loadTrusted();
  if (t.delete(hashHex)) saveTrusted();
}
/* Whether this cookie's browser is trusted now; a use slides it. */
function trustedNow(cookie, now) {
  const t = loadTrusted();
  const k = hashOf(cookie).toString('hex');
  const v = t.get(k);
  if (!v) return false;
  // Unused too long, or stamped ahead of this clock (a clock set back must not stretch it): forgotten.
  if (!(now - v.last < TRUSTED_MS) || v.last - now > 60 * 1000) { t.delete(k); saveTrusted(); return false; }
  v.last = Math.max(v.last, now);
  if (now - v.saved >= TRUSTED_SAVE_EVERY_MS) { v.saved = now; saveTrusted(); }
  return true;
}
/* Forget every trusted browser. Callers: the Remove button, Forget, signin-register, setup-complete and second-reset
   (server.js), and every change of this computer's identity (engine/remote.js forgetPendingSnapshot). */
function forgetTrusted() {
  forgets += 1;
  trusted = new Map();
  try { fs.rmSync(trustedFile(), { force: true }); } catch (e) { process.stderr.write('stepup: could not remove the trusted browsers file (' + String(e && e.message) + ')\n'); saveTrusted(); }
}
function prune(map, now) {
  for (const [k, v] of map) if (!(v.until > now)) map.delete(k);
  while (map.size >= MAX_KEPT) map.delete(map.keys().next().value);   // the oldest
}
/* Whether this request's session typed a right code here and is still held. `within` asks for a code no older than
   that many milliseconds (FRESH_MS), for a caller that wants it recent. */
function passes(headers, now = Date.now(), within = HELD_MS) {
  const sid = sessionOf(headers);
  const cookie = cookieOf(headers);
  const kept = sid && cookie ? raised.get(sid) : null;
  /* kosmos#9852: a browser that typed a code in an earlier window, for a caller content with the day's hold. Only with
     a gate session of its own (sid) and the cookie. */
  if (!kept) return Boolean(sid && cookie && within >= HELD_MS && trustedNow(cookie, now));
  // A clock set back must not stretch it: no entry may claim more than its whole life.
  if (!(kept.until > now) || kept.until - now > HELD_MS) {
    raised.delete(sid);
    return Boolean(cookie && within >= HELD_MS && trustedNow(cookie, now));   // kosmos#9852: the browser may still be trusted
  }
  if (!(now - kept.at < within)) return false;   // too old for this caller only: the entry stays
  return crypto.timingSafeEqual(kept.hash, hashOf(cookie));
}
function setCookie(value) {
  return COOKIE + '=' + value + '; Path=/; Max-Age=' + COOKIE_MAX_AGE_S + '; HttpOnly; Secure; SameSite=Strict';
}

const UNREACHED = 'Kosmos+ could not be reached to check a code. Try again in a minute.';
const UPDATE = 'Update Kosmos on this computer first: its Kosmos+ connector cannot check a code here yet.';
const NO_SECOND = 'Your Kosmos+ account has no second step yet, so there is no code to enter. Add one on your account page at login.kosmosplus.com, then try again.';
const WAIT = 'A code is already being checked. Give it a moment.';
/* Kosmos+'s words as a sentence of their own on the screen. */
// The sign-in page's "choose the authenticator app" is a choice this dialog does not have.
const sentence = (t) => /choose the authenticator app/i.test(t) ? 'Texts cannot be sent or checked just now. Try again later, or do this at the computer itself.' : t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.');
/* What a refused mac-request says to the person. A connector from before these routes refuses to sign them. */
function refusedWords(r) {
  if (/does not sign/.test(String((r && r.because) || ''))) return UPDATE;
  if (r && r.refusal && [400, 403, 429].includes(r.refusal.status) && r.because) {
    // The connector's own line: "Error: Kosmos+ refused this computer: <the sentence> (HTTP 429 on /v1/...)".
    const said = String(r.because).replace(/^Error:\s*/, '').replace(/^Kosmos\+ refused this \S+:\s*/, '').replace(/\s*\(HTTP \d{3} on [^)]*\)\s*$/, '').trim();
    if (said) return sentence(said);
  }
  return UNREACHED;
}

/* Begin: which second step, and a text sent when it is one. `again` asks for a new one. Never throws. */
async function start(headers, { macRequest, again = false, now = Date.now } = {}) {
  const sid = sessionOf(headers);
  if (!sid) return { ok: false, because: UPDATE };
  if (busy.has(sid)) return { ok: false, because: WAIT };
  const kept = pending.get(sid);
  if (kept && !again && kept.until - now() > PENDING_SLACK_MS) return { ok: true, second: kept.second, sentTo: kept.sentTo };
  busy.add(sid);
  try {
    const r = await macRequest('POST', START, {});
    if (!r || !r.ok) return { ok: false, because: refusedWords(r) };
    const d = r.data || {};
    if (d.second === null) return { ok: false, because: NO_SECOND, noSecond: true };
    if ((d.second !== 'totp' && d.second !== 'sms') || typeof d.challenge !== 'string' || !d.challenge) return { ok: false, because: UNREACHED };
    const secs = Number.isSafeInteger(d.expires_in) && d.expires_in > 0 && d.expires_in <= 3600 ? d.expires_in : 600;
    const entry = { challenge: d.challenge, second: d.second, sentTo: typeof d.sent_to === 'string' ? d.sent_to.slice(0, 40) : null, until: now() + secs * 1000 };
    pending.delete(sid);
    prune(pending, now());
    pending.set(sid, entry);
    return { ok: true, second: entry.second, sentTo: entry.sentTo };
  } catch { return { ok: false, because: UNREACHED }; } finally { busy.delete(sid); }
}
/* Check one code. A right one answers with the cookie to set; `over` says a new code must be asked for. Never throws. */
async function verify(headers, code, { macRequest, now = Date.now } = {}) {
  const sid = sessionOf(headers);
  if (!sid) return { ok: false, because: UPDATE, over: true };
  const typed = String(code === undefined || code === null ? '' : code).replace(/\s+/g, '');
  if (!/^[0-9]{4,10}$/.test(typed)) return { ok: false, because: 'Enter the digits of the code.', over: false };
  const kept = pending.get(sid);
  if (!kept || !(kept.until > now())) { pending.delete(sid); return { ok: false, because: 'That code has expired. Ask for a new one.', over: true }; }
  if (busy.has(sid)) return { ok: false, because: WAIT, over: false };
  busy.add(sid);
  const forgetsBefore = forgets;
  try {
    const r = await macRequest('POST', VERIFY, { challenge: kept.challenge, code: typed });
    if (!r || !r.ok) return { ok: false, because: refusedWords(r), over: false };
    const d = r.data || {};
    if (d.ok !== true) {
      if (d.over === true) pending.delete(sid);
      return { ok: false, because: typeof d.because === 'string' && d.because ? sentence(d.because) : 'That code is not right.', over: d.over === true };
    }
    pending.delete(sid);
    const value = crypto.randomBytes(32).toString('base64url');
    raised.delete(sid);   // so a second code in one session is the newest entry, not the first one pruned
    prune(raised, now());
    raised.set(sid, { hash: hashOf(value), at: now(), until: now() + HELD_MS });
    // kosmos#9852: and the browser, for thirty days from its last use. The cookie this browser sent with the code is
    // replaced by the new one, so its trust ends here (a copy of the old cookie must not outlive the browser's own).
    const before = cookieOf(headers);
    if (before) untrust(hashOf(before).toString('hex'));
    // A forget while the code was being checked (Remove, Forget, a new account, a second-step reset) wins: this window
    // keeps its own day, and the browser is not trusted.
    if (forgets === forgetsBefore) trust(hashOf(value).toString('hex'), now());
    return { ok: true, cookie: setCookie(value) };
  } catch { return { ok: false, because: UNREACHED, over: false }; } finally { busy.delete(sid); }
}
function resetForTests() { raised.clear(); pending.clear(); busy.clear(); trusted = null; }

module.exports = { SESSION_HEADER, CAPABILITY, UPDATE, COOKIE, HELD_MS, FRESH_MS, TRUSTED_MS, sessionOf, passes, start, verify, forgetTrusted, trustedFile, resetForTests };
