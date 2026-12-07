# heldios-10026: the iPhone's Updates screen says a held board's own sentence (kosmos#10026 slice 2)

Slice 1 (PR #10038, merged) gave GET and PUT /api/autoupdate a `heldHere` sentence on a board that does not update its
own install, and the page shows it in place of "New versions install themselves". This slice is the iPhone.

## The call
- `Updates.held(status:data:)` mirrors the page's autoPaint: an answer (200 and a JSON object) gives `.shown(sentence
  or nil)`; anything else is `.keep`, so a failed read never puts the false caption back (slice 1's review 2 point).
- The view keeps `autoHeld` and shows it in place of the hint, under the switch and in the no-answer layout alike.
  It is cleared when the screen moves to another computer.
- An unread setting (`ok:false`) on a held board still shows the sentence: the page reads heldHere whenever r is not null.
- DEBUG sample `KOSMOS_SAMPLE_UPDATE=autoheld` shows the held sentence, for screenshots.

Rejected: folding the sentence into `Updates.Auto` (it would change every equality the switch logic and its tests use).

## Tests
- `ios/LogicTests/updates/main.swift`: six checks (held, none or empty, unread but held, no answer keeps, the page's
  own line as control, the two samples). Mutants on held() turn 3 and 1 checks red.
- Not covered by a check: the view applying the sentence (load, a save's answer, the reset on another computer).
  The logic suite cannot reach SwiftUI state; a simulator look covers it when one is free.
- An iPhone build of the app target (Debug, unsigned) through the machine queue.

## Weakest premise
That the sentence fits under the switch at large text sizes; not seen on a phone or simulator (they are busy with the
iPhone candidate today). Design shots follow when a simulator is free.

## Progress
- [x] logic + view + tests
- [x] app builds (Debug, unsigned, iphoneos27.0, 11:32)
- [x] round 1 (opus): held sample now the engine sentence word for word (check + mutant); comment says no answer; uncovered view wiring named; comment wrap
- [ ] challenge loop
