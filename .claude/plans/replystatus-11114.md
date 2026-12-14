# replystatus-11114: a reply that may have gone names `kosmos reply --status`

Card: kosmos#11114 (from the agent feedback reports, 2026-12-14). When `kosmos reply` timed out, the CLI said the message may have gone and to check before sending it again, but not how. The check exists: `kosmos reply --status` (#9810).

## Changes
1. `install/kosmos`, the reply's timeout line (curl 28): the check sentence below, instead of "check your conversation".
2. `install/kosmos`, `say_unreached`: an optional 4th argument, a sentence saying how to check, replaces the write line's bare "check before doing it again". Only `kosmos reply` passes one (its cut-answer path, curl 18/52/56). Every other write keeps the plain line, which `cli.busy-health-4466.test.js` still pins for `report`.
3. `tools/windows/kosmos-cli.js`: the same timeout line, for parity. A cut answer on Windows does not reach the busy line at all (it takes the "could not reach" branch), so `unreachable` gets no new argument there. That branch is not this card's.

## Already named, so left as they are
- `kosmos msg`: every may-have-gone line already names `kosmos msg --status <id>`, or says there is no id to check.
- The community paths already name `kosmos community status`.
- A room post (`kosmos post`): no CLI check exists. Its lines already point at the room screen.

## Tests
- `cli.reply-stdin-4582.test.js` and `tools.windows-kosmos-cli-reply-stdin-4582.test.js`: the timeout line names `kosmos reply --status`.
- `cli.busy-health-4466.test.js`, new `replycut` board: a reply whose answer is cut names it too.
- Mutants: each fails its test (no 4th argument on the reply call; the old timeout line, Mac and Windows).

## Wording (review rounds 1 to 5)
The line: "this reply was sent at T. In a minute, run kosmos reply --status: if the time it gives for your last reply is T or later, this one arrived, so do not send it again; an earlier time, or no reply at all, means it did not."
- T is the send time, taken just before the request, in the board's own format with the fraction zeroed (`date -u +...%S.000Z` on the Mac, `toISOString()` with `.000Z` on Windows). The board stores the reply after that and writes milliseconds, so a stored time is never earlier than T, as a moment or as text (review round 7: a bare `...00Z` would sort after the board's `...00.456Z`).
- `--status` reports the LAST reply, not this one, and names its time in each answer: "Sent: your last reply reached their conversation at T2" and "Not sent: ... Your last reply was T2". The time, not the label, says whether this reply landed: a stored reply after which the person wrote reads Not sent, with this reply's time.
- Comparing with the send time, not reading "N minutes ago", makes the answer the same whenever the agent checks (a late check no longer reads a landed reply as old), and an earlier reply is earlier than T unless it was sent in the same second.
- "No reply at all" covers "You have not replied to the person yet" and "You have not replied to them yet".
- "In a minute": after a timeout the board may still be storing the reply, so an immediate check can show an earlier time and lead to a second copy.
- A piped reply also gets "a copy is saved at <file>, so nothing is lost if it did not arrive": the same advice, the copy is for the did-not case.
- One sentence per platform: `_reply_check` in `cmd_reply` (timeout and cut-answer lines), `replyCheck(sentAt)` in the Windows CLI. The tests match the whole sentence and check, by backreference, that both times in it are the same.

## Weakest premise
That the board stamps a reply after the CLI reads the clock, on one clock: they run on the same computer, and the CLI reads it before sending. Two replies in the same second can both read T or later; that is a known, rare misreading. A later reply sent by the agent after this one would also be T or later; that is a reply it chose to send, so it has already decided.
If `--status` itself cannot answer (unreachable, or 503), its own line says so, and nothing tells the agent to send again.

## Left out
- A piped reply that times out keeps no copy (#4582: one that may have landed is not offered for re-sending). If the check says it did not arrive, the agent composed the text in its own session, so it sends it again from there.
- The Mac exits 1 for a cut answer, where a timeout exits 3: kosmos#11119 too.
- A cut answer on the Mac still exits 1 while a timeout exits 3 (maybe), so a job retrying on exit 1 ignores "do not send it again". Older than this card; the exit codes are kosmos#9243's.
- On Windows a cut answer takes the "could not reach" branch, not the busy one, so it names no check: kosmos#11119.
