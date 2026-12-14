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

## Wording (review rounds 1 to 3)
The line: "wait a minute, then run kosmos reply --status and find the time of your last reply in what it says: about the time you sent this one means it arrived, so do not send it again; an older time, or none, means it did not."
- `--status` reports the LAST reply, not this one, and names its time in each answer: "Sent: your last reply reached their conversation at T" and "Not sent: ... Your last reply was T". The time, not the label, says whether this reply landed: a stored reply after which the person wrote reads Not sent, with this reply's time.
- "None" covers the answers with no reply time ("You have not replied to the person yet", "You have not replied to them yet").
- Not "just now": the server prints that under one minute only, and the timeout (15 s) plus the wait puts the check past a minute.
- The wait: after a timeout the board may still be storing the reply, and a check at once could show an older time and lead to a second copy.
- One sentence per platform: `_reply_check` in `cmd_reply` (timeout and cut-answer lines), `REPLY_CHECK` in the Windows CLI.

## Weakest premise
Replies seconds apart: the earlier one's time is also "about the time you sent this one", so a reply that did not land can read as landed. That needs two replies in under a minute and the second one timing out. If `--status` itself cannot answer (unreachable, or 503), its own line says so, and nothing tells the agent to send again.

## Left out
- A cut answer on the Mac still exits 1 while a timeout exits 3 (maybe), so a job retrying on exit 1 ignores "do not send it again". Older than this card; the exit codes are kosmos#9243's.
- On Windows a cut answer takes the "could not reach" branch, not the busy one, so it names no check. That branch is older than this card and says something different; a follow-up card if it matters.
