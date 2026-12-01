# gonerecheck-9574: a test setting for the supervisor's 2 s "session gone" recheck (kosmos#9574)

**Measured (alone on the mini).** engine/create.test.js: 105.6 s, of which its two startup-script tests took 31.0 s
and 27.3 s. A PATH shim that logs every `sleep` shows the time: 12 calls of `sleep 2` in the first test alone, all
from bin/agent-supervisor.sh, one per launch. It is the pause between two "session gone" answers before the run's
token is retired (#4530, #2955). Against the test's fake tmux the second answer is the same as the first, so the
pause tests nothing there. After: engine/create.test.js 245/245 in 41.3 s.

**The change.** The supervisor reads AGENT_WORKFORCE_GONE_RECHECK_SECS beside its existing test seams
(AGENT_WORKFORCE_WAIT_POLL_SECS, AGENT_WORKFORCE_WAIT_ESCALATE_SECS). Unlike them it is validated: digits only, else
the shipped 2. engine/create.test.js's runLauncher sets it to 0 (a caller's env can still set it).
supervisor.tmux-reader-2955's pin of the recheck now names the variable and also pins the default of 2 and the
digits-only check; mutants (default 1, digits check removed) each turn it red.

**Checked.** The 16 supervisor*.test.js files: 135/135. engine/create.test.js 245/245.

**Rejected.** Shortening the shipped 2 s (it is what keeps a live agent's token from being retired on one bad answer
from tmux); setting it in every supervisor harness at once (each harness's own question first).

**Weakest premise.** That nothing in engine/create.test.js depends on the pause, for example a test racing the
supervisor's end. All 245 pass, and the fake's answers are fixed.
