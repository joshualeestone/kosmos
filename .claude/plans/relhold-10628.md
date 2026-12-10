# relhold-10628: hold ordinary heavy-queue runs behind an announced cut or promote, and a "where is my run"

Card: kosmos#10628 (from the 12-09 feedback, 0.8.55). Owner: Baron.

## What happens today (measured on origin/main a970d8908d)

- Ordinary runs enter the shared queue through `tools/queued-heavy.sh` (its `_qh_clear`) and suites through
  `tools/run-tests.sh` (`_rt_box_clear`). Both wait in `kosmos_wait_until_clear --suite-queue` (tools/lib/cut-guard.sh),
  whose order is rank (canary, starving, light, heavy) then queue time. Nothing in it knows a cut or promote is coming.
- A promote reaches the queue only through its own agent-spawn gate (`tools/promote-channel.sh`:700,
  KOSMOS_PROMOTE_AGENT_QUEUE, default tools/queued-heavy.sh). A run that joined a minute earlier goes first, so the
  12-09 case needed a manager to `--withdraw` it by hand and re-queue it after the promote.
- There is no way to ask the queue about your own run: the label file `qh-label.<pid>` (#9118) records label and state
  (waiting, bg, fg), but nothing prints it with a position.

## The change (slice 1: the queue)

1. **An announcement** in the marker dir, `release-announce`: three lines, label, the epoch it was made, the epoch it
   expires. Written under a no-clobber lock file (`release-announce.lock`), with tmp + mv for an extension.
   - `queued-heavy.sh --announce "<label>" [--for <minutes>]`: writes it (default 50 min, under relay CI's 60-minute job limit; cap 720). Refuses (exit 6)
     while another LIVE announcement with a different label exists, naming it. Re-announcing the same label extends it.
   - `queued-heavy.sh --announce-end "<label>"`: removes it if the label matches (exit 1 if none or another label).
   - Expired is not live: readers ignore it, and the next `--announce` replaces it.
2. **The hold**: new lib function `kosmos_refuse_if_release_announced <what>` in cut-guard.sh. It returns 1 (with a
   line naming the announcement and when it expires) while a live announcement exists and this process is NOT the
   announced run. A process is the announced run when `KOSMOS_ANNOUNCED_RUN` equals the announcement's label; children
   inherit it, so the promote's own gate is not held behind its own announcement.
   - Called from `_qh_clear` and `_rt_box_clear`, behind `command -v` like the other optional checks, so an older lib
     simply does not hold (stated residual, as for every lib-gated check here).
   - Waiters keep their place: the refusal is a "not clear" like a live suite, so they keep polling in order, and start
     after the announcement ends, without a withdraw.
   - The light side lane (`kosmos_claim_light_side` path) is held too: a light test beside a promote is the 12-09 case.
3. **Where is my run**: `queued-heavy.sh --where "<label>"` reads each live `qh-label.<pid>` with that label and prints
   one line per run: `waiting, <n> ahead (pid P, <age>)`, or `running (pid P, since <age>)`, plus a line naming a live
   announcement when there is one. Exit 0 found, 1 none.

## Slice 2 (separate PR, after this one merges)

`tools/promote-run.sh` (and the cut wrapper) announce themselves at start with `KOSMOS_ANNOUNCED_RUN` exported, and end
the announcement on exit. Until then a person or agent runs `--announce` at the GO (the 12-09 timing: the run joined
"just before a promote was given the go", so the announcement belongs at the GO, not at the promote's first gate).

## Not done, and why

- **No pre-emption.** A run already holding the turn is not stopped; the promote waits for it as today.
- **The wait bound.** A queued wait gives up after its bound (6300 s default). A promote (about 25 min) fits; a cut
  (about 2.5 h) can outlast it, and those waiters say "gave up, run it again later". Raising the bound for this case
  is a separate decision.

## Tests

A new `tools/test-relhold-10628.sh` against a sandbox marker dir (KOSMOS_RUN_MARKER_DIR): announce, the hold refuses a
plain process and passes one with the matching KOSMOS_ANNOUNCED_RUN, expiry ends it, a second label is refused,
`--announce-end` with the wrong label is refused, `--where` prints waiting with a position and running. Registered
with a `test:shell` line (memory: an unregistered shell test reds tools.every-test-runs). The test is bash only (the
wrapper and lib are bash).

## Weakest premise

That "the announced run" is best identified by an inherited env label. A process outside the promote's tree that
sets the same KOSMOS_ANNOUNCED_RUN gets through. That is accepted: labels here are cooperative (as `--withdraw`), and
the hold exists to save a manager a hand withdraw, not to defend against a colleague.

## Review changes (challenge loop)

- Iteration 1: the announced run has no waiter ahead of it (held waiters would otherwise hold it in turn); a run holding
  the machine claim is not held; default 90 min; lock around --announce; --where needs a lib that knows announcements.
- Iteration 2: --where unsets KOSMOS_ANNOUNCED_RUN (asked from inside the announced run, every waiter read 0 ahead);
  the live-lock refusal (exit 5) is tested via QUEUED_HEAVY_ANNOUNCE_LOCK_TRIES; the stale-lock takeover race (two
  announcers on one dead lock) is accepted and stated in the code: it needs a crashed announcer and costs one write.
- Iteration 3: a capped run (relay CI's 900 s cap) went beside an announced promote when its cap ran out; the beside
  path now treats a live announcement like a cut's claim and waits past the cap. Deferred, with reasons: an
  announcement is not tied to a living owner (the --announce process is short-lived; slice 2's promote and cut end
  their own with an exit trap, a SIGKILL or reboot leaves it until --for runs out; the refusal now names the end
  command and --where). Several queued steps of the announced run each see no waiter ahead; their order among
  themselves rests on the machine claim (queued-heavy) and the live-suite cap (run-tests), as for two waiters tied on
  queue time before this change.
- Iteration 4: --announce warns when the lib that queued runs load (QUEUED_HEAVY_LIB, default
  ~/work/kosmos-bc-main-4610) does not know announcements. Rollout step: update that checkout to a main with this
  change before the first --announce. Stated, not changed: a run-tests.sh --only run is not held (#4929: it has no
  queue wait at all, and it is one test file); --where finds only queued-heavy runs; a run that skips the suite queue
  (KOSMOS_TESTS_IGNORE_SUITE=1) waits its 1200 s non-queue bound, then gives up with "run it again later".
- Iteration 5: default --for 50 min (an unended announcement lapses before relay CI's 60-minute job limit cancels the
  capped runs it holds); the header no longer claims every waiter outlasts the hold (the 6300 s bound counts from the
  last departure ahead). Residuals stated: browser-checks.sh and test-install.sh started directly gate on the claim
  only; a stale announce lock whose pid was reused needs removing by hand. Rollout: until slice 2, the promote command
  must carry KOSMOS_ANNOUNCED_RUN="<label>" INLINE (a run-shell or ssh launch does not inherit it), or its own gate is
  held behind its own announcement. Two timing-dependent test arms now wait on markers and log lines.
