# kosmos#12060: bound every hdiutil call in tools/test-stopmark-6651.sh

## Problem
An unbounded hdiutil call (create, attach or info) in the full-disk case hung 35 minutes on a self-hosted macOS
runner and silenced the whole `suite (shell macOS)` job until its 45-minute limit cancelled it (PR #12059).

## Decision
Port the relay's bounded helper (kosmos-relay deploy/test-evidence-snapshot.sh, #6834 and #7090) into the test:
`hdi`, `hdi_to`, `hdi_stop`, `hdi_create` (one retry on 124 only). Every hdiutil call in the test goes through it,
the cleanup included, and the EXIT cleanup stops a call in flight (an INT/TERM/HUP trap makes a cancel reach it).

When a call is stopped by the bound, the image steps SKIP with a line naming the stopped call (Splinter's ask, and
the test already SKIPs when hdiutil cannot make an image). Rejected: failing the test on a stopped call, as the
relay does. The hang is the runner's diskimages-helper, not the code under test, and a red there reddens unrelated PRs,
which is the harm the card reports. Weakest premise: a runner whose hdiutil always hangs now SKIPs the full-disk case
on every run, and a SKIP line is easy to miss; the line names the stopped call so a reader can tell it from "not macOS".

Polling is five times a second, since a once-a-second poll tripled the test's run time.

Once a call is stopped (a create's first try aside), hdiutil is taken as wedged and every later hdi call fails at
once without running it (review round 2: otherwise a wedged helper cost a bound per call, about 8 to 9 minutes of the
45-minute job). The cleanup then cannot look anything up, so if an image was attached, or an attach was stopped, it
leaves $TMP in place with a NOTE rather than delete what may back an attached image. The nested run gets its own
TMPDIR inside the outer $TMP so that kept folder is removed with it.

Review round 3 found (measured) that img_dev ran inside $( ), so a stopped `hdiutil info` never marked hdiutil wedged
in the test's own shell: cleanup paid the bound per lookup and read every lookup as "not attached". img_dev now runs in
the test's shell and answers in IMG_DEV; a lookup hdiutil did not answer counts as "unchecked", which keeps $TMP, once
this run attached anything or stopped an attach.

Review round 4: a call still in flight when the EXIT cleanup runs was cut off by an interrupt (a CI cancel), so the
cleanup now counts it as a stop (wedged; an attach counts as possibly attached) before stopping it. The nested runs
call the script by an absolute path taken before its cd, so starting the test by a relative path still works.

Review round 5: the cancel control waits up to 80 s (inside its 90 s alarm) for the nested run to reach the attach,
and stops waiting if the nested run has ended, since a 10 s wait could fail on a loaded runner. A stopped create also
counts as possibly attached. Not measured under load; reasoned from the nested run replaying section 1 first.

## Controls (section 1b, a fake hdiutil on PATH, 1 s bound)
- a create that hangs once: stopped, retried once, succeeds, no process left
- a create that always hangs: 124 after exactly two calls, named in HDI_STOPPED, no process left
- a create that fails outright: not retried, not reported as stopped
- an attach that hangs: 124, named, no process left
- end to end, info hanging: only the decoy attaches, the cleanup's first `hdiutil info` is stopped, no later lookup
  runs, and the folder is kept with both images "unchecked"
- a cancel (TERM) during a hung attach, inside its 60 s bound: exit 143, the attach stopped, the folder kept
- end to end: the test's own image steps re-run (STOPMARK_6651_IMAGES_ONLY) with every attach hanging, under an outer
  90 s alarm, must finish and print both SKIP lines naming the stopped attach

## Measured
- origin/main's test with a hanging attach: killed by the 60 s alarm (exit 142), last line the dash CONTROL line,
  the same last line as the CI log on #12059.
- this branch, same fake, HDI_TIMEOUT=5: exit 0 in 39 s, both SKIP lines, no fake process left.
- mutant (bound disabled): all four bound controls FAIL, the outright-failure arm stays green; restored by cmp.
- review round 2 fix: a mutant with the wedge guard removed reds three controls (always-hangs, attach, nested); the
  hanging-attach run with HDI_TIMEOUT=5 finishes in 25 s with one stopped call. That run showed a misleading "trying it
  once more" after the wedge; fixed, and the nested control now asserts it is absent.
- review round 3 fix: a mutant running the lookup in a subshell again reds the info-hang control (four stopped
  lookups instead of one).
- review round 4 fix: a mutant without the interrupt bookkeeping reds only the cancel control. The test passes started
  as ./test-stopmark-6651.sh from inside tools/.
- CI on PR #12062: tools/test-sleep-control-guard-6710.sh refused the fake's bare `exec sleep 30` (pre-pr does not run
  that guard). The fake now waits with perl select, as the guard asks; the guard passes 220 of 220 locally.
- real hdiutil on this Mac: all 85 PASS, full-disk case and #7127 check PASS; run time 5 s on main, 24 s here.
