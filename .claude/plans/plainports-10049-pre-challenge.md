---
pre_challenge: true
method: challenge-loop
branch: plainports-10049
diff_hash: f65722e026ec66d7ab7f69995a3a33bb8c53e9e8405babccdc8cd1a88ea81de9
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T18:25:26Z
iterations: 10
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 10
**Converged:** Yes (iteration 10: no new BLOCKER, WARNING or CONVENTION after deduplication)
**Total findings:** 30 actionable raised (1 BLOCKER, 22 WARNINGs, 7 CONVENTIONs), plus NITs
**Fixed:** 18 | **Deferred:** 8 (with reasons below) | **Duplicates of earlier entries:** counted under the first | **Asked:** 0

Validation (tools/pre-pr.sh through validation_log_run_or_skip, 564 test files and the gates) passed after every
fixing iteration and on the final head 7034b7e665. The browser check (docs/browser-checks/render-pageports-10049.js)
was run after every change to it, through the heavy queue, Chromium and WebKit: ALL PASSED each time.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [BLOCKER] server.js:6458 - no default-src, so prefetch and the manifest had no limit --> FIXED (2e87728dd9; perturbed: removing it turns two tests red)
- [WARNING] server.board-page-connect-8909.test.js:173 - structural test could not see an unlisted directive --> FIXED (2e87728dd9, every sent directive checked)
- [WARNING] render-pageports-10049.js:71 - Chromium LNA comment claimed more than measured --> FIXED (2e87728dd9)
- [CONVENTION] server.js:6455 - comment named the wrong test file --> FIXED (2e87728dd9)
- [NIT] frame-src allowed data:/blob: --> FIXED (removed); [NIT] P1 header overclaimed --> FIXED; [NIT] surface token; [NIT] plan premise --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] render-pageports-10049.js:137 - WebKit may not make every control load --> DEFERRED: measured, WebKit made all seven in every run (11 runs)
- [WARNING] render-pageports-10049.js:85 - service worker blocked, not said --> FIXED (e4f6744b36, header and README)
- [CONVENTION] render-pageports-10049.js:1 - invented surface token --> FIXED (e4f6744b36; tools/test-browser-check-surface-map.sh refused it, now passes)
- [NIT] fixed sleeps --> FIXED (polling, e4f6744b36); [NIT] stale comments in server.js and sw.js --> FIXED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] plan:36 - "cannot load anything" overstated: running script can navigate with the cookie --> FIXED (8c5a177866, plan and server.js comment)
- [WARNING] render-pageports-10049.js:107 - P1 covers only the first load --> DEFERRED: P1's header names that scope; a read of web/index.html finds every picture source is the board's own path, blob or data
- [CONVENTION] tests:15 - four copies of the policy string --> DEFERRED: the test copies are deliberate pins; the server and worker copies are held equal by a test
- [NIT] P2 2 s vs P4 8 s --> FIXED; [NIT] LNA explanation --> FIXED; [NIT] rename constants --> not taken (churn); [NIT] sw.js line width --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] WebKit control loads --> duplicate of iteration 2 (DEFERRED)
- [WARNING] P2 waits a full 8 s --> DEFERRED then, FIXED in iteration 6
- [WARNING] render-pageports-10049.js:88 - LNA flag drift would fail P4 --> DEFERRED: P4 then fails loudly and prints ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS, which names the cause
- [WARNING] server.js - a future cross-port frame or form would be refused --> DEFERRED: that is the intended behaviour, stated in the comment
- [CONVENTION] HEADED pattern --> matches repo convention, no change

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above (the manifest arm, written in iteration 1)
- [WARNING] render-pageports-10049.js:62 - the manifest arm can never load (the page's own manifest link comes first) --> FIXED (cebc0de6fe, arm and claim removed)
- [WARNING] P1 coverage --> duplicate of iteration 3 (DEFERRED); README wording narrowed (cebc0de6fe)
- [CONVENTION] test copies --> duplicate of iteration 3
- [NIT] README "(Chromium)" --> FIXED; [NIT] page errors not watched on page2 --> FIXED; [NIT] speculation rules --> noted in the plan

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 1 of the above (the P2 wait, written in iteration 3)
- [WARNING] server.js:6460 - plain-http pictures in agent text would be refused --> FIXED in the plan (f1e128d831): read of web/index.html, no picture is built from agent text
- [WARNING] render-pageports-10049.js:105 - P2 waits a full 8 s --> FIXED (f1e128d831, waits for the refusal reports; check runs in about 9 s)
- [WARNING] directive-name matching --> reviewer judged fine; no change
- [CONVENTION] test copies --> duplicate

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the P2 wait, written in iteration 6)
- [WARNING] render-pageports-10049.js:107 - the wait counted the prefetch's default-src report toward the seven --> FIXED (9ba9243913, waits on each kind's own directive and origin)
- [WARNING] P1 coverage --> duplicate (DEFERRED)
- [NIT] server.js:6455 "every type" overstated (workers fall back through script-src) --> FIXED (claim trimmed)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs (wording), 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] plan - say the tunnel page carries none of this policy --> FIXED (8f13d3d843)
- [WARNING] WebKit reporting --> duplicate (measured)
- [WARNING] README - say the LNA gate is off --> FIXED (8f13d3d843)

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the P2 wait)
- [WARNING] server.js:6451 and plan - a meta refresh navigates with no click; "a link" overstated --> FIXED (7034b7e665)
- [WARNING] P1 coverage --> duplicate (DEFERRED)
- [WARNING] render-pageports-10049.js:109 - the prefetch had about 1 s in P2 against 8.5 s in P4 --> FIXED (7034b7e665, waits for and asserts its default-src refusal in Chromium)

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs (2 duplicates: P1 coverage, WebKit reporting), 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | server.js:6458 | BRANCH | no default-src fallback | FIXED | 2e87728dd9 |
| 2 | 1 | WARNING | server.board-page-connect-8909.test.js:173 | BRANCH | structural test blind to unlisted directive | FIXED | 2e87728dd9 |
| 3 | 1 | WARNING | render-pageports-10049.js:71 | BRANCH | LNA claim unmeasured | FIXED | 2e87728dd9 |
| 4 | 1 | CONVENTION | server.js:6455 | BRANCH | wrong test file named | FIXED | 2e87728dd9 |
| 5 | 2 | WARNING | render-pageports-10049.js:137 | BRANCH | WebKit control loads | DEFERRED | measured in every run |
| 6 | 2 | WARNING | render-pageports-10049.js:85 | BRANCH | service worker blocked, unstated | FIXED | e4f6744b36 |
| 7 | 2 | CONVENTION | render-pageports-10049.js:1 | BRANCH | dead surface token | FIXED | e4f6744b36 |
| 8 | 3 | WARNING | plan:36 | BRANCH | navigation residual overstated | FIXED | 8c5a177866 |
| 9 | 3 | WARNING | render-pageports-10049.js:107 | BRANCH | P1 covers first load only | DEFERRED | scoped in header; source read |
| 10 | 3 | CONVENTION | tests:15 | BRANCH | four copies of the policy | DEFERRED | deliberate pins |
| 11 | 4 | WARNING | render-pageports-10049.js:88 | BRANCH | LNA flag drift | DEFERRED | fails loudly, names cause |
| 12 | 4 | WARNING | server.js | BRANCH | future cross-port features refused | DEFERRED | intended |
| 13 | 5 | WARNING | render-pageports-10049.js:62 | SELF | manifest arm never loads | FIXED | cebc0de6fe |
| 14 | 6 | WARNING | server.js:6460 | BRANCH | plain-http pictures | FIXED | f1e128d831 (plan, by read) |
| 15 | 6 | WARNING | render-pageports-10049.js:105 | SELF | P2 waits 8 s | FIXED | f1e128d831 |
| 16 | 7 | WARNING | render-pageports-10049.js:107 | SELF | wait counted the prefetch report | FIXED | 9ba9243913 |
| 17 | 8 | WARNING | plan | BRANCH | tunnel page unstated | FIXED | 8f13d3d843 |
| 18 | 8 | WARNING | README | BRANCH | LNA gate unstated | FIXED | 8f13d3d843 |
| 19 | 9 | WARNING | server.js:6451 | BRANCH | meta refresh not named | FIXED | 7034b7e665 |
| 20 | 9 | WARNING | render-pageports-10049.js:109 | SELF | prefetch window short in P2 | FIXED | 7034b7e665 |

