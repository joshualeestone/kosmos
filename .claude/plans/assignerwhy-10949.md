# assignerwhy-10949: an Assigner give says why it chose

Card: kosmos#10949 (split from #10936 ask 1). Option 1 of the card's three: say why, on the task.

## Decided
- **Option 1 only.** Cheap, reversible, and it makes a bad pick visible. Option 2 (prefer a member whose role words
  match the task) is NOT built: free-text matching is fuzzy and a wrong preference is worse than none, so it needs a
  test set of real role/task pairs first. Option 3 (a "no build work" role) needs a person to act.
- **Where it shows:** the task's activity, the existing `assigned` row (engine/taskchat.js), which the page
  (tkActPhrase) and the CLIs (engine/taskactphrase.js) already render. No new surface.
- **What it says, Kosmos's own facts only:** minutes the agent had been free; how many OTHER members of the same
  project were free in the same pass (a review-only or swarm-off member is not counted: pick never gives it the
  project's tasks), worded "free then" so it claims the moment, not availability; the agent's role here as set, or
  "No role set here" only when the Assigner read none (a give with no why says nothing about the role). A failover move names who it came from; a take-back
  (agent could not be reached, server.js givePart, marked by an explicit takeBack flag) says so instead of a reason.
- **Readiness found first:** step() now finds every ready agent in a first pass (same checks, same order as before),
  then picks. This is what lets a pick count the others; no behaviour changes.
- **Validation at the write:** assignerWhy keeps only safe non-negative integers and a non-blank trimmed role; anything
  else is left out, so a bad value never becomes words. A non-Assigner give records none of it.
- **Agent wording:** the role is the member's own words, so the CLI's agent mode quotes it (own()), as other
  person-or-agent words are.

## Weakest premise
"Ready in the same pass" is a snapshot of one tick: a member that became ready a minute later is not counted, and
"no other member was free" can read as stronger than it is: a member counted may then be given other work in the same
pass, or held by the hourly caps. The words say "free then", the moment of the pick, not "available".

## Not done
- The server's stdout log line is unchanged (it already names the agent and the task).
- Interaction with #10944 (same file, different hunk: hasOpenWork's helper): whichever merges second rebases.

## Tests
engine/assignerwhy-10949.test.js (8), server.assignerwhy-10949.test.js (1: the real givePart path, the why and the
take-back), taskactphrase.test.js parity fixtures. Perturbations: dropping the record
spread fails 3; dropping the why from runOnce's give fails 1. All 48 test files naming the touched code pass.
