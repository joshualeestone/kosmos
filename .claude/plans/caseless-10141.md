# caseless-10141: an agent's name matches without regard to capitals on every platform, removed agents included

Card #10141 (Mona Lisa, from the node suite's hosted Linux run for #10135). Splinter's call, on the card.

## Decision
- server.js: the restart lookup (GET .../restart?resolve=1) and the restart guard (POST .../restart) match the removed
  list without case on every platform (they did only on darwin and win32).
- engine/remove.js isRemoved: without case. Its callers (creation's refusal, the board's hiding, delete-leftover,
  messages, the restart guard) now say the same on Linux as on a Mac. Remove's own lookup, which ACTS on an agent,
  stays exact (#8112, #8177; their tests pass unchanged).
- engine/create.js nameHeld: a worker folder whose name differs only by capitals holds the name (folderOtherCase, one
  readdir of the workers folder), so on Linux "leo" cannot be made beside an adopted "Leo". Kosmos-made names are
  lowercase (NAME_RE, slugFor), so the live-agent half only matters for adopted folders.
- server.agent-restart-removed-8071.test.js: its Linux arm expected the old behaviour; now one rule on every platform.

## Rejected
- Leaving Linux case-sensitive as intended: a person on Linux would get a different answer for the same typing.
- Folding case in workerDir itself: workerDir's comment explains folder spelling is kept on purpose (remove.js tests).

## Weakest premise
That no Linux user already has two agents differing only by capitals (made before this). Such a pair would now read the
removed one as covering both. Nothing in Kosmos could make that pair from its own create (NAME_RE is lowercase); only
two adopted outside folders could.

## Not done here
- tools/node-macos-only.txt is on #10135's branch, not on main: the two files come off it there (told Mona).
- A leftover job (systemd unit) in other capitals with no folder does not hold the name; only folders are folded.

## Tests
engine/caseless-10141.test.js: isRemoved both ways round with a control; createAgent refuses leo beside a removed Leo;
folderOtherCase and nameHeld for an adopted Leo, with controls. The two server files pass with the platform faked to
linux (failed 2 on main the same way). Mutants: isRemoved exact (2 red), folderOtherCase exact (1 red), lookup
Mac-only (server-as-linux red). nameHeld without the fold stays green on this Mac only (its disk folds case); the
nameHeld assertion turns it red on Linux CI.

#### Iteration 1: Round 1 (Sonnet, blind)
- [WARNING, reasoned] A pair already on Linux's removed list that differs only by capitals (Leo and leo): restore and
  forget checked `!isRemoved(clean)` after writing, so the other spelling's record made them report failure. Fixed:
  both check this record exactly. Test: forget('Leo') with both on the list succeeds and leaves leo; the old check red.
  Existing live pairs on Linux (two adopted folders) are accepted as the weakest premise above: the removed one now
  covers both in the restart guard and the board's hiding.
- [NIT] messages.js still matches the removed list exactly for delivery. Not changed: the card names the restart lookup,
  the guard and creation, and delivery to a removed agent is its own behaviour on every platform.
- [NIT] nameHeld's assertion proves nothing on a case-folding disk. Accepted; folderOtherCase's own assertions cover it,
  and Linux CI runs it for real.
- [NIT] The dead ternary in the server lookup. Fixed.
