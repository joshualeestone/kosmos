---
pre_challenge: true
method: challenge-loop
branch: codextrust-9419
diff_hash: 0b9b86885d8d20030ab29e4825c45c92df63fdf96cc3acb62bd1c8310eae81cc
validation: passed
subdir_audit: passed
timestamp: 2026-11-29T20:37:27Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes. Round 1 found no correctness bug; three nits fixed, two deferred and stated in the plan and on the card.

**Validation:** full suite on this Mac at c80a0ab520: node 32,285 tests, 31,685 pass, 0 fail, 0 cancelled, 600 skipped; shell shards 1-4 all passed; rc 0. Before it: the 19 trust-related test files, 843 tests, 0 failing. Mutation: removing the guard in trustCodexFolder turns 6 tests red.

#### Iteration 1
- No bugs. The premise holds on every Mac and Linux start path the reviewer could find: create, adopt (the Linux unit included), repair, switches and restart all start through the supervisor's launch job; the systemd unit's ExecStart is the same vector.
- The supervisor is reinstalled from the app at board start and before creates, so an old pre-#4592 copy needs a board not restarted since such an install.
- Nothing else starts interactive codex in a pane: codex login runs in a fresh isolated CODEX_HOME, the tmux sign-in is Claude only, the org chart runs exec with --ignore-user-config.
- Nothing reads the person-home entry (only the writer and the forget path name it).
- The supervisor's trust write runs before codex in every branch that starts it; the missing engine, a Qwen endpoint failure and a failed mkdir all exit before tmux; the write precedes the shared-home refusal, and its path never matches personCodexHomeSkipped.
- path.resolve comparison: trailing slashes stripped, the AGENT_WORKFORCE_CODEX_HOME seam honoured on both sides, no production caller passes (null, false), Windows answers false first.
- trustAgentFolder's wrote:false is not a gate for the server route or class1-autohandle, and the page ignores trusted.wrote.
- The updated negative assertions are not vacuous: each runs the call directly, or beside a same-call write, or with a control that the reader can see an entry.
- [NIT] class1-autohandle's summary said it wrote the trust key when it had not. Fixed.
- [NIT] The plan said every updated test keeps its Windows assertion; three of them skip on Windows. Fixed.
- [NIT] A comment said the predicate is a function "so a test can ask it", but it is not exported. Fixed.
- [NIT] A board whose environment sets CODEX_HOME still gets the trust written into that folder. Deferred: same class, needs another test's control reworked; on the card.
- [NIT] #1337's Mac arm and setProvider's named-account trust gate are weaker on a Mac now. Deferred and stated: the real-home leak check still guards, and Windows covers the gate.
