# #11433: the card stops saying the sign-in is broken once the agent answers again

## What happens now
A Claude agent's turn is refused for its sign-in, so Claude Code's StopFailure hook records "blocked" on
"provider api (authentication_failed)". The account is signed in again and the agent answers, without a restart. The
turn's end does not clear that block, so the card keeps saying the sign-in is broken until a restart.

## Measured (Claude Code 2.1.351, pretend API, made-up sign-ins)
| turn | hook at its end |
|---|---|
| answered | Stop |
| refused by the API (401) | StopFailure, authentication_failed |
| while signed out | StopFailure, authentication_failed |
| after the new sign-in, answered | Stop |

## Change
- `engine/selfreport.js`: a Claude agent's automatic end-of-turn idle clears an automatic sign-in block, as it already does a
  server error. A heartbeat does not. A question or block the agent raised itself, also one under the sign-in block, stays.
- `server.js`: the report route tells the guard which assistant the sender runs.
- `engine/status.js`: the old refusal stays on the agent's screen, and the account check is asked again every 30 seconds. In
  that moment the card went back to "sign-in is not working". It no longer does when the agent's last report says a turn
  ended. A check that says signed out, or a new refusal, still shows.

## Decided
- Claude only. Grok sends an idle for an interrupted turn, and Gemini and Grok on Windows have their own clear
  (win32holdkeeper). Their messages are held while the block stands, so a wrong clear would lose them.
- A usage limit under the sign-in block, in the same run, keeps the block, as before.
- Usage limits, billing and bad requests keep their rules. They were not measured.

## Weakest part
It rests on Claude Code never firing Stop for a refused turn. If a later version does, the card reads idle until the next
refusal; messages are still held by the account's own check, which this does not touch.

While the next turn runs, the old line can still show for a moment at a re-check, as before.
So it can where the agent's process and transcript cannot be read: on Windows, for an agent with no run stamp, and for one
pointed at another API address or using a key.

Measured on a sandboxed board with Claude Code 2.1.351 and a pretend API: 48 looks over 4 minutes after the new sign-in, all
idle. The agent there had a run stamp and took the API address from its settings file; without those two, and with `ps` blocked
by the sandbox, one look in five fell back to the old line.

## Done when
- The new tests pass, and fail without the change.
- With a test board: after a new sign-in and one answer, the card no longer reads blocked.
