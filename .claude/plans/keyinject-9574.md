# keyinject-9574: provider-key-inject's fake-tmux launches skip the 2 s gone recheck (kosmos#9574)

Stacked on gonerecheck-9574 (PR #9590), which adds AGENT_WORKFORCE_GONE_RECHECK_SECS to bin/agent-supervisor.sh.
This branch opens as a PR only after #9590 merges, rebased onto that main.

**Measured (alone on the mini).** supervisor.provider-key-inject-3296.test.js: 90 s for 22 tests. A `sleep` shim on
PATH logged 37 calls of `sleep 2`, 74 s, every one the supervisor's pause between two "session gone" answers. After:
22/22 in 10.0 s.

**The change, test file only.** The three harnesses that run the supervisor against a FAKE tmux (the key-inject
launcher, the door-key launcher, the grok subscription launcher) set AGENT_WORKFORCE_GONE_RECHECK_SECS=0. Each fake
answers has-session with a fixed code, so the second answer cannot differ from the first and the pause tests nothing.
The test that runs a REAL tmux (the tmux-env claims, on its own -L socket) calls tmux directly and never runs the
supervisor, so the setting does not apply to it (review 1 corrected my first wording, which said it "keeps 2 s").

**Rejected.** Setting it in process.env for the whole file: harmless (no other test runs the supervisor), but each
harness that runs a fake tmux says why it needs the setting where it sets it.

**Weakest premise.** That no test here reads what happens during the pause. All 22 pass, and the supervisor still
reaches its token retirement (the fake's second answer is the same).

## Widened (07:4x): eleven more supervisor test files

A sleep shim that logs only the supervisor's `sleep 2` found eleven more files paying the recheck against a fake tmux,
about 140 s: agent-token-argv-4497 (10), adopt-grok-3953 (10), grokhook-7976 (8), codexhook-5812 (8),
gemini-include-dirs-5812 (7), anthropiccompat-7206 (7), agyseed-4417 (6), adopt-runner-linked-8724 (5),
qwen-endpoint-5977 (3), muse-launch-3939 (3), adopt-linked-8724 (3). None spreads process.env: each builds the
supervisor's environment as an object, and the setting is added to those objects. Together they went from 189 s to
41 s, every test passing (65 tests). anthropiccompat-7206's second harness is left alone on purpose: it launches the supervisor against a REAL tmux (`wrap`
execs it on a private -L socket), where the recheck is a real second look, so the setting stays off there (its line
144); the `tm` helper at line 135 calls tmux directly and never runs the supervisor (review 2 corrected my wording).
