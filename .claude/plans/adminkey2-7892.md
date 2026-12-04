# kosmos#7892 slice 2: set an admin key that cannot be used here aside

Stacked on slice 1 (PR #9931, head 66a7727eed). Rebase onto main once Baron's pool merges #9931.

## What slice 1 left (card comment 7426070518) and what this slice does with each
1. **Setting a key aside** (another company's, a damaged record, a missing file): BUILT. `adminkey.setAside()` moves the
   record and the whole key folder into `admin-key-set-aside/<iso time>-<8 hex>/`. Rename only; never deletes, since a
   Secure Enclave key file cannot be made again. Refused while a key is being made. The route offers and accepts it only
   for the three stuck states, re-read at the press. The page shows "Set this key aside" only when the read says `aside`.
2. **A key file left when its record could not be saved**: BUILT. make() sets that one file aside at once.
3. **A local process that is not an agent can pass isViaScreen**: NOT HERE. It is the board-wide screen gate every
   Settings route uses; changing it for one route would make this route disagree with the rest. Its own card if wanted.
4. **The read() comment on Windows**: no change needed; the comment already says O_NOFOLLOW is undefined on win32 and
   read() asks lstat first there.
5. **POST status codes**: BUILT. A refused make is 409 (already, other company, busy, sign-in, unreadable, bad ids, no
   helper); a failure is 500. The body is unchanged, and the page reads `because` whatever the status.

## Decisions
- Moved, not deleted. Rejected deleting: irreversible, and the record of another company's key may be needed by support.
- No confirm step on the button: the action is reversible (the files are moved, not removed).
  Review 7: another company's key may still work for that company, so its sentence now says setting it aside takes
  it out of use here and keeps it. Rejected a confirm step: the sentence beside the button already says what it does.
- A working key for this company is never offered for setting aside. Rejected offering it: "make a new key" while one
  works is a different action (a key rotation) with roster consequences; not asked for.

## Weakest premise
That a rename inside the data root is always on one filesystem. It is (both paths are under the same root), so
renameSync cannot fall back to a copy.

## Tests
engine/adminkey-7892.test.js (20), server.adminkey-7892.test.js (12), web.adminkey-7892.test.js (14). Mutants: no
failed-save cleanup, aside always offered, record not moved, no busy guard: each turns the suite red.

## Review loop (blind, models alternated; Splinter's rule: stop at 8 with no BLOCKER, the last round whole-branch with no plan)
| round | model | found (fixed unless noted) |
|---|---|---|
| 1 | sonnet | W a failed press lost its line to the next read; W refused-make status change (no other caller: kept) |
| 2 | opus | W half-done set-aside could never be retried (now puts back); W a 409 left a dead button (reads again); W busy guard untested; NIT link set-aside folder (refused); C two stale comments |
| 3 | sonnet | W success line hidden while its read was out; W empty stamped folder left on a failed first move; NIT header named the wrong slice |
| 4 | opus | W round 3's press-line hold kept slice 1's Make line over an empty read (narrowed to "no state yet"); C setAside comment |
| 5 | sonnet | W "all or none" overstated a best-effort put-back (claim deleted); 2 W deferred: lstat/mkdir gap (needs write access to the root already), two 409 reasons (page handles both) |
| 6 | opus | W a 409's refusal line sat over a working Make (now left to the read) |
| 7 | sonnet | W another company's key: its line now says it is kept and out of use here; W nothing moved was said as set aside (now 409) |
| 8 | opus, whole slice | W "you can make a new one" is untrue on a build with no helper: NOT fixed here, filed as the next slice's first item on #7892 per the rule. No BLOCKER. |
Every fix above has a test that fails with the fix reverted (mutants M5 to M10 and the per-round ones).
Static set (web.*, browser-checks-*, fixture-discipline, engine.reachable, the two file lints, this card's files): 4265/4265.
Final validation and proof: after #9931 merges and this branch is rebased onto main (the proof hashes origin/main...HEAD).
