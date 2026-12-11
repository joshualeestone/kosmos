# iosownjob-10851: the iPhone's Describe it yourself opens on one short job box

Addresses #10851. Stacked on ownjob-10833 (#10833, the board's `job` and the desktop's box); rebased once that merges.

## Finished means

On the iPhone, New Agent, "Describe it yourself" shows one short box, "The job", with the desktop's hint and example
placeholder, instead of the whole template. Create sends only `job`; the board puts it into the own template. "See
the full instructions" opens today's full editor with the words already in it (one way, as the desktop). On a board
that does not serve `own.job: true` the phone keeps today's full editor and never sends `job`, which that board would
drop.

## Decided

- **The flag gates everything.** `own.job` must be exactly `true`; anything else is an older board. Rejected: sending
  `job` and `instructions` together as a fallback, because the engine refuses both at once (#10833).
- **An empty job box may continue and sends nothing**, as the desktop: the agent gets the untouched template and asks
  what its job is. The Role field is still required on Set up.
- **The phone copies withJob (eight lines) for "See the full instructions"**, as the desktop does. Pinned to the
  engine by `test-support/ownjob-10851-cases.json`, whose expected values come from `roles.withJob` itself.
- **Opening the full editor keeps a full text already changed**, and with no words shows the untouched example.

- **The job box keeps its words across a role change** (own, then another role, then own). The desktop clears them.
  Kept on purpose: another role never sends `job`, so nothing leaks, and coming back finds the words. Would change my
  mind: a ruling that the two must behave the same.

## Review 1 (Opus): no BLOCKER
- Taken: "See the full instructions" is a borderless button, so a tap elsewhere in the row no longer opens the full editor.
- Taken: engine/ownjob-10851.test.js holds the cases file to roles.withJob, so a later engine change turns it red.
- Taken: withJob walks Unicode scalars, not Characters, so CRLF splits as the engine does; three cases added (CRLF, CRLF end, heading at the start).
- Taken: `own.job` must be JSON true exactly; a number 1 no longer counts.
- Kept: a box holding only a byte-order mark is sent and the engine refuses it with its own sentence (Swift and JS trim different characters); no person types one.

## Review 2 (Sonnet): no BLOCKER, converged
- Taken: a catalogue already read is kept (loadCatalogue returns), so `own.job` cannot flip mid-flow and hide words typed in
  one editor behind the other. Today the catalogue is read once per sheet and again only after a failed load.
- Taken: the Swift-suite tie matches `cases.count == N {` exactly.
- Kept: the full editor's text is not neutralised on the phone, as on the desktop (ownWithJob) and the existing own path;
  the board neutralises `job` itself. A swarm with own gets the short box when the board serves own for it; create
  takes `job` for own only, whatever the kind.
- Confirmed by the reviewer: withJob matches the engine on all seven cases and four more by hand; only JSON true counts.

## Weakest part

The full-instructions copy is a third copy of withJob (engine, desktop, phone). The shared cases pin the phone to the
engine on four inputs, not on every input. Would change my mind: the board serving the composed text itself.

No simulator on this Mac: the logic suite (ios/LogicTests/run-room.sh) compiles for macOS here; the screen itself
is checked on a hosted Mac (the iOS ask) before the PR.

## Tests

ios/LogicTests/room/main.swift: an older board keeps the full editor and never sends `job`; `job: true` is read, a
string is not; the short box shows, may continue empty, sends nothing empty, sends the trimmed job and never
instructions beside it; another role never sends job; See the full instructions moves the words under "## The job",
keeps a changed full text, shows the example with no words; the full editor sends instructions with the name in
place; withJob equals the engine on the shared cases.
