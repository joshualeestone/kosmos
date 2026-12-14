'use strict';
/* kosmos#11089: a computer waiting for its FIRST certificate (kosmos#4737), read from the tunnel's own reason line.
   The tunnel ends each session that cannot fetch one with `this computer has no certificate yet: <why>`
   (kosmos-relay crates/tunnel/src/session.rs NO_CERTIFICATE_YET, written through `{e:#}`, so each context joins
   with ": "), and starts the next session within about 90 seconds. <why> is one of:
   - `this computer's certificate was asked for <n>s ago; asking again in <m>s` (renew.rs: the spacing, which
     kosmos-relay#989 grows from 10 minutes to 4 hours, or the authority's own time);
   - `fetching the certificate this computer was waiting for: ...`, ending in the coordinator's refusal line
     `Kosmos+ refused this <device>: <sentence> (HTTP <n> on <path>[, code <c>])` when Kosmos+ answered;
   - anything else the ask failed with (offline, a timeout).
   ⚠️ COUPLING, stated because it crosses a repo: the prefix, the spacing sentence and the refusal shape are
   kosmos-relay's words. engine/remote-report.js matches the same prefix (cert-first-fetch). A reworded spacing
   sentence reads as the plain wait below (no time named), never as a fault, and the button still shows; but with no
   time named, engine/remote.js certNow's near-ask hold cannot apply, so a press could then cross the tunnel's own ask
   (one extra order). Change the two together.
   Pure (no store, no process), like engine/allowwait.js; engine/remote.js status() is its caller. */
const FIRST_CERT_PREFIX = 'this computer has no certificate yet';
const SPACING = /this computer's certificate was asked for \d+s ago; asking again in (\d+)s\s*$/;
const REFUSAL = /Kosmos\+ refused this \S+: (.+?) \(HTTP \d{3} on \S+?(?:, code [A-Za-z0-9_]+)?\)\.?\s*$/;

/** "about 8 minutes", "about 3 hours": rounded up to the minute, in hours from 2 hours (so 1.5 hours never reads as 2). */
function inWords(secs) {
  const mins = Math.max(1, Math.ceil(secs / 60));
  if (mins < 120) return 'about ' + mins + (mins === 1 ? ' minute' : ' minutes');
  const hours = Math.round(mins / 60);
  return 'about ' + hours + (hours === 1 ? ' hour' : ' hours');
}

/** Ends a sentence with a full stop unless it has one already. */
function stop(s) { return /[.!?]$/.test(s) ? s : s + '.'; }

/**
 * The first-certificate wait read from a tunnel reason line, or null when the line is not one.
 * { nextInSecs: the tunnel's own next ask, or null; refusal: Kosmos+'s sentence, or null; words: the plain line }
 */
function firstCertWait(line) {
  if (typeof line !== 'string') return null;
  const t = line.trim();
  if (!t.toLowerCase().startsWith(FIRST_CERT_PREFIX)) return null;
  const spaced = SPACING.exec(t);
  const refused = spaced ? null : REFUSAL.exec(t);
  const nextInSecs = spaced ? Number(spaced[1]) : null;
  const refusal = refused ? refused[1].trim() : null;
  let words = 'This computer is waiting for its certificate. ';
  if (refusal) words += 'Kosmos+ said: ' + stop(refusal) + ' Kosmos asks again on its own.';
  else if (nextInSecs !== null) words += 'Kosmos asks for it again on its own in ' + inWords(nextInSecs) + '.';
  else words += 'Kosmos asks for it again on its own.';
  return { nextInSecs, refusal, words };
}

/**
 * The plain result of a hand try (`kosmos-tunnel setup cert`): { ok, words }.
 * `ok` is the run's own success; `because` its failure text (the tunnel's stderr or the board's own sentence).
 */
function tryResultWords(ok, because) {
  if (ok) return 'Your certificate is here. This computer connects within two minutes.';
  const t = String(because || '').trim();
  const refused = REFUSAL.exec(t);
  if (refused) return 'Kosmos+ said: ' + stop(refused[1].trim());
  /* Renet (m15072): anything else is the tunnel's plain text. That text carries paths, HTTP bodies and OS
     error numbers, and "could not reach" is untrue for some of it, so each known shape gets its own sentence and none
     of the raw text reaches the person. The shapes are kosmos-relay coordinator.rs's ("Kosmos+ unreachable for <path>:",
     "Kosmos+ answered <n> for <path>:") and engine/remote.js setupRun's own two. */
  // Only a missing program is "not installed" (the same rule as the page's plusWords); any other start failure is not.
  if (/could not be started:.*ENOENT/.test(t)) return 'The Kosmos+ connector is not installed on this computer yet.';
  if (/could not be started/i.test(t)) return 'The Kosmos+ connector could not be started on this computer. Try again in a minute.';
  if (/Kosmos\+ unreachable for |did not answer in time/i.test(t)) {
    return 'Kosmos could not reach Kosmos+ just now. Check this computer\'s internet connection, then try again.';
  }
  if (/Kosmos\+ answered \d{3} for /i.test(t)) return 'Kosmos+ could not answer just now. Try again in a few minutes.';
  return 'This computer could not get its certificate this time. Kosmos keeps asking on its own.';
}

module.exports = { FIRST_CERT_PREFIX, firstCertWait, tryResultWords, inWords };
