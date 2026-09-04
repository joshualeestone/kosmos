# kosmos#2099-half-1: verify a live session came up after bootstrap

Branch: `verify-session-bootstrap-2099`. Card: kosmos#2099 (half-1). Author: Renet Tilley (night shift).

## The bug

`create.js`'s "started it" step checks only that `launchctl bootstrap` was accepted
(`r.ok !== false`), not that a session actually came up. The session/process/claim all happen
inside the job, after the function returns. So a codex runner that never comes up left ALL six
creation steps green over a dead agent (Josh's #2099). remove.js's restart has the identical
blind spot (reports RESTARTED on bootstrap alone).

## The fix (half-1)

**`engine/session-liveness.js` (new)** - `verifySessionAfterBootstrap({session, probe, timeoutMs,
pauseMs})`: a bounded poll (Atomics.wait pause, modeled on filelock.js; never shells out to
/bin/sleep) that returns `{appeared:true}` the instant the probe reports the session live, or
`{appeared:false, because}` with an honest "did not come up within Ns; watch the board" after a
generous window. The CALLER supplies the probe, closing over its own tmux runner seam, so the
module bakes in no runner and existing tests intercept unchanged. This is the shared primitive
both create (#2099) and restart (#2019) want.

**`create.js`** - after the `!started` gate, confirm the session came up via the primitive (probe
= `has-session -t =<name>`; the supervisor names the session exactly `name`, bin/agent-supervisor.sh
`SESSION="$1"`), record a "saw it come up" step, and make the CREATED message honest.

## The load-bearing decision: NON-FATAL

`has-session` right after `bootstrap` is a RACE - RunAtLoad starts the supervisor, which then
creates the tmux session, so a healthy agent takes a few seconds to appear. A too-short window
therefore produces a FALSE "did not come up" on a slow-but-healthy agent. So a miss must NEVER
route into the destructive `!started` rollback (which tears the agent off the machine and returns
PARTIAL - that path is for a genuine bootstrap REJECTION). Rolling back a healthy-slow agent would
be a WORSE bug than the one being fixed. A miss only:
- adds a red "saw it come up" step (so the six-green-over-a-dead-agent lie is gone), and
- downgrades the message from "starting" to an honest "set up, but ... could not confirm; watch
  the board".
Outcome stays CREATED - the job IS installed and self-starting. The board remains the real
liveness confirmation (the codebase's existing philosophy); this just stops CREATE from asserting
liveness it never checked.

## What I corrected by measuring (not inheriting the Explore rec)

The mapping agent recommended routing "no session appeared" into the existing PARTIAL rollback. I
rejected that: it destroys healthy-slow agents (the race above). The non-fatal design is mine.

## Weakest premise

The timeout (default 10s) cannot be calibrated against codex, because codex creation is broken
(#2099-half-2, needs Josh's machine). Mitigated by the non-fatal design: a wrong (too-short)
timeout only produces a false "could not confirm" message on a slow-healthy agent - annoying, not
destructive - and the value is env-overridable and tunable. Calibrating per-runner is a follow-up.

## Scope boundary (deferred, own review)

- **remove.js restartInner** onto the same primitive - it changes restart's RESTARTED-vs-PARTIAL
  semantics, so its own review. The primitive is built to serve it.
- **#2099-half-2** (WHY codex fails to come up on Josh's account) - needs his machine; Kitty/morning.
- Kitty adds the "messageable" assertion to her create e2e matrix keyed on this primitive.

## Tests

- `engine/session-liveness.test.js`: appears-immediately, never-appears (honest message),
  timeoutMs:0 single-probe, appears-on-a-later-poll, throwing-probe (never-throws contract),
  default-window-is-generous guard.
- `engine/create.test.js`: THE non-fatal test (session never comes up -> CREATED, NOT rolled back,
  red "saw it come up" step + "watch the board" message, other steps still ok), plus the came-up
  path. The two existing "one command starts the agent" count assertions now exclude `has-session`
  BY NAME - the read-only-probe pattern the one-path test itself documents ("excluded by name
  rather than by count") - not by bumping a count. A global small AGENT_WORKFORCE_SESSION_VERIFY_MS
  in the harness bounds the probe so no test waits the real window.
- Full JS suite 4200/4200; no cross-file blast radius.
