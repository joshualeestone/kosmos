---
pre_challenge: true
method: challenge-loop
branch: browsergate-9929
diff_hash: 9c74e38ce4103b41540c0eeac3b5d397e9810a3b62f4c961a56dc1443e8d133e
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T23:47:49Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9929. Two blind rounds (Opus, then Sonnet), each over the whole branch against origin/main. Round 2 found no BLOCKER or WARNING: converged.

The branch: tools/board-render-auto.sh boots the pointer's own tarball as the sandboxed throwaway board (tools/lib/throwaway-board.sh, moved unchanged out of plus-signin-auto.sh), and tools/board-render-check.js opens it in headless Chromium: fresh, rendered (#boot-cover lifted by the page's script, no page error or failed same-origin request), action (a click on #fr-next makes the page fetch /api/accounts, 2xx), control (JavaScript off leaves the cover up). promote-channel.sh reads the record through board-render-verified.sh: 0 pass, 1 refuse (not forceable), 2 warn, promote and log.

Validation: pre-PR selection on 96b2a1823f, 606 tests, 605 pass, 0 fail, 1 skipped, EXIT=0. The run before (47fc5a7ee1) failed only shell.pipefail-ratchet-8195 on a | head -1 the new 2036 case copied; removed. Real runs: staging 0.8.46 passes all four steps; the same tarball with a syntax error in the page script fails rendered and action, gate exit 1. Mutants: the render refusal made non-exiting, its log line dropped, the control made always-pass: each turns a test red. plus-signin-auto tests 46 of 46.

#### Iteration 1 (Opus): 0 BLOCKER, 2 WARNING, 3 NIT
- [WARNING] an unmeasured run (no answer, no Next for a stale checker, control never loaded) wrote an unforceable FAIL. Fixed: no record, exit 2; a page that did not run stays a FAIL.
- [WARNING] the selectors are the checker's, not the build's. Fixed: the record and the gate's lines name the checker's commit; a missing Next on a running page is not measured.
- [NIT] fixed: the click waits on its own /api/accounts response; pane 1 must exist before the click.
- [NIT] fixed: errors after the click count under action.
- [NIT] fixed in part: the record reader exits 2 on an uncaught crash; a broken require still exits 1, as the sign-in gate does.

#### Iteration 2 (Sonnet): no BLOCKER, no WARNING, 4 NIT
- [NIT] kept, with the reason in the code: a cover still up at 30 s is a measured fail, since the page calls revealBoot on a 3 s fallback timer.
- [NIT] kept: drive() runs in no CI test (needs a browser); measured by hand on both arms above.
- [NIT] kept: INT/TERM waits for the foreground checker, as in the sign-in script.
- [NIT] not a defect: the two scripts default to different ports (16977, 16978).
