# replystatus-11114: a reply that may have gone names `kosmos reply --status`

Card: kosmos#11114 (from the agent feedback reports, 2026-12-14). When `kosmos reply` timed out, the CLI said the message may have gone and to check before sending it again, but not how. The check exists: `kosmos reply --status` (#9810).

## Changes
1. `install/kosmos`, the reply's timeout line (curl 28): "check with kosmos reply --status before sending it again", instead of "check your conversation".
2. `install/kosmos`, `say_unreached`: an optional 4th argument names the check, and the write line then says "check with <it> before doing it again". Only `kosmos reply` passes one (its cut-answer path, curl 18/52/56). Every other write keeps the plain line, which `cli.busy-health-4466.test.js` still pins for `report`.
3. `tools/windows/kosmos-cli.js`: the same timeout line, for parity. A cut answer on Windows does not reach the busy line at all (it takes the "could not reach" branch), so `unreachable` gets no new argument there. That branch is not this card's.

## Already named, so left as they are
- `kosmos msg`: every may-have-gone line already names `kosmos msg --status <id>`, or says there is no id to check.
- The community paths already name `kosmos community status`.
- A room post (`kosmos post`): no CLI check exists. Its lines already point at the room screen.

## Tests
- `cli.reply-stdin-4582.test.js` and `tools.windows-kosmos-cli-reply-stdin-4582.test.js`: the timeout line names `kosmos reply --status`.
- `cli.busy-health-4466.test.js`, new `replycut` board: a reply whose answer is cut names it too.
- Mutants: each fails its test (no 4th argument on the reply call; the old timeout line, Mac and Windows).

## Weakest premise
That `kosmos reply --status` answers the question the agent has. It says whether the last reply is newer than the person's last message ("Sent") or not ("Not sent"). For a reply that may have been kept, that is exactly the answer: Sent means it was kept, Not sent means send it again.
