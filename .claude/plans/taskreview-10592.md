# kosmos#10592: record a review on a task as its own event

Card: kosmos#10592 (from-feedback, two installs, 2026-12-08). Owner: April. Branch: taskreview-10592.

## The problem, measured on main 2a6801e2e2

- A second agent that checks a delivered file today uses `kosmos task built --check <file>`, which goes through
  `tasks.setBuilt` (server.js taskBuilt route): recording a check IS a built mark, by the checker. That is report 1's
  "it still prompted it to mark the whole task built".
- A review with no file (a cross-check through another channel, report 2) has no verb at all. `kosmos task message`
  records a `said` row, which `feedbackday.byAgent` leaves out on purpose (a message is not a change), so the day view
  reads the reviewer's day as empty.

## The change (one slice)

1. `tasks.review(projectId, n, { by, outcome, scope, version, fingerprint, note })` in engine/tasks.js: checks the task
   exists, records one taskchat row `{ kind: 'reviewed', by, outcome, scope?, version?, fingerprint?, note }`, and touches
   nothing else (no built mark, no state, no checks). `outcome` is one of approved | changes | finding.
2. `POST /api/project/<id>/task/<n>/review` in server.js: the caller must be an identified agent on the project (token,
   else pane, as `task message` resolves it). The screen and an unidentified caller are refused: a review names its
   reviewer or it is no record. Valved as a task message (a looping agent cannot flood a history). Fields validated and
   capped; refused, never cut.
3. CLI verb, Mac (install/kosmos) and Windows (tools/windows/kosmos-cli.js):
   `kosmos task review <project-id> <task-number> approved|changes|finding "<what you found>" [--scope "<what you reviewed>"] [--version "<ref>"] [--file <path>]`
   `--file` sends the same fingerprint `task built --file` sends. The answer says the task's state is unchanged, and how to
   tell its holders (`kosmos task message`), since this slice tells nobody.
4. Wording: engine/taskactphrase.js and the page's copy (web/index.html tkActPhrase), held equal by
   taskactphrase.test.js: "Ann reviewed it: approved (scope, version): note".
5. Day view (engine/feedbackday.js): a `reviewed` row already counts through `byAgent` (`by` names the agent). Its kind is
   worded with the outcome ("reviewed: approved"), and the line heading stays "Tasks you changed" unless a review-only
   day reads wrong there (decide when the test shows the line).
6. Agent-only history: `AGENT_ROW.reviewed` added in tasks.js, so a review by an agent does not rule a task out of
   agentOnlyHistory.

## Rejected

- A `--review` flag on `task built`: the verb is the trap; a flag on it keeps reviewers reaching for "built".
- Telling the holders in this slice: delivery is the task-message route's heaviest part; record and show first, deliver
  in a follow-up if asked. Weakest premise: a "changes" review the builder never hears about. Mitigated by the CLI
  answer naming `kosmos task message`; would change my mind: a reviewer report that a changes review went unread.
- A person's review from the screen: the person approves by closing; no report asks for it.

## Tests

engine/tasks review unit test; route test (identified agent recorded, screen/unidentified/not-a-member/bad outcome/too
long refused, built state unchanged); feedbackday test (a review-only day lists the task with "reviewed: approved");
taskactphrase parity test; CLI shell test for the verb's usage and refusals; Windows CLI parity.

## Built (2026-12-09, April)

- engine/tasks.js `review()` + `AGENT_ROW.reviewed`; server.js route + its entry in AGENT_TOKEN_ROUTE_PATTERNS (on
  check's terms: without it an agent token cannot reach the route at all, the board token is demanded first).
- install/kosmos `_task_review_parse` (shared by the validation pass and the send) + the run case; the body is built
  by node from the environment and sent on stdin (kosmos_curl `@-`), so no hand-rolled JSON escaping and nothing on argv.
- tools/windows/kosmos-cli.js `taskReview`; both CLIs list `review` after `built` (usage, help, unknown-verb list).
- engine/taskactphrase.js + web/index.html tkActPhrase `reviewed`; engine/feedbackday.js words it with the outcome.
- engine/taskguide.js: a paragraph telling a reviewer to record a review, not a built mark.
- Day view heading kept ("Tasks you changed"): each line says "reviewed: approved", and rewording the heading would
  churn three pinned tests for little; would change my mind: a report that a review-only day still reads as idle.

## Tests

server.task-review-10592.test.js (10: recorded, built mark kept, refusals, bad bodies, day view, valve, new input since built for changes and for a finding, the builder refused, the pane path and placeholders), cli.task-review-10592.test.js (3, Mac end to end, the third a node that does not run against the real board; in
ALL_SKIP_OK, as every Mac-CLI file), tools.windows-kosmos-cli-570.test.js (+3, the third a relative --file, and the unknown-verb list is twenty),
engine/taskactphrase.test.js (+4 events), docs/browser-checks/render-taskreview-10592.js (R1-R4).

## Decided in review

- A review does NOT end a task's `--waiting review` mark. One review is not the review: the report this card answers
  was a reviewer whose part was done while another agent's check was still running, so ending the wait on the first
  review would tell the person the work is theirs to look at while a check is still out. The wait ends as it does
  today, when another agent marks the task built (or the person marks it). The guide says so to the reviewer. Weakest
  premise: the person sees "waiting on a review" beside a review in the history. What would change my mind: a report
  of exactly that confusion, which would make "a review ends the wait unless another review is pending" a follow-up.
- A "changes" or "finding" review by another agent is new input since built (tasks.builtInputSinceOf), so the
  builder's row lights as it does for a message; an approval is not (it asks the builder for nothing).
- The route names its caller with processCaller (task check's: token first, else the pane; never throws), so the
  pane path is the shared, tested one.
- The agent whose built mark the task carries (its latest marker) cannot review it: a 409 saying a review by the
  builder is not a second look, and to say it with task message. Rejected: recording it with a "self" mark (the
  history would still read as a review). Weakest premise: only the latest marker is compared, so an earlier builder
  can review after someone else re-marked it. What would change my mind: a builder needing to record a self-check
  as a review, which would be a new outcome word, not this one.
- Membership is notOnProjectRefusal (task check's rule, including a process's empty project), and a review at the
  message limit is told "reviews count with task messages" without the screen tail (the screen records no review).
- A closed task takes a review (unlike a check result, which is refused there): a review of finished work is still a
  record of who looked at it, and it changes nothing on the task.
- The builder is compared as membership compares names (by store key for a caller its token names by key). A pane
  claim is advisory, as on every route that reads one, so a process claiming another agent's pane is that agent here
  too; a token is the only proof of who called.
- A note, scope or version that is only the guide's `<...>` placeholder is refused (as setBuilt, kosmos#8067).
- A token caller named only by its store key (paneless) is the reviewer by that key: its card's sessionName IS the key
  (server.js senderFromAgentToken), so it is recorded, never refused as unnamed.
