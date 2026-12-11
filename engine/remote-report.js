'use strict';
/**
 * kosmos#4277: this Mac's remote-access status, sent to the coordinator inside the
 * signed standing question so a failure is diagnosable from OUR side without asking
 * the person. The outage behind it (2026-09-27): a board went offline across an update,
 * and every log we held said only that its tunnel never asked for a relay ticket. The
 * one line that said WHY (the board's own remote status) existed only on that Mac.
 *
 * The coordinator validates, bounds and keeps the latest report per Mac
 * (kosmos-relay coordinator/src/macremote.rs; read on the box with
 * deploy/mac-remote-report.sh). This module only builds it, and never throws: a report
 * that cannot be built is not sent, and nothing here can cost the board its standing.
 *
 * What it carries (fixed values only; no free text ever leaves the Mac):
 *   on        the remote-access switch
 *   tunnel    running | starting | crashed | stopped | off, from remote.status(). `starting`
 *             with an error other than `starting` is a tunnel process that is up but stuck (its
 *             retries keep failing, or its first dial has run past STUCK_DIALLING_MS), not one
 *             coming up: read the two together
 *   error     a CODE from the fixed list in CODES, classified on the Mac from status()'s own
 *             sentence (the sentence itself is never sent); or, for a board whose switch is
 *             on and which holds a key but is not enrolled, `not-enrolled; missing: <files>`
 *             naming the missing enrolment files by their fixed names
 *   stateDir  default | custom (AGENT_WORKFORCE_TUNNEL_STATE is set) | missing
 *   macId     whether the state dir holds mac_id; macKey whether it holds mac_key
 *   app       this build's version
 *   heal      what the board's supervisor did since the last report that WENT OUT
 *             (relaunched | relaunch-failed | none), judged by whether the relaunched tunnel
 *             PROCESS is up (remote.supervisorState), not by status(), whose `restarting`
 *             also covers the tunnel's own in-process reconnects; the supervisor is remote.js's
 *             ensure()/scheduleRestart, which already relaunches a dead tunnel
 *   appLast   kosmos#10493: how the Mac app's LAST run ended, from the record it keeps in the Kosmos
 *             home (app-last.json, which native-app is to write at launch from the run before,
 *             kosmos#10493 slice 3). Only fixed values: exit clean | unclean; main ok | stalled-5s |
 *             stalled-30s | stalled-120s; page ok | stalled; window own | other; sinceWake under-1m |
 *             under-10m | later | none; at, a whole minute, or null when it is missing or out of
 *             bounds. A field off its list reads `unknown`; no file, or no valid exit, sends no
 *             appLast at all. With remote access off there is no report, and mac-standing.js sends
 *             the same record on the off check-in instead.
 */
const fs = require('node:fs');
const path = require('node:path');


/* remote.status().state -> the coordinator's tunnel vocabulary. `off` means the switch
   is off; a board whose switch is ON but whose tunnel is not started reads `stopped`, and so
   does one that is not enrolled, which will never start. status() reads
   `restarting` for the tunnel's own in-process reconnects too (a graceful close, a certificate
   renewal), so it is `crashed` only when the supervisor's process is not up. */
function tunnelState(state, on, sup, enrolledHere) {
  if (state === 'up') return 'running';
  if (on && !enrolledHere) return 'stopped';
  // kosmos#4640: a second computer waiting for the other one's Allow has a live tunnel that keeps asking.
  if (state === 'connecting' || state === 'waiting-allow') return 'starting';
  if (state === 'restarting') return sup === 'alive' ? 'starting' : 'crashed';
  return on ? 'stopped' : 'off';
}

/* kosmos#4277: NO free text leaves the Mac. A scrubber kept missing
   identifying text (hostnames, device names, LAN addresses, phone
   numbers, file:// and relative paths), and a scrubber that grows forever also destroys the
   diagnosis. So the board's own sentence is CLASSIFIED here, on the Mac, into one code from a
   fixed list, and only the code is sent. The input is cut to CLASSIFY_MAX_CHARS first, and every
   pattern is a short literal, so nothing here can run long on a hostile line. */
