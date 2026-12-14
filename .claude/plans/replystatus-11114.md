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

## Wording (review rounds 1 and 2)
The line: "wait a minute, then run kosmos reply --status: Sent at about the time you sent it means it arrived, so do not send it again; Not sent, or an older time, means it did not."
- `--status` says "Sent" when the LAST reply is newer than the person's last message. It does not say which reply: after an earlier reply, with the person silent since, it reads Sent either way. So the line asks for a Sent time near this send, not just Sent.
- Not "just now": the server prints that under one minute only, and the timeout (15 s) plus the wait puts the check past a minute, so a reply that arrived reads "1 minute ago".
- The wait: after a timeout the board may still be storing the reply, and a check at once could read Not sent and lead to a second copy.
- Every answer is covered: Sent near the send (arrived), Sent at an older time (did not), Not sent (did not), "You have not replied" (did not).
- The sentence is defined once in `cmd_reply` (`_reply_check`) and used by the timeout and cut-answer lines; Windows carries the same words.

## Weakest premise
Two edges the line cannot tell apart, both rare: replies seconds apart (the earlier one's time is also "about the time you sent it"), and the person writing in the minute of the wait (a stored reply then reads Not sent). The first can drop a reply, the second can send it twice. If `--status` itself cannot answer (unreachable, or 503), its own line says so, and nothing tells the agent to send again.

## Left out
- On Windows a cut answer takes the "could not reach" branch, not the busy one, so it names no check. That branch is older than this card and says something different; a follow-up card if it matters.
