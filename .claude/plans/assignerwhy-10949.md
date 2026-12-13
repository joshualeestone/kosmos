# assignerwhy-10949: an Assigner give says why it chose

Card: kosmos#10949 (split from #10936 ask 1). Option 1 of the card's three: say why, on the task.

## Decided
- **Option 1 only.** Cheap, reversible, and it makes a bad pick visible. Option 2 (prefer a member whose role words
  match the task) is NOT built: free-text matching is fuzzy and a wrong preference is worse than none, so it needs a
  test set of real role/task pairs first. Option 3 (a "no build work" role) needs a person to act.
- **Where it shows:** the task's activity, the existing `assigned` row (engine/taskchat.js), which the page
  (tkActPhrase) and the CLIs (engine/taskactphrase.js) already render. No new surface.
- **What it says, Kosmos's own facts only:** "free for at least N minutes" (idleSince is not saved, so after a
  restart of the board or the Assigner the clock starts again: a lower bound); how many OTHER members of the same
  project were free in the same pass AND could have been given this task by pick's own rules (whoMayGet, plus the
  review-only skip pick also makes), worded "could have been given it at the pick", which is what is measured (a failover move records no count); the agent's role here as set, or
  "No role set here" only when the Assigner read none (a give with no why says nothing about the role). The role ends
  "(role words are not matched to the task)" (a review-only role does keep a member out, #7429), so it does not read as a reason. A failover move names who it came from; a take-back
  (agent could not be reached, server.js givePart, marked by an explicit takeBack flag) says so instead of a reason.
- **Readiness found first:** step() now finds every ready agent in a first pass (same checks, same order as before),
  then picks. This is what lets a pick count the others; no behaviour changes.
- **Validation at the write:** assignerWhy keeps only safe non-negative integers and a non-blank trimmed role; anything
  else is left out, so a bad value never becomes words. A non-Assigner give records none of it.
- **Agent wording:** the role is the member's own words, so the CLI's agent mode quotes it (own()), as other
  person-or-agent words are.

## Weakest premise
"Ready in the same pass" is a snapshot of one tick: a member that became ready a minute later is not counted, and
"no other free member could have been given it" can read as stronger than it is: a member counted may then be given other work in the same
pass (one given work EARLIER in the pass is left out), or held by the hourly caps, and the row does not say why this member and not one of them (roster order). The words say "could have been given it at the pick", the moment of the pick.

## Not done
- The server's stdout log line is unchanged (it already names the agent and the task).
- Interaction with #10944 (same file, different hunk: hasOpenWork's helper): whichever merges second rebases.

## Wording rounds
Rounds 2 to 6 each reworded the count line; it now names both limits a reader needs ("free", "at the pick").

## Tests
engine/assignerwhy-10949.test.js (10, incl. tick's seventh argument), server.assignerwhy-10949.test.js (2: the real
givePart path with the why and the take-back; the board's give lambda pinned in the source, as its timer is inert
under test), taskactphrase.test.js parity fixtures. Perturbations: dropping the record
spread fails 3; dropping the why from runOnce's give fails 1. All 48 test files naming the touched code pass.