const CLASSIFY_MAX_CHARS = 2000;
const allowwait = require('./allowwait');   // #4640: pure, so this module's tests never load remote.js
const CODES = [
  // The first pattern that matches wins. The board's own healthy "still dialling" sentences
  // (remote.js status()) are matched exactly, so no failure pattern may also match them;
  // remote-report.test.js asserts that each healthy sentence matches `starting` alone, whatever the
  // order here.
  ['starting', /^(starting the connection|connecting to the relay)$/i],
  // The coordinator's answers to a request (coordinator.rs: refused, answered <code>, unreachable)
  // start with `Kosmos+`, so they are taken right after the healthy sentences, before every other
  // pattern, any of which a gateway error page in their detail could otherwise match. Its other
  // sentences (an unreadable answer, a ticket that does not fit) have their own codes below. A 4xx is a refusal and a 5xx
  // an outage; coordinator.rs writes `Kosmos+ refused this Mac: <why> (HTTP <code> on <path>)` for
  // ANY status whose body parses as a refusal, 5xx included, so the 5xx form is taken first.
  // 408 and 429 are "not now", not "no" (as remote.js RETIRE_TRANSIENT reads them): an outage.
  // kosmos#4640: a second computer waiting for its other computer's Allow (403, code own_lineage) is not a failure.
  // This row is status()'s own sentence for the waiting-allow state; the tunnel's raw line is recognised by
  // engine/allowwait.js, which classify asks first. Both take the sentence from allowwait.ALLOW_WAIT_SENTENCE.
  ['waiting-allow', new RegExp('^' + allowwait.ALLOW_WAIT_SENTENCE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))],
  ['coordinator-unreachable', /^Kosmos\+ (answered (5\d\d|408|429)|unreachable)|^Kosmos\+ refused.*\bHTTP (5\d\d|408|429)\b/i],
  ['coordinator-refused', /^Kosmos\+ (refused|answered 4\d\d)/i],
  // An answer that is not what the coordinator sends (coordinator.rs: not JSON, no ticket field,
  // unreadable): a captive portal or a proxy in the way, on the ticket path itself.
  ['coordinator-bad-answer', /^(reading )?the Kosmos\+ answer/i],
  // No switch-off, settings-unreadable or no-relay-address: no report is built while the switch is
  // off or the settings cannot be read, and RELAY() always has a default.
  // No state-dir-invalid or awaiting-sign-in either: the tunnel refuses a state dir
  // only without mac_id, which enrolled() requires, and only a not-enrolled board says it is
  // waiting for a code, which sends `not-enrolled; missing: ...` instead. Both read `other`.
  ['status-unreadable', /^status unreadable/i],
  // status() words every spawn failure as `the tunnel program could not be started: <why>`. The
  // report is signed by the same program, so it arrives only for a transient spawn failure.
  // Likewise state-file-unreadable below reaches us only for a file the signer does not read
  // (address, coordinator_pubkey): an unreadable mac_id, mac_key or mac_identity stops the send too.
  // kosmos#5871: the tunnel's identity record words its failures `reading <dir>/mac_identity` (or
  // `.../mac_id`), `<file> does not hold an id and a key` and `<dir>/mac_id holds no id`; they are
  // matched here so a status that shows them reads as this code, not `other`. By the sentence above they reach a
  // report only as a stale last failure, never live. The path comes FIRST in them and the default state dir has a
  // space in it (Application Support), so they are matched by the file name after a separator, not by a word.
  ['binary-unstartable', /^the tunnel program could not be started/i],
  ['state-file-unreadable', /reading \S+ from|reading .*[\\/]mac_id(entity)?(:|\s|$)|does not hold an id and a key|mac_id holds no id|pinned coordinator_pubkey|decoding mac_key|mac_key is not 32 bytes/i],
  // The Mac's own check found the coordinator's ticket expired, by this Mac's clock: usually a Mac
  // clock that is wrong, not a bad key. The relay's refusal of an expired ticket (`relay refused
  // the tunnel: ticket refused: ticket expired ...`) points at the relay's clock instead and stays
  // relay-refused.
  ['ticket-expired', /^the Kosmos\+ ticket does not verify.*ticket expired/i],
  // The coordinator's ticket does not fit this Mac (the pinned key, or a stale address file).
  ['ticket-mismatch', /ticket does not verify|ticket names /i],
  ['cert-renewal', /^certificate renewal is due/i],
  // This Mac's own certificate or key (session.rs local TLS setup): unreadable or unparseable
  // tls.crt / tls.key, a plausible failure after an update.
  // kosmos#4737: an allowed computer still fetching its FIRST certificate (session.rs, when there is none on disk;
  // includes the tunnel's spacing between asks). Before local-cert-unreadable: that one is a broken certificate.
  ['cert-first-fetch', /^this computer has no certificate yet/i],
  ['local-cert-unreadable', /^(opening certificate|parsing certificate|opening private key|parsing private key|no private key found|building local TLS config)/i],
  // The tunnel's dial of the RELAY (session.rs dial_relay): kept apart from the coordinator,
  // which is the whole question when a Mac never gets a ticket.
  // The tunnel's own dial error is `connecting to <host:port>: <why>` (a colon after the address).
  // (`invalid peer certificate: <reason>` is rustls's wording, under the tunnel's `relay TLS handshake`.)
  // A certificate the Mac does not trust is a trust or configuration fault, not an outage.
  ['relay-certificate', /relay TLS handshake: invalid peer certificate/i],
  // `relay did not answer AUTH` is session.rs's AUTH read timeout: the relay never answered.
  ['relay-unreachable', /^connecting to \S+: |relay TLS handshake|relay did not answer AUTH|relay did not take AUTH/i],
  ['relay-refused', /relay refused|relay answered AUTH/i],
  // A write error sending AUTH: the connection broke mid-handshake (kosmos#4315's tunnel wording).
  // A bare frame error (header or payload) can only come from AUTH (mid-session ones carry `relay connection lost:`):
  // the relay closed the connection while this Mac authenticated. Tunnels already shipped write
  // it this way.
  ['relay-dropped', /go away|keepalive|connection lost|reader stopped|writer gone|frame from the relay|^writing AUTH to the relay|^(reading|writing) frame (header|payload)/i],
  // The tunnel's own sentence for a session that ended WITHOUT an error (a relay-side graceful
  // close): routine, not a failure.
  ['reconnecting', /the connection closed/i],
  ['crashed', /crash|killed|restarting/i],
  ['not-started', /has not started the tunnel/i],
];
function classify(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const t = text.slice(0, CLASSIFY_MAX_CHARS);
  if (allowwait.allowWaitSentence(t)) return 'waiting-allow';   // #4640: the one rule for the raw line
  for (const [code, re] of CODES) if (re.test(t)) return code;
  return 'other';
}
/* The enrolment files enrolled() needs, by their FIXED names: which are missing is the reason a
   board with its switch on and a key in hand still believes it is not enrolled. The same rule as
   remote.js enrolled(): both ask engine/enrolment.js (pure, so this module stays loadable without
   remote.js), where a computer waiting to be allowed is not missing its certificate (kosmos#4737).
   remote.test.js asserts the two ENROL_FILES are equal. */
