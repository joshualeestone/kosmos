# residuals-9874: residuals of the #9871 / #9872 final review (kosmos#9874)

Stacked on commalist-9872 (kosmos#9872), itself on outsiderperson-9871 (kosmos#9871). PR after both merge.

## Decisions
- Item 3: registeredAnyNamed reads register.known() (the profiles), register.shownName and the removed list, not
  register.survey, which also reads every agent's startup job synchronously (plutil, schtasks) and was reachable with
  any made-up --who. Rejected: caching survey (a stale cache could call a just-made agent no agent). survey's other
  rows are strays: a worker folder with no profile is checked by one stat and counts as named (pinned, with a mutant);
  a job alone, with no folder and no profile, is not checked. Weakest premise: such a job-only remnant, stopped, is no
  agent a task can go to (a running one is on the roster, which is read first). Unreadable still counts as named. The
  lookup still reads each profile's shown name (status.readIdentity), O(agents) small file reads.
- Small: the refusal cuts the typed name at 40 characters first, drops a high surrogate the cut left alone, then makes
  it one plain line (the previous order could show half a character as U+FFFD).
- Item 2: for a run in a post of several lines, a lower-case word after it counts only after a comma; a line of code
  ('@Service @Transactional public class Foo') is silent. Quiet-side cost, pinned as accepted: 'Hi all' then a line
  '@Marla and @Quist please sign' with no comma is silent, the same as a single @-name there under #9871 (measured on
  all three branches: '@Marla please sign' on that line was already silent).
- Item 4: the timing bound is 20x for 10x the words (linear measures under 2x, the per-word version about 41x). Why
  looser than 12: the #9872 final review projected about 10.6x for linear code on a slow runner once the small sample
  rises above the 5 ms floor (8 ms and 85 ms), which 12 would fail by a hair; 20 still sits halfway to 41x.
- Small: one name is judged once, before the roster lookups (mayMean, outsiderNamed, personInTarget). The result is
  the same except for two spellings that share a key ('@Josh' and '@Josh's'), now judged once by the first; not pinned.

## Not done here, left on #9874
- Item 1: prose lists of code annotations after a colon or a short opener ('In the service, @Transactional and
  @Cacheable are set'). Placement cannot separate them from people; it needs a different signal.
- The room note's hold command keeps <project-id>: unmatchedNote is not given the project id.

## Tests
server.task-person-9871.test.js: register.survey is not called on a refusal (mutant calling it fails); a 40-character
cut through an emoji leaves no lone surrogate or U+FFFD (mutant without the strip fails); the stopped-agent case now
asserts the old line itself. engine/messages.outsider-9871.test.js: the code-line control (mutant without the
one-line condition fails); the per-word mutant still fails the timing test at 41.4x.

## Review
- Round 1: a worker folder with no profile was newly called no agent (fixed: one stat, pinned with a mutant); the run
  silence in a longer post is pinned and measured as matching #9871's single-name rule (the reviewer's claim that a
  single @-name was newly silenced was false, measured on all three branches); plan wording fixed for the dedup and
  the timing bound.
