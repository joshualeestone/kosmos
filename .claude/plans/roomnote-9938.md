# kosmos#9938: the note after a post that woke no agent reads like a failed delivery

## What changes
Both CLIs (install/kosmos for the Mac, tools/windows/kosmos-cli.js) answer a room post that woke nobody with
"It woke no one", which an agent reads as "nobody will see this" while the person is reading the room live.
- "It woke no one: it addresses no member, so it is only in the room." becomes
  "It woke no agent on this computer: it addresses no member. The person can still read it in the room."
- "It woke no one on this computer: no other member ... is on this computer)." becomes
  "It woke no agent on this computer: ... is on this computer). The person can still read it in the room."
The hints after each are unchanged. Tests that pin the exact text are updated in both test files.

## Decisions
- Say who sees it (the person) and who was not woken (agents), in the card's words. "The person can still read it in
  the room" follows the phrase the unmatched-name note already uses ("the person still sees every post here").
- Rejected: dropping the note when the person is reading the room. The CLI cannot know whether they are, and the
  agent still needs to know it woke no agent.
- Not here: the paused-room note (engine/roomloop.js, "your post is in the room, but it woke no one"), which already
  starts with "your post is in the room"; and the unmatched-name note, which already names the person.

## Weakest premise
That the person can read every room post. True for a project room on this computer; in a room shared with another
computer the post is sent there as well, and the person here can still read it.

## Tests
cli.post-ambiguous-4653.test.js and tools.windows-kosmos-cli-ambig-4653.test.js pin the new text exactly.
Every test that reads either CLI and mentions a post reply or the CLI text: 58 files, 1694 pass, 0 fail.

## Review ledger
| round | model | finding | outcome |
|---|---|---|---|
| 1 | Sonnet | WARNING: "still sees it" asserts the person is reading | FIXED: "can still read it in the room" (what is available, not what they do) |
| 1 | Sonnet | WARNING: a room shared with another computer | NO CHANGE: this computer's person can read it; the first half already says "on this computer" |
| 1 | Sonnet | NIT: engine notes still say "woke no one" | NOT HERE: each already says where the post is or who sees it |
| 2 | Opus | WARNING: in a room shared with another computer the post leaves this computer, so "woke no agent" overclaims | FIXED: "It woke no agent on this computer", as the switched-off branch says |
| 2 | Opus | NIT: with an unmatched-name note the person is mentioned twice | NO CHANGE: the engine's note carries the name-specific reason |
| 2 | Opus | NIT: the plan's Decisions quoted the old phrase | FIXED |
| 3 | Sonnet | WARNING: is "it addresses no member" true whenever every outcome is quiet | ALREADY TRACED in round 2: all quiet with no reason only for a post that asked no member, the room not paused |
| 3 | Sonnet | NIT: test titles still say "woke no one" | FIXED |
| 3 | Sonnet | NIT: the premise said "sees", the text says "can read" | FIXED |
| 3 | Sonnet | NIT: the wider-suite count is unverified by the reviewer | RERUN at final validation |
| 4 | Opus | NIT: the Windows #8566 test checks only a prefix | FIXED: the whole sentence, as the Mac test does |
| 4 | Opus | NIT: the person is mentioned twice beside the unmatched-name note | DUPLICATE of round 2 |