const { ENROL_FILES, missingFor, enrolledBy } = require('./enrolment');

/* heal: what the supervisor did since the last report that WENT OUT. build() proposes a
   baseline; commitHeal() adopts it once a report is sent, so a refused or failed send does
   not swallow a relaunch. A relaunch whose process is up is `relaunched` whatever the tunnel is
   doing inside it; one that died again (a relaunch is scheduled) is `relaunch-failed`; with no
   process and nothing scheduled (a deliberate stop) it is not a result and reads `none`. */
let lastRestarts = 0;   // restarts counts from process start, so 0 is the true baseline

/**
 * The report, or null when it cannot be built. `deps` replaces remote.js and the
 * environment in a test.
 */
function build(deps) {
  try {
    const remote = (deps && deps.remote) || require('./remote');
    const settings = remote.read();
    const on = settings && settings.ok === true && settings.on === true;
    const st = remote.status() || {};
    const dir = remote.stateDir();
    const exists = (f) => { try { return fs.existsSync(path.join(dir, f)); } catch { return false; } };
    const dirThere = (() => { try { return fs.statSync(dir).isDirectory(); } catch { return false; } })();
    const sup = typeof remote.supervisorState === 'function' ? remote.supervisorState() : 'none';
    // kosmos#10710: the same latch rule as remote.js enrolled().
    const hosted = require('./cloudmachine').latchCoversIdentity({ stateDir: dir });
    const tunnel = tunnelState(st.state, on, sup, enrolledBy(exists, { hosted }));
    // While the tunnel dials again it says only "connecting to the relay" (it clears its reason at
    // each retry), so a stuck tunnel is named by the last failure its process wrote.
    let because = st.because;
    const keyHeld = typeof remote.holdsKey === 'function' ? remote.holdsKey() : false;
    if (tunnel === 'starting' && classify(because) === 'starting' && typeof remote.lastTunnelFailure === 'function') {
      const last = remote.lastTunnelFailure();
      if (typeof last === 'string' && last) because = last;
    }
    const restarts = typeof remote.restartCount === 'function' ? remote.restartCount() : 0;
    let heal = 'none';
    if (restarts > lastRestarts) {
      if (sup === 'alive') heal = 'relaunched';
      else if (sup === 'waiting') heal = 'relaunch-failed';
    }
    const proposedRestarts = restarts;
    let app = null;
    try { app = (deps && deps.appVersion) || require('../package.json').version || null; } catch { app = null; }
    const r = {
      on,
      tunnel,
      error: tunnel === 'running' ? null : stuckOr(errorCode(because, on, exists, keyHeld, hosted), remote),
      stateDir: !dirThere ? 'missing' : (typeof remote.stateDirIsCustom === 'function' && remote.stateDirIsCustom() ? 'custom' : 'default'),
      macId: exists('mac_id'),
      macKey: exists('mac_key'),
      app,
      heal,
    };
    const last = appLast(deps);
    if (last) r.appLast = last;
    // The heal baseline travels WITH this report (not serialised): commitHeal(report) adopts the
    // one that was actually sent, whatever else build() was called for in between.
    Object.defineProperty(r, 'healBaseline', { value: proposedRestarts, enumerable: false });
    return r;
  } catch {
    return null;
  }
}

