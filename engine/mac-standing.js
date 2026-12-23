'use strict';
/**
 * Federation Kosmos+ gate, W1 refresh: the board-side READ of the current account
 * standing from the coordinator's /v1/mac/standing route.
 *
 * 🛑 SIGNED THROUGH THE TUNNEL, NOT SENT FROM NODE (#3626). This module used to POST
 * the route itself over HTTPS, presenting the Mac's TLS client certificate and
 * believing that was the "mac signature". It was not. The coordinator's
 * verify_mac_request (kosmos-relay coordinator/src/auth.rs) reads only the
 * x-kosmos-mac-id / x-kosmos-ts / x-kosmos-sig headers and has no client-certificate
 * code at all, so every call answered 401 "missing signature headers". Measured
 * 2026-09-24T18:46:49Z against login.kosmosplus.com (kosmos#3626). The failure was
 * swallowed into null, so the refresh silently kept the enrolment-time value forever.
 *
 * The request now goes through remote.macRequest(), which runs the tunnel binary's
 * `mac-request` verb (kosmos-relay #103). The tunnel holds the Mac key and signs;
 * the board passes a route and a body and does no crypto ("NO CRYPTO HERE").
 *
 * This is the SOURCE that remote.js's refreshStandingIfStale() re-fetches on a TTL,
 * so an UPGRADE (paid after enrolment) takes effect within ~one TTL without a
 * re-sign-in; a LAPSE is caught within a TTL too, but the fed-route 403 stays the
 * HARD gate -- this only keeps the UI honest.
 *
 * Best-effort by contract: fetchStanding() resolves to the current standing STRING
 * (fetchStandingAnswer(), the refresh's source since kosmos#11775, to { standing, email }),
 * or null when it cannot be determined (not enrolled, the tunnel
 * failed, the coordinator refused, or an unreadable answer). A null NEVER changes
 * the cache upstream (remote.js keeps the last-known value), so a transient failure
 * cannot flicker a member off. A failure is no longer silent: see logFailure().
 */

const ROUTE = '/v1/mac/standing';

/* Pull the standing string out of the coordinator's answer. ICK's confirmed
   StandingResp is { standing: 'good'|'off'|<other>, valid_until, grace_until,
   receipt } -- kosmos_plus is DERIVED (== standing=='good'), there is no bool field.
   Read `standing`. The `{ kosmos_plus:bool }` arm is kept only as a defensive
   fallback. Accepts the parsed object macRequest returns, or JSON text. */
function parseStanding(answer) {
  let j = answer;
  if (typeof answer === 'string') {
    try { j = JSON.parse(answer); } catch { return null; }
  }
  if (!j || typeof j !== 'object') return null;
  if (typeof j.standing === 'string') return j.standing;
  if (typeof j.kosmos_plus === 'boolean') return j.kosmos_plus ? 'good' : 'none';
  return null;
}

/* kosmos#11775: the email of the account this computer is registered to, which the coordinator adds to the standing
   answer (kosmos-relay standingemail-11775). null when absent (an older coordinator) or not an address. */
function parseEmail(answer) {
  let j = answer;
  if (typeof answer === 'string') {
    try { j = JSON.parse(answer); } catch { return null; }
  }
  if (!j || typeof j !== 'object' || typeof j.email !== 'string') return null;
  const email = j.email.trim();
  if (email.length < 3 || email.length > 320 || email.indexOf('@') < 1 || email.endsWith('@')) return null;
  // Whitespace, control (Cc), format (Cf: zero-width, direction marks), private-use, unassigned and lone surrogate
  // characters: it is shown in Settings and
  // handed on to the admin key.
  if (/[\s\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}]/u.test(email)) return null;
  return email;
}

/* Log a failure ONCE, not on every TTL refresh. The first failure is written to
   stderr (the log launchd keeps for the board); the same reason again is not; a
   success clears the latch so the next failure is written again. Swallowing it
   entirely is how #3626 stayed invisible. */
let lastLogged = null;
function logFailure(because) {
  let reason = String(because || 'unknown failure');
  /* A board newer than its bundled tunnel (no `mac-request` verb yet) says this;
     name the cause, the way engine/phonenotify.js does for the same message. */
  if (/unrecognized subcommand/.test(reason)) reason += ' (the tunnel on this computer is too old to sign this; it arrives with the next Kosmos update)';
  if (reason === lastLogged) return;
  lastLogged = reason;
  try { process.stderr.write('kosmos#3626: ' + ROUTE + ' failed: ' + reason + '\n'); } catch { /* logging must not throw */ }
}
function clearFailure() { lastLogged = null; }

/* kosmos#9909: a Kosmos Cloud machine says which version it runs and how its last update went, on this call it
   already makes, so we, who host it, can see a box whose nightly update keeps failing. Its owner has no terminal, and
   the board shows them nothing after a failure past the pause (#9881 comment 7419119549).
   🔒 CLOUD ONLY. A person's own Mac or PC sends nothing new: what we collect from a computer we do not host is not
   widened by this card. The Cloud answer is the board's one source, engine/cloudmachine.js (the `hosted` latch).
   Bookkeeping only: the coordinator decides nothing from it. Every field is read best-effort and a read that throws
   leaves that field null; the whole report never costs the standing call (fetchStanding sends without it). */