### NITs (non-blocking, across all iterations)
- Constant and function names (BOARD_CONNECT_POLICY, withConnectPolicy) now carry the whole page policy (iterations 3 to 10); not renamed, to keep the diff and the test regexes stable.
- server.board-page-connect-8909.test.js: the per-directive loop overlaps the all-directive loop (iteration 8, 9).
- web/sw.js comment style mixes /* */ and // (iteration 6).
- Plan: "other HTML" suggests more pages than the one text/html response (iteration 10).

### Strengths (across all iterations)
- One policy string, held equal between the server and the served sw.js by a test that reads the real server.
- The structural test rejects any value outside the allowed set in every directive the server sends.
- The browser check's P4 control proves the listener hears every kind without the policy, so P2's silence is the policy.
- Routes with their own stricter sandbox policy keep it; Node's own 400/417/431 replies carry the new string.
- The plan states the limits plainly: navigation (link, meta refresh, running script), https to another local port, another name for this computer, the Kosmos+ tunnel page.

**Re-applied 2026-12-10 21:47 CST** as one commit onto main 4583b3cce1 (the old branch d0e16ec462 conflicted at nearly every commit: main rewrote the same comment in server.js). Two conflicts, both in comments, resolved by hand: server.js keeps main's tunnel-lift comment with this change's last sentence; web/sw.js keeps main's comment and this change's full policy string. One blind review round on the result (sonnet): no blocker; one WARNING deferred (frame-src has no blob: or data:, but the page builds no such frame today, so nothing breaks). Full validation on 3cc23136c2: 4921 of 4928 pass, 0 fail, audit rc 0. Browser check render-pageports-10049 passed. diff_hash restamped for the new base.