/* The code sent as `error`. A board whose switch is on but which is not enrolled says which
   enrolment files are missing (fixed names), not status()'s sign-in sentence, which would
   blame the person for what may be a half-written state dir. */
function errorCode(because, on, exists, keyHeld, hosted = false) {
  // Only a board holding its key (remote.holdsKey(): mac_id and mac_key, the sender's own test)
  // is named not-enrolled. One that is not falls back to classify(), which loses the missing-files
  // detail but never leaks text.
  const missing = missingFor(exists, { hosted });
  if (on && missing.length && keyHeld) return 'not-enrolled; missing: ' + missing.join(', ');
  return classify(because);
}

/* A tunnel whose first dial has run this long without a failure or success is stuck, not starting:
   it writes no failure (a coordinator or relay that accepts and never answers), so only its age
   tells it apart. Ten-minute reports see it on the first one past the mark. */
const STUCK_DIALLING_MS = 5 * 60 * 1000;

/* kosmos#10493: the Mac app's record of how its last run ended. The file name and lists below are the
   ones the card's later slices must match: the app's writer (native-app/main.swift) and the
   coordinator's whitelist (kosmos-relay coordinator/src/macremote.rs). Read at most
   APP_LAST_MAX_BYTES, opened without blocking (a FIFO there would otherwise hold the board's open
   forever). Test seams in `deps`: appLastText (the file's text), appLastRoot (a folder to read),
   platform, installRoot and now. */
