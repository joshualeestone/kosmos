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
 * Remembered beside two things, and both must match: the gate's own id for the session (SESSION_HEADER, which the gate
 * writes over any visitor's copy) and a random value only this browser holds (an HttpOnly cookie). In memory only: a
 * restart asks again. What a raised session may do is server.js's decision (never a time-bounded route).
 */
const crypto = require('node:crypto');

const SESSION_HEADER = 'x-kosmos-session-id';
const CAPABILITY = 'session-id';
const COOKIE = '__Host-kosmos_stepup';
const HELD_MS = 24 * 60 * 60 * 1000;   // the ceiling; see above
const FRESH_MS = 10 * 60 * 1000;
const PENDING_SLACK_MS = 30 * 1000;   // a challenge this close to its end is not offered again
const MAX_KEPT = 200;
const START = '/v1/mac/step-up/start';
const VERIFY = '/v1/mac/step-up/verify';

const raised = new Map();    // session id -> { hash, at, until }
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
  if (!kept) return false;
  // A clock set back must not stretch it: no entry may claim more than its whole life.
  if (!(kept.until > now) || kept.until - now > HELD_MS) { raised.delete(sid); return false; }
  if (!(now - kept.at < within)) return false;   // too old for this caller only: the entry stays
  return crypto.timingSafeEqual(kept.hash, hashOf(cookie));
}
function setCookie(value) {
  return COOKIE + '=' + value + '; Path=/; Max-Age=' + (HELD_MS / 1000) + '; HttpOnly; Secure; SameSite=Strict';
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
    return { ok: true, cookie: setCookie(value) };
  } catch { return { ok: false, because: UNREACHED, over: false }; } finally { busy.delete(sid); }
}
function resetForTests() { raised.clear(); pending.clear(); busy.clear(); }

module.exports = { SESSION_HEADER, CAPABILITY, UPDATE, COOKIE, HELD_MS, FRESH_MS, sessionOf, passes, start, verify, resetForTests };
