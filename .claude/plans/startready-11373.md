# startready-11373: Start this agent says hello even when the agent is back within one poll (kosmos#11373)

## The defect (measured on served 0.8.63, 12-17)

Pressing **Start this agent** on a stopped agent POSTs `/api/agent/<name>/restart`, then `restartReadyWait` polls
`/api/status` every 2 s (`RESTART_READY_POLL_MS`) and accepts "ready" only after it has SEEN the agent not ready
(`sawUnready`). A throwaway Codex agent went `stopped` to `idle` within 2 s, so every poll saw it ready: the wait timed
out after 30 s, no wake hello went, and the panel said "We asked Casey to start, but it has not come back yet" while
Casey was running. 3 presses of 3.

## Why the gap rule exists, and why Start can satisfy it safely

`/api/status` is built from snapshots that can lag. Right after a restart of a RUNNING agent, a stale snapshot can
still show the old window as idle; a hello then goes into a window about to close. So the wait needs to see not-ready
first. A stale snapshot can only show the agent as it was BEFORE the start. For Start, the agent was off before, so a
look taken before the ask that reads not ready IS the gap.

## The change

- `agentReadyNow(name)`: one fresh `/api/status` read; true, false, or null when the board could not be read.
- The Start handler takes that look BEFORE it POSTs `/restart`, and passes `{ seenUnready: wasReady === false }` to
  `restartReadyWait`.
- `restartReadyWait(name, mine, { seenUnready = false } = {})` starts `sawUnready` from it. Its other caller,
  `autoHelloAfterRestart` (restarts of running agents), passes nothing, so it is unchanged.
- A null look (board unreadable) seeds nothing, so the old rule applies.

## Tests

`docs/browser-checks/render-start-agent-3410.js` gains:

- **Part 10:** `/api/status` reports nyx ready from the moment `/restart` is asked. Expect "Started Nyx, and said hello
  to wake them." and exactly one hello POST. The old page fails it ("has not come back yet").
- **Part 11:** nyx reads ready BEFORE the ask too (a stale card that still offered Start). Expect no hello and the
  "has not come back yet" line. A fix that always seeds the gap fails it.

Both controls were run (old page: Part 10 FAIL, Part 11 PASS; always-seeded: Part 10 PASS, Part 11 FAIL).

## Not in scope

- Restarts of a RUNNING agent through the restart dialog may also come back within one poll and fall to the manual
  "say hello" line (documented as accepted in the wait's comment). Their before-look is ready, so it cannot help;
  telling a new session from the old one needs a session start time in `/api/status`, which it does not carry.
- The weakest premise: the before-look is itself a snapshot, up to `SESSION_CACHE_MS` (engine/status.js, 2 s today)
  old, plus the time to the POST. If something else (launchd, a self-heal reconnect) brought the agent back inside
  that window, the look still reads not ready, and a later ready poll of the window the POST replaces is accepted:
  the hello can go into a window about to close. That needs a relaunch within about 2 s before the press, on an
  agent the panel was showing as off.
