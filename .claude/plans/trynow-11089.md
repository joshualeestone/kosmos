# trynow-11089: Try again now for a computer waiting for its first certificate (kosmos#11089)

Branch `trynow-11089`, PigeonPete. The board and app half; the relay half is Renet's kosmos-relay#989 item 2
(branch firstwait-989), which grows the tunnel's wait between first-certificate asks from 10 minutes up to 4 hours,
or the authority's own time.

## The problem

A computer with no certificate yet (one that waited to be allowed, kosmos#4737) asks for its first one on its own,
spaced. With firstwait-989 the spacing grows to 4 hours, so a customer whose refusal clears can wait up to 4 hours,
and nothing in Kosmos lets them say "try now". `kosmos-tunnel setup cert` asks at once and is never held by the
spacing; nothing in the app calls it.

## Agreed with Renet (m15062, m15064, m15072)

- The board half as proposed reads right to her.
- (a) No lock spans the ask: `setup::fetch_certificate` takes the pair lock and drops it before asking, so a hand
  try and the tunnel's own ask can cross and place two orders. She preferred a hold to stopping the tunnel (stopping
  drops every live connection for a button press). Hold also while the tunnel's ask is in flight.
- (b) A 60-second floor on the board is right. `retry_after_secs` is not printed anywhere the board can read; show the
  refusal sentence, which says when it clears. A machine-readable time is a possible follow-up, not this card.
- (c) On failure, stderr is `Error: ` then the refusal line (`Kosmos+ refused this <device>: <sentence> (HTTP n on
  /v1/mac/cert[, code c])`). Anything else is plain text: show it as could not reach, with the text.
- The hand try neither reads nor writes the tunnel's wait record, so a failed hand try does not delay the tunnel's next
  ask, and the grown wait never blocks the button.

## Built

1. `engine/firstcert.js` (pure, like `engine/allowwait.js`): `firstCertWait(line)` reads the tunnel's reason line,
   `this computer has no certificate yet: <why>` (relay session.rs `NO_CERTIFICATE_YET`, contexts joined by `: `),
   into `{ nextInSecs, refusal, words }`. The spacing sentence (`... asking again in <m>s`) gives the next ask in plain
   words; a refusal line gives Kosmos+'s own sentence; anything else is the plain wait. `tryResultWords(ok, because)`
   words a hand try's result.
2. `engine/remote.js` `status()`: a first-certificate wait adds `firstCert` beside the UNCHANGED `because`, kept across
   a bare reconnect the same way as waiting-allow. `because` stays the tunnel's line because
   `engine/remote-report.js` classifies it (`cert-first-fetch`).
3. `engine/remote.js` `certNow()`: runs `kosmos-tunnel setup cert --coordinator <c> --state-dir <dir>` through
   `setupRun` (tracked like every signed call, refused while `busy()`), with the register's timeout (an order should
   not be cut off mid-way). Refused when not set up, or not waiting for a certificate. One try at a time; at most
   one a minute (`CERT_NOW_EVERY_MS`). Held while the tunnel's spacing line names under `CERT_NOW_CLEAR_SECS` (300):
   the line can be about 90 seconds old (60-second backoff plus jitter), a try itself can run a minute or two (a
   healthy order held the call 65 seconds on production), and the tunnel records each ask's wait before
   asking, so after any failed ask its next is 10 minutes or more away. That also covers the ask in flight: during it
   the status reads a bare connecting and `firstCert` is the line before, which named less than the backoff.
4. `server.js` `POST /api/remote/cert-now`: answers `{ ok, words }` or `{ error, words?, retryInSecs? }`. Not step-up
   gated: it moves no secret and lets nobody in, and the engine holds it to one try a minute.
5. `web/index.html`: under the status line, a Try again now button and its result line (`#plus-certnow`), shown while
   the status carries `firstCert`. The status line shows `firstCert.words` instead of the tunnel's line. After a try
   that got the certificate, the line stays (without the button) until the computer is connected, so the next poll
   does not wipe the good news before the tunnel has used it.

## Decided

- **No tunnel restart after a fetched certificate.** The tunnel starts its next session within about 90 seconds (its backoff
  caps at 60 seconds) and finds the certificate on disk. Restarting would save under a minute and adds a stop and a
  start on the path. Rejected: restart at once.
