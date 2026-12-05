---
pre_challenge: true
method: challenge-loop
branch: hooks-8451
diff_hash: ebfad3684e9315f0e07e7230e9ec6b7f5795a5be58533766f4ba4e4e956123d8
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo type-check step; validated instead by running every startcommands, hookscripts, tokenguard and policy test file with the no-schtasks preload, listed below)
subdir_audit: passed
timestamp: 2026-12-05T07:16:17Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (the fleet cap; a fresh blind reviewer each round, given the code and the card)
**Converged:** Yes, for the code in this diff. Round 8 found nothing above NIT in it; its two WARNINGs were both inside the round-7 addition (naming CLAUDE_CODE_GIT_BASH_PATH), which is taken out of this branch and filed as #10020 with both findings.

#### Iteration 1
- [BLOCKER] code read by a Windows program (node -e, python -c) was mapped as if bash read it. FIXED (both forms).
- [BLOCKER] PATH= pieces and cd targets were not mapped. FIXED.
- [WARNING] /tmp read TEMP before TMP. FIXED.
- [WARNING] Git's folder not found in Claude Code's order, nor from the settings env. FIXED.
- [WARNING] a .. segment not resolved before the mounts. FIXED.

#### Iteration 2
- [WARNING] relative paths after a POSIX cd resolved Windows-style. FIXED (posixCwds).
- [WARNING] settings tiers that disagreed, and a settings PATH, were not used. FIXED.
- [WARNING] /tmp with neither TMP nor TEMP is USERPROFILE (measured). FIXED.

#### Iteration 3
- [BLOCKER] absOf dropped the drive-relative name that MCP servers and exec-form hooks read. FIXED.
- [WARNING] env keys case-sensitive (Path vs PATH). FIXED.
- [WARNING] wrapper =values not mapped. FIXED.
- [WARNING] POSIX folder list could double without bound. FIXED (cap 16, reported).

#### Iteration 4
- [WARNING] a test line pinned the opposite of review 3. FIXED.
- [WARNING] a .. from a drive root into Git's folder. STATED LIMIT (per-user Git only).
- [NIT] the finder reads git.exe only. STATED.

#### Iteration 5
- [WARNING] /TMP is /tmp (posix=0). FIXED.
- [WARNING] the drive-relative name had no drive. FIXED (each drive the line's folders are on).

#### Iteration 6
- [WARNING] a relative PATH= piece after a POSIX cd. FIXED (also a wrapper's relative =value).

#### Iteration 7
- [WARNING] /tmp's shared mount. STATED LIMIT.
- [WARNING] CLAUDE_CODE_GIT_BASH_PATH not named (pre-existing on main). Added, then moved to #10020 after round 8.
- [NIT] stale /tmp comment. FIXED.

#### Iteration 8 (cap)
- No issues above NIT in the code that remains.
- [WARNING] (in the round-7 addition) a lower-case key spelling missed. MOVED to #10020.
- [WARNING] (in the round-7 addition) the launcher's usr\bin\bash.exe and msys-2.0.dll not named. MOVED to #10020.
- [NIT] the hookscripts-5774 skip reason misdescribed /A and /H. FIXED.

## Validation run on this box
- engine/startcommands.gitbash-8451.test.js 20/20; each round's new tests failed on the commit before them.
- Every startcommands, hookscripts and tokenguard file, every file requiring startcommands, and the policy tests: 193 tests, 137 pass, 56 skipped (POSIX-only arms), 0 fail.