const APP_LAST_FILE = 'app-last.json';
const APP_LAST_MAX_BYTES = 4096;
const APP_LAST_VALUES = Object.freeze({
  exit: Object.freeze(['clean', 'unclean']),
  main: Object.freeze(['ok', 'stalled-5s', 'stalled-30s', 'stalled-120s']),
  page: Object.freeze(['ok', 'stalled']),
  window: Object.freeze(['own', 'other']),
  sinceWake: Object.freeze(['under-1m', 'under-10m', 'later', 'none']),
});
/* `at` is seconds since 1970 on a whole minute, from 2026 (this field's year) to an hour past now. */
const APP_LAST_AT_FLOOR = Date.UTC(2026, 0, 1) / 1000;
const APP_LAST_AT_STEP_S = 60;           // whole minutes: no finer time leaves the Mac
const APP_LAST_AT_SKEW_S = 3600;         // an app clock up to an hour ahead of the board's still counts
function appLastFrom(text, nowMs) {
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  if (!APP_LAST_VALUES.exit.includes(o.exit)) return null;
  const r = {};
  for (const [k, allowed] of Object.entries(APP_LAST_VALUES)) {
    r[k] = typeof o[k] === 'string' && allowed.includes(o[k]) ? o[k] : 'unknown';
  }
  const ceiling = Math.floor(nowMs / 1000) + APP_LAST_AT_SKEW_S;
  r.at = Number.isInteger(o.at) && o.at % APP_LAST_AT_STEP_S === 0 && o.at >= APP_LAST_AT_FLOOR && o.at <= ceiling ? o.at : null;
  return r;
}
/* The record, or null: not on a Mac, not the installed Kosmos (no home to read), no file, or no valid exit. */
function appLast(deps) {
  try {
    if (deps && 'appLastText' in deps) return deps.appLastText == null ? null : appLastFrom(deps.appLastText, (deps.now || Date.now)());
    const root = deps && deps.appLastRoot ? deps.appLastRoot
      : (((deps && deps.platform) || process.platform) === 'darwin'
        ? ((deps && deps.installRoot) || require('./installroot').installRoot)() : null);
    if (!root) return null;
    const fd = fs.openSync(path.join(root, APP_LAST_FILE), fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0) | (fs.constants.O_NOFOLLOW || 0));
    try {
      const buf = Buffer.alloc(APP_LAST_MAX_BYTES + 1);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      if (n > APP_LAST_MAX_BYTES) return null;
      return appLastFrom(buf.subarray(0, n).toString('utf8'), ((deps && deps.now) || Date.now)());
    } finally { fs.closeSync(fd); }
  } catch { return null; }
}
function stuckOr(code, remote) {
  if (code !== 'starting' || typeof remote.dialingForMs !== 'function') return code;
  const ms = remote.dialingForMs();
  return typeof ms === 'number' && ms > STUCK_DIALLING_MS ? 'stuck-dialling' : code;
}

/** Call with the report that was SENT, so its heal baseline counts. */
function commitHeal(report) {
  // Forward only: restarts only grows, so a slow send committing late never rolls it back.
  if (report && typeof report.healBaseline === 'number') lastRestarts = Math.max(lastRestarts, report.healBaseline);
}

module.exports = { build, commitHeal, tunnelState, classify, CODES, ENROL_FILES, STUCK_DIALLING_MS, appLast, appLastFrom, APP_LAST_FILE, APP_LAST_VALUES, resetForTests: () => { lastRestarts = 0; } };
