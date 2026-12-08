# applastoff-10493: the off check-in carries the app's last run (kosmos#10493 follow-up, board half)

## Why
Slice 1 (#10494) sends `appLast` (how the Mac app's last run ended) only inside the remote report, which is
built only while remote access is on. A Mac with the switch off still checks in (kosmos#4731, at the slow
cadence) but says only `{"remote":{"on":false}}`, so a freeze on such a Mac is never recorded. Round 3 of the
relay slice's review found this; it was recorded on the card as this follow-up.

## Change
- `engine/mac-standing.js` fetchStanding: with the switch off, the body is `{"remote":{"on":false}}` plus
  `appLast` when remote-report.js's `appLast()` finds a valid record. No other field is added. When there is no record, or reading it fails (appLast returns null; a missing export throws
  and is caught), the plain off body goes. The switch-on path is unchanged (its record rides `build()`).
- `engine/remote-report.js` exports `appLast` (it was module-private).
- `setAppLastSource(fn)`: a test seam, as `setCloudCheck`.

## Order with the relay
A coordinator ignores the field until the relay follow-up lands, so this half can merge first:
- kosmos-relay main (deployed today): `normalize` drops keys it does not know and `appLast` is not a
  diagnosis key, so an off body with `appLast` sets the off mark and stores no report. Reasoned from
  coordinator/src/macremote.rs and macs.rs; no test on main sends this body.
- kosmos-relay `applast-10493` (slice 2, not merged yet): the same, and pinned by a test
  (coordinator/tests/macremote_4277.rs, the off body with appLast).
- The relay follow-up (its own branch, after slice 2) keeps `appLast` from an off check-in, and corrects
  that test's comment that today's board sends none while off.

## Rejected
- Sending appLast also on the on-path's "no report built" body: build() failing is its own fault, and the
  card asked for the off check-in.
- Building the whole report while off: #4743 deliberately sends no remote-access fields while off.

## Tests
- `engine/mac-standing.test.js`: the off body with a record is exactly `{on:false, appLast}`; CONTROLs: no
  record and a throwing reader give the #4743 one-bit body; the on path never reads the seam.
- `engine/mac-standing.test.js`: with no seam set, the off body takes the record from remote-report.js's
  `appLast` export (patched on the module), and the export exists.
- Mutant: deleting `if (last) body.remote.appLast = last;` turns the new test red: `tools/run-tests.sh --only engine/mac-standing.test.js` gave pass 32, fail 1 (measured at 4ae4a3fd1c, 33 tests, before the round 2 wiring test; restored from a copy).

- Meta tests for a new engine export and changed comments: engine.reachable.test.js (setAppLastSource is
  excused there as a test seam, as setCloudCheck is), plus fixture-discipline and tmpscope-first.

## Weakest premise
That the owner who switched remote access off still wants the app's run record sent. It is coarse (an exit
kind, stall buckets, a whole-minute time), it already went out while on, and it goes to the same
coordinator on the same signed check-in.
