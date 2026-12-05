---
pre_challenge: true
method: challenge-loop
branch: winsign-3725
diff_hash: d713d60745b3cd440a962cbe9f8377c6c4dc046c47a194ecf5fc60d7a281503b
validation: local (tools.win-manifest-sign-3725.test.js 134/134; yarn test:pre-pr exit 0 on 9ff57e785a; the command run on the real 0.8.46 staged files reproduces the by-hand signature byte for byte); the full suite runs on the PR's CI
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-05T01:40:20Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6 (one blind reviewer at a time, each a fresh agent given the diff and a threat model, not my conclusions)
**Converged:** Yes. Rounds 4, 5 and 6 raised no BLOCKER; round 6 raised two wording WARNINGs in the runbook and plan, fixed without a code change.
**BLOCKERs:** 3, 2, 2, 0, 0, 0. All seven were reproduced by the reviewer with a probe and fixed.

### Per-Iteration Breakdown

#### Iteration 1 (3 BLOCKERs)
A fixed list of file names let files be left out or swapped; the "on main" check could be met by a tag; the signature was written before all checks held. Fixed.

#### Iteration 2 (2 BLOCKERs)
A tag named origin/main beat refs/remotes/origin/main; scripts copied from the repository were on the unchecked list. The command was rewritten to derive the expected package from the commit's own build script.

#### Iteration 3 (2 BLOCKERs)
A manifest field a Mac install reads (setup_sha256) was signed, under the key every family shares; "on main" included a pull request's unreviewed middle commits, and the command ran that commit's code. Fixed: fields outside a fixed list are refused; the commit must be the one the Mac release's signed manifest names.

#### Iteration 4 (0 BLOCKERs, 8 WARNINGs)
node.exe could be swapped although the Mac can check it: the runtime files are now compared with the downloads the build script pins. Inner manifest held to a fixed shape; log line before the signature; Mac manifest from the Mac's host only; runbook updated.

#### Iteration 5 (0 BLOCKERs, 3 WARNINGs)
The runbook described builds the command refuses; the download checks had no test; an inner manifest naming a field twice passed. Fixed, with tests.

#### Iteration 6 (0 BLOCKERs, 2 WARNINGs)
The runbook said "version commit" where the Mac manifest's app.commit is meant (they differed for 0.8.23); a Mac cut whose version commit never reached main can never have its Windows build signed. Runbook corrected; both cases named in the plan.

### Residuals, named
- The connector and the read-me are checked against the manifest only (the command's header says so in plain words).
- A Windows-only version cannot be signed by the command.
- curl itself and the key lookup through secrets-map.sh are exercised only by a real run.

### My own error in this loop
My first mutant runner emptied the file under test on every mutant, so "40 of 40 caught" was false. The runner now requires the file to load and counts passes; 98 mutants were rerun and each is caught by one or more tests.
