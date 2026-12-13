# kosmos#10975: a built task whose commit is already on main says "in main"

From the feedback umbrella #10942, item 1. Decision and its weakest premise are on the card.

## What changes
- `engine/landedcheck.js`: `inMainOf(t)` answers true / false / null for a task's landed commit:
  - main is `refs/remotes/origin/HEAD`'s target, else origin/main, else origin/master;
  - ancestor of main (merge-commit repositories), else the same `git patch-id --stable` as a commit on main since a
    day before the mark, at most 200 (rebase merges);
  - read-only git with the existing switches, its own cache and budget; checkTask's answers are untouched.
- `engine/tasks.js`: `saveInMain` (as `saveOnRemote`: upward, that commit only, once); `landedInMain` joins
  `LANDED_FIELDS`, so a clear, a reopen or new work drops it; a mark naming another commit drops it too.
- `server.js`, Tasks view: for an open, built task whose commit is kept, asks `inMainOf` (budget 5 a read), saves it.
- `engine/tasklist.js`: the --built rows (one project and --all) and the [built] tag say "its commit is in main" in
  place of the wait. `web/index.html`: the card, the waits words and the change line say "its change is in main".
- No automatic close.

## Tests
- `engine/inmain-10975.test.js` (real repositories): merge commit, rebase, multi-commit squash stays false, no remote
  main and a gone repository answer null, cache and budget.
- `engine/inmain-save-10975.test.js`: saving, re-mark, another commit, clear, nothing closes; list and page words.
- `server.builtcommit-7508.test.js`: the Tasks view end to end with a cherry-picked (rebased) fix.

## Review
(filled by the challenge loop)
