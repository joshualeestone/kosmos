# kosmos#10975: a built task whose commit is already on main says "in main"

From the feedback umbrella #10942, item 1. Decision and its weakest premise are on the card.

## What changes
- `engine/landedcheck.js`: `inMainOf(t)` answers true / false / null for a task's landed commit:
  - main is `refs/remotes/origin/HEAD`'s target, else origin/main, else origin/master;
  - ancestor of main (merge-commit repositories), else the same `git patch-id --stable` as a commit in `<fix>..<main>`,
    at most 1000, 100 at a time, both sides from diff-tree (rebase merges); a 60 s deadline answers null;
  - read-only git with the existing switches; its own cache; at most 3 of checkTask's MAX_RUNNING slots.
- `engine/tasks.js`: `saveInMain` (as `saveOnRemote`: upward, that commit only, once); `landedInMain` joins
  `LANDED_FIELDS`, so a clear, a reopen or new work drops it; a mark naming another commit drops it too.
- `server.js`, Tasks view: for an open, built task whose commit is kept, asks `inMainOf` (budget 5 a read), saves it.
- `engine/tasklist.js`: the --built rows (one project and --all) and the [built] tag say "its commit is in main" in
  after the wait words. `web/index.html`: the card, the waits words and the change line say "its change is in main".
- No automatic close.

## Tests
- `engine/inmain-10975.test.js` (real repositories): merge commit, rebase, multi-commit squash stays false, no remote
  main and a gone repository answer null, cache and budget.
- `engine/inmain-save-10975.test.js`: saving, re-mark, another commit, clear, nothing closes; list and page words.
- `server.builtcommit-7508.test.js`: the Tasks view end to end with a cherry-picked (rebased) fix.

## Review

Six blind rounds, alternating Opus and Sonnet; round 6 found nothing to fix.

| Round | Severity | Finding | Fixed by |
|---|---|---|---|
| 1 Opus | MAJOR | the two patch-id sides came from different diff commands (rename detection, diff config, external diff programs) | both sides from diff-tree with renames, ext diff and textconv off; rename test with diff.noprefix set |
| 1 | MAJOR | the newest 200 commits on main, not the ones after the fork | scan fix..main, at most 1000 |
| 1 | MINOR | a re-mark reset the --since window | --since dropped |
| 1 | MINOR | "in main" replaced a wait that still applies | said after the wait words |
| 1 | MINOR | the route test read the store once | polled |
| 2 Sonnet | MAJOR | a dangling origin/HEAD gave a permanent null | the target must resolve, else origin/main, origin/master; test |
| 2 | MAJOR | a big main overflowed one read and retried every 30 s | 100 commits a chunk, early exit; null kept 5 minutes; deep-match test |
| 2 | MINOR | a separate concurrency pool | shares checkTask's MAX_RUNNING |
| 2 | MINOR | false could mean not found within the scan | said in the header |
| 3 Opus | MINOR | the row waited on the in-main check for "on a remote" | checkTask's answer set first |
| 3 | MINOR | in-main could take every shared slot, untested | at most 3 slots; a test with blocking git stand-ins |
| 3 | MINOR | an old commit already on main reads in main | kept, said in the header (the commit is in main) |
| 3 | MINOR | the route test's row could go out before the answer | row polled too |
| 4 Sonnet | MINOR | no deadline for one whole check | 60 s, answering null; test |
| 4 | MINOR | null kept 5 minutes | kept on purpose (round 2) |
| 4 | NIT | srcPrefix and dstPrefix not pinned | pinned |
| 5 Opus | BLOCKER | cli.task-listmarks-render-9203 failed: no fixture set landedInMain, helper outside the read source | read inlined in the printers, a built fixture sets it |
| 5 | MINOR | the deadline did not bound a chunk's calls | each call gets only the time left |
| 6 Sonnet | none | 39 related test files run, all pass | |
