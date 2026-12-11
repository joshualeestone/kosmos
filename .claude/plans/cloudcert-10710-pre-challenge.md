---
pre_challenge: true
method: challenge-loop
branch: cloudcert-10710
diff_hash: f159b4c8fab3935940630ced21f1cbd8242b8fc58c543e9a120e2f2331ed7391
validation: local only (enrolment 6/6, cloudmachine-4903 6/6, remote 253/253, remote-report 18/18, enrolment-macid-5871, remote-macid-5871, remote-cloudkeepson-7285, mac-standing, fedseats, seadmin-7116, updating-988, phonenotify-7448, phonenotify-718, web.plus-tab: all green)
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-11T02:21:05Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes. Round 4 raised no BLOCKER, WARNING or CONVENTION, only 2 NITs (one fixed, one deferred).
**Total actionable findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs (plus NITs)
**Fixed:** 5 WARNINGs | **Deferred NITs:** listed below | **Asked:** 0

kosmos#10710 part 1: a Kosmos Cloud box whose first certificate request failed at its join retries by itself.

### Per-Iteration Breakdown

#### Iteration 1 (opus): 2 WARNINGs FIXED (a3ac2617cc)
- The latch counted by a bare existence check (a link or a folder passed): now engine/cloudmachine.js latchCoversIdentity, the same regular-file-on-Linux test as isCloudMachine.
- The latch outlives later registers, so it would have covered a cut rename: it now counts only when no older than mac_identity/mac_id.

#### Iteration 2 (sonnet): 1 WARNING FIXED (0c6ad060b5), 1 NIT deferred
- The wiring had no test: remote.enrolled() and remote-report.build() tests added, each red with its hosted answer removed (perturbed).

#### Iteration 3 (opus): 2 WARNINGs, 2 NITs FIXED (a4c965c13a)
- The report test used an invented sentence: now the tunnel's real NO_CERTIFICATE_YET line, pinned to cert-first-fetch, perturbed red.
- The state-dir set-aside could not run (afterEach clears it): replaced with the file's own rm/mkdir shape.
- Platform stubs restore in finally, not t.after (afterEach ran under the stub). Exact tunnel value pinned.

#### Iteration 4 (sonnet): 2 NITs, 1 FIXED (179746cab6)
- One doc comment for missingFor.

### Deferred NITs
- Round 2: latchCoversIdentity runs its stats on every enrolled() call, even with the certificate present. Not a hot path (ticks and actions, not page requests); left simple.
- Round 4: enrolment.js HOSTED_FILE duplicates cloudmachine.LATCH; a test pins them together.

### Weakest premise (from the plan)
A box's tunnel started with no certificate and no held mark reaches its ticket and the renew step. Read from source, not measured on a box; the kosmos#9733 rerun after release measures it.

### After the PR's first CI run
engine.reachable.test.js flagged enrolment.js's HOSTED_FILE (round 4's duplicate NIT): exported, read by no engine code.
Removed with the test that only pinned it to cloudmachine.LATCH. enrolment, cloudmachine-4903, remote-report and
engine.reachable tests green locally.