- **Rejected: stopping the tunnel around the try** (Renet's preference, (a) above).
- **Rejected: keying the button off retry_after** ((b) above): not readable today.
- **Only the board's page.** The computer that waits is the one running the board, and its page is where Kosmos+ is
  set up. The iPhone app reads no `/api/remote` route (0 of the 25 Swift files under ios/Kosmos that call an `/api/`
  route), so no native screen shows the tunnel's wait today.

## Weakest premise

The hold's 300 seconds rests on the status line being at most about 90 seconds old and a try ending within about 210. A tunnel stuck longer between
sessions (a long relay dial) leaves an older spacing line, whose countdown overstates the time left; a try could then
cross a real ask. The cost is one extra order against a weekly limit of 5 per name, and only on a press at that exact
moment.

## Review 1 (Opus): 3 WARNING, 5 NIT; all WARNINGs fixed

- W1 fixed: the hold covered the line's age but not the try's own length; now 300 seconds (above).
- W2 fixed: the hold test built its line from the constant, so it could not fail; now literal 299 (held) and 300
  (runs), and the constant must cover 90 + 150 seconds. Mutants `CERT_NOW_CLEAR_SECS = 1` and `<` to `<=` both fail.
- W3 fixed: every failure that was not a refusal read "could not reach Kosmos+" plus raw tunnel text (paths, HTML,
  OS error numbers), untrue for a 5xx and a local fault. Now one plain sentence per shape: unreachable or timed out,
  Kosmos+ answered an error, connector not installed, anything else; no raw text reaches the person.
- N4 fixed: the good news is cleared when Kosmos+ is switched off, not only when connected.
- N5 fixed: any other answer under the button goes after a minute.
- N6 fixed: the block no longer splits `plusWords` from its comment.
- N7 declined: the floor is in memory and reachable with the board token, so a script could press 60 times an hour.
  A refused or held try places no order, the hold stops a cross, and any holder of the board token can already do
  far more. An `isViaScreen` check would also refuse a phone's remote window, where a person may be pressing it.
- N8 declined: if writing the tunnel's own wait record fails, its next ask is within a minute while the board allows a
  try. That needs a failed disk write on the state folder, which breaks much more than this; noted, not guarded.

## Review 2 (Sonnet, whole branch): 1 WARNING, 2 NIT

- W fixed (measured by the reviewer): the page's 5-second poll cleared the "Asking" line while a try ran, since its
  answer-age rule did not know a try was running, leaving a disabled button and no text for up to a minute. The age
  rule now skips while the button is disabled; the pending-try test polls and asserts the line stays (fails without).
- N declined: the route is not step-up gated. Intended (above); a computer still waiting has no relay address, so a
  remote window cannot reach it anyway.
- N declined: a page reloaded right after a fetched certificate can show the button for up to a minute until the
  tunnel connects. A press then is held by the one-a-minute rule and places no order. (Wrong: review 3 below.)

## Review 3 (Opus, whole branch): 1 WARNING, 4 NIT

- W fixed: round 2's decline was wrong. The one-a-minute floor is stamped when a try STARTS, and a healthy order takes
  about 65 seconds, so a press from a reloaded page or a second tab after a success ran `setup cert` again: a second
  order, replacing the certificate just fetched. Now `tls.crt` on disk (the file the tunnel's renew.rs tests) ends the
  wait in `status()` and refuses `certNow()`. Test: the fake `setup cert` writes `tls.crt`; the next call runs nothing;
  the control without the file runs.
- N1 fixed: "connects within a minute" was short; the tunnel's next session is up to about 90 seconds away, then it
  connects. The words say two minutes; the comments say about 90 seconds.
- N2 fixed by the W fix, partly (review 4 found the rest): the board no longer reads the computer as waiting.
- N3 fixed: the good news expires after 3 minutes if the computer never connects (another failure follows).
- N4 fixed: only a missing program (ENOENT) reads "not installed"; any other start failure says it could not start.

## Review 4 (Sonnet, whole branch): 1 WARNING, 3 NIT

- W fixed: with the certificate on disk and no `firstCert`, the page fell back to `because`, which can still be the
  tunnel's raw first-certificate line for about 90 seconds, under "Your certificate is here". `status()` now adds
  `certArrived` (plain words) in that case and the page prefers it; `because` is left as the tunnel's line, since
  engine/remote-report.js classifies it. Mutant: no `certArrived` fails the engine test.
- N declined: a try can run to the 5-minute timeout, past the 300-second hold. This is the weakest premise already
  named below; the cost is at most one extra order, in a hang that the timeout itself ends.
- N declined: a poll that briefly loses `firstCert` while a try runs hides a failed try's answer. A narrow window and
  the person can press again; the running try's own "Asking" line is kept (review 2).
- N fixed with the W: the comment now names the page's words as well.

## Review 5 (Opus, whole branch): 1 WARNING, 4 NIT

- W fixed (measured by the reviewer with a mutant): nothing tested that `certArrived` stays off when a computer with
  its certificate fails for another reason, so `certArrived = hasCert` would have put "has its certificate" over every
  such computer's real reason. New arm: certificate on disk, an ordinary failure, no `certArrived`. That mutant fails.
- N1 fixed: after a success the same news showed twice (the status line and the line under the button). Once the
  status carries `certArrived`, the box steps aside (it is treated like connected) and the status line says it.
- N2 fixed: firstcert.js says a reworded spacing sentence also disables the near-ask hold; change the two together.
- N3 fixed: the claim that the report asks firstcert.js was false (it keeps its own pattern, tied by the COUPLING test).
- N4 fixed: the browser check's header says it repaints by calling paintPlus, not by the page's own polls.

## Review 6 (Sonnet, whole branch): CONVERGED, 4 NIT

- N1 fixed: 90 to 119 minutes read "about 2 hours"; hours now start at 2 hours.
- N2 declined: the try says "The Kosmos+ connector is not installed", the status line's older plusWords says "the Plus
  connector". Kosmos+ is the product's name; changing plusWords belongs to its own card.
- N3 fixed: the "Review N" tags in code comments were history; they are gone from the code (the history is here).
- N4 declined: a register that starts after a try began is not refused (busy() is read at the start). Not new to
  this branch, a narrow window, and the try's tracked run makes Forget wait for it.
- Every line changed after round 6 gets round 7.

## Review 7 (Opus, whole branch): 1 WARNING, 3 NIT

- W fixed: nothing tested the one-try-at-a-time guard, the only thing that stops a second order when a press comes
  more than a minute after a slow order began and before it wrote tls.crt. New arm: the fake order hangs until
  released; a second press 2 minutes later answers busy and no second `setup cert` runs. Removing the guard fails it.
- N declined: a wait the authority sets can reach 7 days and reads "about 168 hours". The card's waits reach 4 hours;
  days are a follow-up if the authority ever sets one.
- N fixed: the block's header comment now names every way the good news goes.
- N fixed: the browser check now shows the real screen after a success (the status carries certArrived): the status
  line says it once and the box steps aside.

## Review 8 (Sonnet, whole branch): CONVERGED, 2 NIT (no change needed)

## pre-pr after round 8: 3 repo guards red, all fixed

- engine.reachable.test.js: `resetCertNowForTests` is a test seam, excused there with its reason like its neighbours.
- test-support.tmpscope-first-9104.test.js: engine/firstcert-11089.test.js now requires tmpscope first.
- web.open-sentence-1199.test.js: the page dressed the error sentence inline (a ninth copy); it now uses the page's
  own `asSentence`, which the page test loads from the page.
- These lines came after round 8. Decision: one delta-only review of them (round 9, scoped), rather than shipping
  lines no reviewer read or opening the whole branch again; the 8-round limit is for whole-branch loops.

## What would change my mind

A tunnel that writes the time of its spacing line, or prints `retry_after_secs`, would let the board hold exactly; a
follow-up card if Renet wants it.

## Validation

`node --test engine/firstcert-11089.test.js web.plus-certnow-11089.test.js`, the kosmos#11089 case in
`engine/remote.test.js`, `docs/browser-checks/render-plus-certnow-11089.js`, then `tools/pre-pr.sh`.
