---
pre_challenge: true
method: challenge-loop
branch: keychainwall-10228
diff_hash: a683444542d66907c2b2657a90c724b62b56a5bd429041fc195d341617e85048
validation: local (full suite through the queue on the fleet Mac, ended 2026-12-06 11:58:44 CST with rc 0 at 74ef37472b; node stage 35202 tests, 34541 pass, 0 fail, 661 skipped; shell and browser gates passed. The one commit after it, f26f47d94f, changes one test's skip on Windows only; the file was run again alone, 13 of 13)
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-07T14:40:46Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7 (4, then 3 more after the proof, 2026-12-07)
**Converged:** Yes, on the rule this fleet uses: stop when no BLOCKER is open. Round 4 raised no BLOCKER and one MAJOR, a test that Windows would refuse; it is fixed by a skip on Windows, following the precedent the reviewer named. That last fix was not put to a fifth reviewer, and it has not run on a Windows host: the pull request's Windows job is its first real run.
**Total actionable findings:** 3 BLOCKERs, 6 MAJORs, 16 MINORs (plus 10 NITs)
**Fixed:** 3 BLOCKERs, 6 MAJORs | **MINORs:** fixed or said in the plan, per round below | **Left on purpose:** the new sentence is not in the dialog's aria-describedby (web.membertold-8938 pins that attribute); `_KC_WALL` is not unset after the launch lines; the node call has no timeout, as its neighbours have none

Each reviewer was a blind subagent given the branch and the diff against origin/main, not my conclusions. The model each ran on was not recorded.

### What was measured, and what was not

- Three arms by hand at 74ef37472b (`kw-proof-r3.txt`): with the setting off, the launch this branch builds equals main's word for word (Codex 39 words, Grok 61); with it on, five words are added before the tool and none removed, and a read of the login keychain through the built wall returns 0 bytes, by its path and by the default lookup; the control in the same run with no wall returns 13 bytes.
- Mutations of the new code (`kw-mut-r3.txt`): 19, of which 18 go red. The green one widens the supervisor's `case` to gemini and changes no launch (the engine refuses every runner but Codex and Grok, and the Gemini launch line has no splice).
- 47 tests over four files (the new file, web.membertold-8938, web.accounts-add, web.connect-success-1656), green.
- Both browser gates rc 0 on the committed branch. The five checks the surface gate named ran green at a7b124d5e8, the commit that changed the line they map; each has its own `Browser-check-surface:` trailer.
- NOT measured: a real Codex or Grok turn behind the wall; anything on Windows or Linux hosts; whether Grok's own sandboxing works inside the wall; whether Codex keeps a connector's sign-in in the keychain. The plan says each of these. The setting is off for everyone until a person lists an agent.

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 2 BLOCKERs, 4 MAJORs, 6 MINORs, 4 NITs
**Self-generated:** 0
- [BLOCKER] the new sentence sat between the intro and the policy note, which web.membertold-8938 pins as neighbours (measured by the reviewer on both trees) --> FIXED (the sentence follows the note)
- [BLOCKER] the same insertion broke render-membertold-8938.js --> FIXED (same move; the check ran green afterwards)
- [MAJOR] a cost was missing: `ps`, `top` and other setuid programs do not start inside the wall (rc 71) --> FIXED (said in the engine's comment and the plan's table; it is a cost, not a defect that can be coded away)
- [MAJOR] a test would fail on the Windows runner (path.win32.join) --> FIXED (skips on Windows for the arms that build Mac paths)
- [MAJOR] the wall was only checked for the presence of sandbox-exec, so a sandboxed supervisor would log "on" and never start the agent --> FIXED (the engine starts /usr/bin/true behind the built words first; on failure the agent starts without the wall and the log says how it failed)
- [MAJOR] the wall went off silently in cases the plan said were logged --> FIXED (the plan now says which cases are silent and why; the engine's catch writes a line)
- MINORs: a near-miss list entry is silent (said in the plan); two of the four launch lines had no test (added); three assertions could not fail (rewritten); the OFF tests compared the branch with itself (the by-hand arm compares against main's tree); the ON arm read the real account's folder with no skip (skip added); only ~/Library/Keychains is walled (said in the plan).
- NITs: left as listed above, plus a line break in the home path (closed in round 3 for the reason line).

#### Iteration 2
**New findings:** 0 BLOCKERs, 1 MAJOR, 6 MINORs, 3 NITs
**Self-generated:** 0
- [MAJOR] the sentence stayed on screen in the dialog's Success view --> FIXED (hidden with the form on Success, restored on close; web.connect-success-1656 carries the id)
- MINORs: the probe runs in the supervisor, the tool in the tmux server (the plan's claim narrowed; reasoned, not measured); a list that is there and does not parse was silent (now said in the log); every probe failure was worded as a nested sandbox (the reason now says how it failed); the catch branch had no test (added, with a broken engine copy); the catch wording implied the agent was listed (reworded); three tests ran unskipped on Windows with a Mac-shaped constant (skips).
- NITs: a test count in the plan (corrected); aria-describedby (left, as above); "ANY macOS sandbox" was stronger than measured (reworded to what was measured).

#### Iteration 3
**New findings:** 1 BLOCKER, 0 MAJORs, 4 MINORs, 3 NITs
**Self-generated:** 0
- [BLOCKER] the surface gate refused the branch: the Success hide list is mapped by five checks and no per-check trailer named them (measured by the reviewer, with a control) --> FIXED (the five checks were run, green, and the commit carries five `Browser-check-surface:` trailers; both gates rc 0)
- MINORs: a line break in the reason could become a launch word (the engine takes line breaks out of the reason; test added); a list whose entries are not names was silent (now said); "is there but cannot be read" was said where no list exists (reworded); the sentence shows on Sign in again with nothing deciding it (decided in the plan: it stays; the test pins that only the Success and close lists name it).
- NITs: the ON arms fail on an account with no Keychains folder; the plan named a reader nothing calls (corrected); aria-describedby (left).

#### Iteration 4
**New findings:** 0 BLOCKERs, 1 MAJOR, 0 MINORs, 0 NITs
**Self-generated:** 0
- [MAJOR] round 3's line-break test makes a folder with a line break in its name, which Windows refuses, and the Windows job selects this file --> FIXED (that one test is skipped on Windows, as engine/delete-leftover.running-8640.test.js does for its own; 13 of 13 on the Mac). Reasoned by the reviewer and by me, not run on Windows.
- The reviewer found no logic error in the engine, no way for an unlisted agent's launch to change or for any launch to fail, and every claim it checked in the engine header and the plan matched the code. It did not re-measure the plan's table.

### Final Ledger

| round | BLOCKER | MAJOR | MINOR | NIT | open after fixes |
|---|---|---|---|---|---|
| 1 | 2 | 4 | 6 | 4 | 0 BLOCKER, 0 MAJOR |
| 2 | 0 | 1 | 6 | 3 | 0 BLOCKER, 0 MAJOR |
| 3 | 1 | 0 | 4 | 3 | 0 BLOCKER, 0 MAJOR |
| 4 | 0 | 1 | 0 | 0 | 0 BLOCKER, 0 MAJOR |

Weakest point of this proof: the full suite ran one commit before the head, and the Windows skip in the head is reasoned, not run. The pull request's own checks are the first run of both.

#### Iteration 5 (re-review after the proof, 2026-12-07, Opus)
Splinter's 08:20 room rule: the commits after this proof's first version (12-06 14:03 to 15:42, closing the env and launchd routes Mona Lisa found, and the 23:12 Mac-only listing) had no recorded review round. This round read `c051b20382..ef9d7bf013` only.
**New findings:** 0 BLOCKERs, 0 MAJORs, 4 MINORs, 3 NITs
- [MINOR] the env comments ("only across groups", "only together") were measured on the two-rule profile and are false on the shipped one --> FIXED (repeated by me, each rule removed, both groups: procargs2 rule refuses, untargeted rule holds the same group, target-others changes nothing; comments rewritten; a same-group arm and two pinning controls added; each control's rule removed from the shipped profile reds the arm)
- [MINOR] the plan claimed every rule's removal reds the test; removing target-others stays green --> FIXED (said in the plan, by design)
- [MINOR] the Mac-only listing drops the supervisor-level off-Mac arm from every CI job --> KEPT, cost said in the list (the list's own rule puts the file there; the engine's off-Mac decision stays pinned on every runner by the seam test)
- [MINOR] the launchd arm runs a stub that opens an install dialog on a Mac without the developer tools --> FIXED (skips with its reason)
- NITs: the env reader had no timeout or error handler (FIXED); "measured cost: none found" overclaimed (FIXED); own-child env unconfirmed (said, then confirmed in round 7)

#### Iteration 6 (Sonnet, over the fix commit c9f664df9f)
**New findings:** 0 BLOCKERs, 0 MAJORs, 3 MINORs (2 left by design), 3 NITs
- [MINOR] the old "red, never a quiet pass" line in the test and the plan contradicted the new skip --> FIXED (edited where written; the skip and why)
- [MINOR] the skip's check is a stand-in --> FIXED (said; a broken developer path still reds)
- [MINOR] "succeeds in both groups" without procargs2 was pinned only detached --> FIXED (same-group control added)
- Left by design: no test pins target-others as irrelevant (said); a timed-out reader (comment added, corrected in round 7)

#### Iteration 7 (Opus, over the whole range c051b20382..86d4699069)
**New findings:** 0 BLOCKERs, 0 MAJORs, 0 MINORs, 4 NITs. Converged.
- NITs, all FIXED in 939e373746: own-child env now measured (the reviewer's probe, rerun by me: FOUND with and without the wall); target-others is redundant only while the untargeted rule stays; sandbox-exec becomes perl, so kill stops the reader; the list says three arms skip.

Validation for iterations 5 to 7: supervisor.keychainwall-10228.test.js and tools.node-platform-10135.test.js, 25 of 25, on this Mac at 939e373746. The full suite was not rerun locally; CI runs it on the push.
