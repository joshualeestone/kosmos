---
pre_challenge: true
method: challenge-loop
branch: avcache-9672
diff_hash: 5b5b825831461f170c1c00d81ec364294919fb783608f999bb0081decb65cf11
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T03:16:15Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6 blind rounds, under the 8-round cap.
**Converged:** Yes: round 6 found only comment wording, fixed at 35ca35621d. Every finding and its fix or reason is in
.claude/plans/avcache-9672.md.

Final validation (6j): test:pre-pr on 8fc82f993d (a queued turn that ended 21:14:14 CST): 4761 tests, 4759 pass, 0 fail.
That run was red ONLY on the browser-check surface gate (#2518); bdd4720620 is an EMPTY commit adding the four per-check
trailers (render-swarm-ui-3564.js, render-allagents-4812.js, render-phone-offline-718.js, render-star-6719.js), after
which the gate alone exits 0. Its tree is byte-identical to 8fc82f993d (git diff --quiet), so the test result stands.
The PR job runs all four checks (tools/bc-pr-select.js selects them).

Fixed between the review and the validation, test files only: an earlier cut-off run on 35ca35621d showed two sweep guards
red on this branch's own tests (fixture-discipline: two hand-built cards; tmpscope-first: one file). 8fc82f993d feeds the
renderAvatar arm REAL fleet cards with a real picture per agent and checks its own arrangement first; the guards are 22/22
and both files 15/15. engine.reachable, red in the cut run, was the restart's kill: 8/8 alone.

### Per-Iteration Breakdown (copied from .claude/plans/avcache-9672.md)
#### Iteration 1 (blind, 20:31): no blockers
- W1 FIXED: a save whose own poll failed (tick swallows it; likeliest on a remote board) kept the old picture on the
  agent page, which main's ?t= hid. tick now redraws the page picture when the card's avatarKey (name, has picture,
  version) differs from what renderAvatar last drew; nothing on a poll that changes nothing.
- W2 FIXED: render-avatar-4038.js gains #9672 arms: a DIFFERENT (blue) picture reaches the page with a ?v= address,
  and a green one saved while every /api/status fails is NOT shown (control) until polls answer, then is, without
  reopening. Run headless: all pass; with the tick hook removed the last arm FAILS (measured).
- NIT taken: the text-matching no-re-set arm is replaced by a behavioural one (the page's own avatarKey + renderAvatar
  in a vm against an element counting src writes). Controls: main's page 3 red, no comparison 1 red, no hook 1 red.
- NITs not taken, with reasons: ?v=0 while hasAvatar (the file cannot be stat'd) is never cached and rare; second-
  granularity file times (HFS+, exFAT) could share a version between two saves in one second: Kosmos data lives on
  the system volume (APFS/NTFS/ext4).

#### Iteration 2 (blind, whole branch, 20:38): no blockers, no warnings
- Minor FIXED: tick's hook could redraw a swarm's cluster at 88 px while laid out at width 0; it now stands aside
  while the swarm cluster shows (renderAvatarSwarmOnly already repaints it every poll with #718's rule).
- Nit FIXED: the blue arm waits for the src to change (Saved. is written before the save's poll), not 500 ms.
- Nit FIXED: render-avatar-4038.js now proves the cache: fetch(src, {cache: 'only-if-cached'}) answers 200, and a
  wrong version is not cached. With main's server.js (no-store) that arm FAILS (measured).
- Not taken: initials tint after a rename without a picture change (main never repainted it either); private
  immutable pictures stay in a shared browser's disk cache after sign-out (pictures only).

#### Iteration 3 (blind, whole branch, 20:43): one warning, one nit
- WARNING FIXED: polls overlap, so a poll sent before a save or remove that answers after the save's own poll would
  redraw the OLD picture, from the browser's cache since its address was kept. The hook now runs only for the newest
  answered poll (`!(tick.answeredSeq > pollSeq)`), as the instruction box guards with pollEpoch. Test arm added (red
  with the guard removed, measured); the browser check still passes, so the hook runs (a ReferenceError in tick would
  be swallowed and fail its last arm).
- NIT not taken: reopening an agent whose picture FAILED to load no longer retries at once; avatarRetrySoon's backoff
  (5 s doubling to 60 s) already retries the same address. Main's ?t= per open was an accidental manual retry.

#### Iteration 4 (blind, whole branch, 20:48): no blockers, no warnings, three nits
- FIXED: the swarm stand-aside had no test; the web test now pins it (red with the guard removed, measured).
- FIXED: on a disk recording only seconds (HFS+, FAT, some shares) two saves in one second share a version, and with
  immutable the first would be kept a year. A whole-second mtime now stays no-store (1 save in 1000 on APFS loses its
  cache, costing a fetch). Server test arm sets a whole-second time with utimes and expects no-store (red without the
  rule, measured); the kept-answer fixtures save until the time has milliseconds, so they cannot flake 1 in 1000.
- Not taken: the hook also runs with the agent page closed (CURRENT stays set): one fetch per actual picture change.

#### Iteration 5 (blind, whole branch, 20:52): no blockers, one warning
- WARNING FIXED (caused by review 4's rule): render-avatar-4038.js required the page picture to be cached, but a save
  landing on a whole second is no-store by design, so the check went red 1 run in 1000 on correct code. It now expects
  NOT kept in exactly that case (and says so in the line).
- Nit FIXED: the cache control now fetches the same picture at its unversioned (no-store) address and shows it is not
  kept, instead of probing an address never requested.
- Nit FIXED: stale header line and a misplaced comment in web.avatarver-2762.test.js.
- Not taken: a remove whose own poll fails keeps the removed picture (from cache) beside "Picture removed." until the
  next poll that answers (seconds; main showed a broken image instead). LAST is written by late polls too (predates
  this branch; one poll cycle).

#### Iteration 6 (blind, whole branch, 20:59): no blockers, no warnings, three nits. CONVERGED.
- FIXED: five comments in web/index.html and one in render-avatar-steady-8990.js still said avatars are always
  no-store; now past tense or "a changed address is always fetched".
- FIXED: a no-op wait in render-avatar-4038.js (waited for a ?v= already set) removed.
- Not taken: the tick-hook unit arms are text matches; the behaviour is proven by render-avatar-4038.js's last arm
  (red with the hook removed, measured) and its cache arm (red with main's server.js, measured).
After review 6: render-avatar-4038.js all pass, render-avatar-steady-8990.js 16/16, unit files 24/24.

### Weakest premise
That a browser keeps the immutable answer through the real Kosmos+ tunnel origin (cookies, private cache). Measured on an
emulated tunnel only; the authenticated tunnel measurement is the next slice of work on the card.
