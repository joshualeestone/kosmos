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
  - bounded at 30 s by a perl alarm (no `timeout` on macOS);
  - never prompts: GIT_TERMINAL_PROMPT=0, GCM_INTERACTIVE=never, credential.interactive=never, stdin /dev/null. It
    runs inside the lib-check lock every joiner waits on, so a prompt nobody can answer would hold the whole queue;
  - a failure (offline, no access, cut off) is said in one line and changes nothing else: the check goes on with
    the origin/main it already has, exactly as before this slice;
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
`tools/test-queued-heavy-4977.sh`, five arms on the #5923 fixture with a bare origin whose main is one commit ahead:
1. a stale `origin/main` ref is fetched and the checkout moves to the fetched main (Splinter's "a stale checkout
   catches up on its next quiet join");
2. CONTROL: a checkout named by QUEUED_HEAVY_LIB is neither fetched nor moved;
3. a failing fetch is said and the join goes on with the old ref;
4. a fetch whose upload-pack never answers is cut off at a 2 s bound, said, and the run runs;
5. no origin remote: said, the check goes on.
Mutants: removing the fetch call reds arm 1; removing the alarm reds arm 4.
