# libfetch-10628: the queue's lib checkout fetches origin/main before it compares (kosmos#10628 slice 3)

## Why
Splinter's ruling 2026-12-09 23:20. On Mortals the shared lib checkout `~/work/kosmos-bc-main-4610` sat at
0bdfb04937 (12-01). The #5923 self-update compares the queue's files with the checkout's OWN `origin/main` ref and
fetches nothing, and nothing else on Mortals fetches that checkout (there is no `~/work/kosmos` there). So the check
said "match" against a ref as old as the checkout, and `queued-heavy.sh --where` (#10645) was queued as a label by an
old copy. Slice 1 (#10645) and slice 2 (#10661) reach Mortals only through that checkout.

## What
- `tools/queued-heavy.sh`: in `_qh_lib_check`, for the DEFAULT checkout only (QUEUED_HEAVY_LIB unset, no #5446
  fallback, the same condition that lets it be moved), `_qh_lib_fetch` runs before `origin/main` is read:
  `git fetch -q --no-tags origin +refs/heads/main:refs/remotes/origin/main`.
  - at most one ATTEMPT per 10 min, failed ones included, by a stamp of its own in the checkout's git dir
    (`queued-heavy-fetch-tried`, touched before each try; the last log sits beside it as `queued-heavy-fetch.log`).
    It runs inside the lib-check lock every joiner waits on (that wait gives up after 5 min), so an outage costs one
    30 s try per 10 min, not one per joiner. An unrelated fetch by someone else does not count;
  - bounded at 30 s: perl forks git into its own process group and, at the bound, kills the whole group, so a
    stalled git-remote-https or ssh goes too. git's output goes to that log file, not a pipe, so nothing left behind
    can hold the script. INT, TERM or HUP that reaches that perl (a terminal Ctrl-C does)
    kills the group and then perl by the same signal, so the run stops as before. A signal sent to the script's pid
    alone does not reach it: the fetch then ends at its bound (it moves only the origin/main ref);
  - nothing can ask anyone: no terminal prompt (GIT_TERMINAL_PROMPT=0, stdin /dev/null), and credential helpers
    and askpass switched off (`-c credential.helper=`, `core.askPass=`, GIT_ASKPASS/SSH_ASKPASS unset). kosmos is
    public, so a fetch needs no credentials (measured 12-10: `ls-remote` with every helper off answers for kosmos,
    and fails at once with "terminal prompts disabled", no dialog, for a private repo). So the macOS keychain can
    never be asked (kosmos#9254). ssh runs with BatchMode unless GIT_SSH_COMMAND, GIT_SSH or core.sshCommand says
    how; such a configured ssh asking about a host key is ended only by the bound;
  - a stalled transfer also gives up on its own (http.lowSpeedLimit/Time), should the bound's perl be killed;
  - a checkout too far behind to fetch within 30 s on a slow link never catches up on its own (each try starts
    over) and says so every 10 min: it needs one fetch by hand;
  - no submodule recursion; git's words on a failure are shown with any user:password@ taken out of URLs;
  - no gc or maintenance started by the fetch (maintenance.auto=false, gc.auto=0; config keys, so an older git is fine);
  - a failure (offline, no access, cut off) is said in one line, with git's exit or "cut off at the bound", and
    changes nothing else: the check goes on with the origin/main it already has, exactly as before this slice;
  - no remote named origin, or no perl: said, not fetched.
- Seam `QH_TEST_FETCH_SECS` (shorter bound), ignored at the real HOME like the other five.
- The move rules are unchanged: a fetched origin/main is moved to only when #5923's conditions hold (detached, clean,
  behind, nothing queued, live or claimed).

## Not changed
- The ONE-TIME catch-up on Mortals is Liu Kang's (Splinter's ruling part 1), at a moment with no queued-heavy process
  running there. Until then the Mortals copy predates this fetch, so it cannot fetch for itself.
- On Agent1s the default checkout is a worktree of ~/work/kosmos; fetching origin main there updates the shared
  `origin/main` ref every agent already fetches. No other ref is touched.

## Tests
`tools/test-queued-heavy-4977.sh`, ten arms on the #5923 fixture with a bare origin whose main is one commit ahead:
1. a stale `origin/main` ref is fetched and the checkout moves to the fetched main (Splinter's "a stale checkout
   catches up on its next quiet join");
2. CONTROL: a checkout named by QUEUED_HEAVY_LIB is neither fetched nor moved;
3. a failing fetch is said (git's exit) and the join goes on with the old ref;
4. a fetch whose upload-pack waits 20 s with git's stderr open, whatever happens to git, is cut off at a 2 s bound,
   said, the run runs, and no stand-in is left running;
5. an attempt under 10 min ago skips the fetch; 6. CONTROL: one 11 min ago does not (nor a fresh FETCH_HEAD written by
   someone else); 7. a failed attempt is not retried on the next join;
8. a Ctrl-C (INT to the run's process group) while the fetch waits stops the run: exit 130, nothing run, no
   helper left;
9. no origin remote: said, and the check goes on with the ref it has; 10. the next join within 10 min does not
   say it again.
Mutants: no fetch call reds four arms; killing git alone instead of its group reds 4; no rate limit reds 5 and 7;
exiting perl without re-raising the signal reds 8.

## Review changes
- Iteration 1: the bound killed git alone, and a stalled helper holding the output pipe would have hung the lock
  (BLOCKER): process group, killed whole, output to a file; the hang test now keeps stderr open and outlives git.
  ssh BatchMode; once per 10 min; no gc; failure line names the cause; the seam is checked for digits; one
  `_qh_libceil` for both git calls; the no-remote arm also asserts "files match".
- Iteration 2: the rate limit read FETCH_HEAD, which a failed fetch never writes (every joiner retried during an
  outage) and an unrelated fetch does (suppressing this one): replaced by the check's own attempt stamp. The log
  moved from a temp file to the git dir (nothing left in TMPDIR if the script dies).
- Iteration 3: a Ctrl-C during the fetch let the run go on (perl exited normally): perl now dies by the signal;
  credentials in a URL are taken out of the failure line; no submodule recursion; alarm/reap race closed; the
  leftover-helper count is scoped to this run and skips its own awk/grep; Ctrl-C arm added.
- Iteration 4: the signal comment claimed more than the code (a TERM to the script alone does not reach the fetch):
  narrowed; perl's handlers set before the fork; the log readable by this user only; origin read with config
  --get (any git); the stamp noted as per worktree; the leftover count polls 2 s for a reap; the Ctrl-C arm also
  proves the fetch had begun.
- Iteration 5: a Ctrl-C KILLed git at once (a ref lock could be left in a shared git dir): TERM first, as at the
  bound; credential helpers and askpass off (no keychain window can open; kosmos is public); git's own stall limit;
  the long-outage residual stated; the Ctrl-C arm waits for the fetch to begin before sending INT.
- Iteration 6: "no perl" / "no origin" lines came before the rate limit and printed on every join: the stamp now
  comes first, so they are said once per 10 min (new arm); the 30 s bound is tied in a comment to the joiners'
  5 min wait; a comment on the doubled setpgrp.
- Iteration 7 (only NITs): the once-per-10-min comment named the no-perl exception; a ref .lock left by a killed
  git named as a residual; the Ctrl-C arm runs under the suite deadline like every other wrapper run.
- Iteration 8 (the last under the 8-round rule; no BLOCKER): a failure from an origin that wants credentials says
  so; the once-per-10-min comment says per checkout and states the no-perl case on its own; the failed-attempt
  arm also asserts its stamp was not touched.
