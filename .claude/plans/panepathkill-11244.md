# kosmos#11244: the nightly plain-arm run went red on supervisor-panepath's running-server test

## Finished looks like
The running-server test no longer starts its keeper while the previous private tmux server may still be exiting, and if the keeper ever fails again the failure says what tmux said.

## Evidence
Nightly plain run 49761364730 on main 5ec815ee5b (12-16 03:36 CST): 39097 tests, 1 fail: `engine/supervisor-panepath.test.js:114` "fixture: the keeper did not start", status 1, no stderr shown. The machine's 1-minute load was 1.25 on 10 cores. The previous seven nights were green, and nothing the test reads (the test, bin/agent-supervisor.sh, test-support/tmux-kill.js) changed between the last green night (a2b68ed396) and 5ec815ee5b. This is its first failure on record.

## Cause (reasoned, not reproduced)
`killPriv` runs `tmux kill-server` through `killServerAt`, which returns once tmux has sent the request; the server exits afterwards. The test calls `killPriv()` and starts the keeper with `new-session` on the next line. A new-session that reaches the exiting server fails with status 1. On this Mac, 40 kill-then-start rounds on a private socket failed 0 times, with or without a wait, so the race is not reproduced; it is the only step between the kill and the failed start.

## Change
- `engine/supervisor-panepath.test.js` `killPriv`: after the kill, poll `list-sessions` every 0.1 s until tmux answers that nothing is there ("no server running", or the socket is gone or refuses), failing after 5 s. Any other answer, an error from an exiting server included, keeps waiting. Its callers are the running-server and fresh-server tests and test.after; in test.after a server that will not go now fails the file, where before it was silent.
- The keeper's assertion message now includes its exit status and tmux's stderr (or the spawn error).
- The messages avoid the literal kill command, which the #6857 guard reads as a kill.

## Rejected
- Retrying the keeper's new-session: it would also hide a real failure to start, which is the thing the fixture assertion exists to catch.
- Marking the night as runner noise: a later red would then be read past.

## Weakest premise
That the failure was this race. If the next red shows a different tmux message, the cause is something else and the stderr in the message will say what.

## Tests run
- `node --test engine/supervisor-panepath.test.js`: 10/10.