let cloudCheck = null;   // test seam: () => boolean
function setCloudCheck(fn) { cloudCheck = typeof fn === 'function' ? fn : null; }
/* kosmos#10493: a test seam for the app's last-run record the off body carries; null reads the real one. */
let appLastSource = null;
function setAppLastSource(fn) { appLastSource = typeof fn === 'function' ? fn : null; }
function clip(v, n) { return typeof v === 'string' && v ? v.slice(0, n) : null; }
function kosmosReport(updateModule) {
  let cloud = false;
  try { cloud = (cloudCheck || (() => require('./cloudmachine').isCloudMachine()))() === true; } catch { cloud = false; }
  if (!cloud) return null;
  let u = updateModule;
  if (!u) { try { u = require('./update'); } catch { u = null; } }
  const version = clip(u && u.RUNNING, 40);
  let update = null;
  try {
    const a = u && typeof u.lastAttempt === 'function' ? u.lastAttempt() : null;
    if (a && typeof a === 'object') {
      update = {
        startedAt: clip(a.startedAt, 40),
        endedAt: clip(a.endedAt, 40),
        code: Number.isInteger(a.code) ? a.code : null,
        /* Review 1: a spawn error names the installer's full path (update.js 'the installer could not be started: '
           + err.message), so every absolute path in the reason is replaced before it leaves the machine. */
        because: clip(typeof a.because === 'string' ? a.because.replace(/(^|[\s'"(=:])\/[^\s'")]+/g, '$1<path>') : null, 200),
      };
    }
  } catch { update = null; }
  let abort = null;
  try {
    const b = u && typeof u.updateAbort === 'function' ? u.updateAbort() : null;
    if (b && typeof b === 'object' && Number.isInteger(b.count)) abort = { count: b.count, reason: clip(b.reason, 60) };
  } catch { abort = null; }
  return { version, update, abort };
}

/* fetchStandingAnswer() -- best effort, never throws. Resolves to { standing, email } (email null when the answer
   carries none) or null. fetchStanding() below keeps the older contract: the standing string or null. */
async function fetchStandingAnswer() {
  /* 🛑 SUITE GUARD FIRST, before any require(). Under node's test runner NEVER run
     the real bundled tunnel: a test that enrols a sandbox Mac and lets this run would
     otherwise send a request to the PAID production coordinator (login.kosmosplus.com)
     signed with a sandbox key. Keyed on the tunnel-binary seam (the one remote.test.js
     uses): a test that supplies its own fake tunnel still runs the real path. */
  if (process.env.NODE_TEST_CONTEXT && !process.env.AGENT_WORKFORCE_TUNNEL_BIN) return null;
  let remote;
  try { remote = require('./remote'); } catch { return null; }
  try {
    // No Mac identity when not enrolled.
    if (!remote.enrolled()) return null;
    /* #4731: with remote access OFF this is still sent, at the slow cadence remote.js's
       refreshStandingIfStale sets for that state, with no remote report: the coordinator must be able to
       tell a computer that is in use with remote access off from one that is gone (since #4681 a
       computer quiet for a day opens the lost-computer recovery doors). Nothing about remote access
       itself changes: no tunnel, no relay ticket, and no remote report.
       kosmos#4743: the body says {"remote":{"on":false}}, so the account page can say
       "Remote access off, last heard from ..." instead of "Answering now". No remote-access report
       field goes out. kosmos#10493: the one addition is `appLast`, how the Mac app's last run ended
       (remote-report.js appLast, the same fields the on report carries). A coordinator keeps it from
       an off check-in only once kosmos-relay's half of this follow-up lands; before that it is ignored. */
    const settings = remote.read();
    if (settings.ok !== true) return null;   // #4308: an unreadable settings file says nothing, so nothing goes out
    const on = settings.on === true;
    /* POST: the Mac is identified by the signature the tunnel adds, not by anything in
       the body. The body carries this Mac's remote-access report (kosmos#4277,
       engine/remote-report.js), which a coordinator without #4277 ignores. kosmos#4743: with no
       report (off, or on and it could not be built) the body is `{"remote":{"on":<switch>}}`, plus `appLast`
       when off (kosmos#10493, below). */
    let report = null;
    if (on) { try { report = require('./remote-report').build(); } catch { report = null; } }
    /* kosmos#4743: on, with no report built, still says on, so a computer the coordinator has
       marked off is cleared at once. */
    const body = report ? { remote: report } : { remote: { on } };
    if (!on) {
      let last = null;
      try { last = appLastSource ? appLastSource() : require('./remote-report').appLast(); } catch { last = null; }
      if (last) body.remote.appLast = last;
    }
    /* kosmos#9909: a Cloud machine adds its version and last update; anything else sends exactly what it did. */
    let kosmos = null;
    try { kosmos = kosmosReport(); } catch { kosmos = null; }
    if (kosmos) body.kosmos = kosmos;
    const r = await remote.macRequest('POST', ROUTE, body);
    if (!r || !r.ok) { logFailure(r && r.because); return null; }
    // The report went out: its heal baseline counts now, not before (a failed send keeps it).
    if (report) { try { require('./remote-report').commitHeal(report); } catch { /* never costs the standing */ } }
    const standing = parseStanding(r.data);
    if (standing === null) { logFailure('the answer carried no standing'); return null; }
    clearFailure();
    return { standing, email: parseEmail(r.data) };
  } catch (err) {
    logFailure(err && err.message);
    return null;
  }
}
async function fetchStanding() {
  const a = await fetchStandingAnswer();
  return a ? a.standing : null;
}

module.exports = { ROUTE, fetchStanding, fetchStandingAnswer, parseStanding, parseEmail, kosmosReport, setCloudCheck, setAppLastSource };
