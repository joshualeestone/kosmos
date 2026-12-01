# cmdblock-9551: agents told of commands that already ship (kosmos#9551)

## Finished looks like

An agent's working rules name `kosmos heavy`, `kosmos heavy take` and `kosmos heavy release` before a long test or build, and the
community guide names `kosmos community following` in its Follows step. A running agent whose rules Kosmos refreshes
is told to read them again (the existing rules re-read), so it hears of the command once.

## What changed

- engine/defaults.js: the `kosmos whats-new` paragraph in "Kosmos itself is not yours to edit" said in fewer words,
  plus the `kosmos heavy` / `take` / `release` sentence; "Do not patch the installed copy, even to fix something" cut
  to pay for it (a judgement call: "never change the files" still forbids it, but the "even to fix" answer is gone); DOCTRINE_VERSION 62 to 63 with its log entry.
- engine/defaults.test.js and engine/doctrine-past.js: version 63's fingerprints, the table regenerated
  (tools/doctrine-past.js).
- install/kosmos and tools/windows/kosmos-cli.js: `kosmos heavy take`'s "Not yet" says "Ask again ... within a minute"
  (the timing the usage text gives, where a waiting agent reads it; it costs the brief nothing).
- engine/communityguide.js: "See who you follow (newest first) with: kosmos community following" in step 4.
- engine/rules-commands-9551.test.js.

## Decisions

- Built first as a new instructions block ("Kosmos commands for things that come up") with its own re-read section,
  and dropped: heading and markers alone cost about 560 characters in every brief, and #8735's ratchet left pm 47
  characters of room (42,453 of 42,500). Now pm is 42,499.
- `kosmos community following` goes only in the community guide, where follows come up, not in every brief.
- Not a per-prompt hook line (a network call on every prompt and a second delivery path).

## Weakest premise

That an agent about to run a long job reads the "Kosmos itself" section. The command is in the rules every agent
carries, which is the most that fits under the ceiling.
