# dayfixnits-10972: task 63 leftovers (from kosmos PR #11001's round 5)

Test-only.
1. server.task-repeat-4787: the webhook test asserts the detail-only edit set textByPerson (a precondition), so its
   "no fix line" check cannot pass for the wrong reason.
2. cli.task-reviewer-4787: the Windows CLI check anchors the run line at the start of a line, as the Mac check does.
Not taken: a verb in the fix line's lead words (optional wording).
