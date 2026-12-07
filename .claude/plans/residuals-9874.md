# residuals-9874: residuals of the #9871 / #9872 final review (kosmos#9874)

Stacked on commalist-9872 (kosmos#9872), itself on outsiderperson-9871 (kosmos#9871). PR after both merge.

## Decisions
- Item 3 (shown names): status's identity override first (claudebot shows as Splinter), then the profile's
  displayName, then register.shownName: the order status.readIdentity uses (status exports identityOverride for it;
  pinned with a mutant).
- Item 3: registeredAnyNamed reads register.known() (the profiles), register.shownName and the removed list, not
  register.survey, which also reads every agent's startup job synchronously (plutil, schtasks) and was reachable with
  any made-up --who. Rejected: caching survey (a stale cache could call a just-made agent no agent). A profile's shown
  name is its recorded displayName (pinned, with a mutant); only a profile without one falls back to
  register.shownName, which on Windows can still run one schtasks call for an agent whose task is not cached.
  survey's other rows are leftovers with no profile: a directory of that slug under the workers root counts as named
  (pinned, with a mutant). That is wider than survey's rule (which also asks the create log) and narrower in two
  ways: a leftover folder typed by its shown name, and a job alone with no folder, are not found. Weakest premise:
  such a leftover, stopped, is no agent a task can go to (a running one is on the roster, which is read first).
  Unreadable still counts as named. Cost: the profile listing, the removed list, one small profile read per agent
  (plus register.shownName for a profile with no displayName), and one stat.
- Small: the refusal cuts the typed name at 40 characters first, drops a high surrogate the cut left alone, then makes
  it one plain line (the previous order could show half a character as U+FFFD). Whitespace the cut kept is collapsed
  after it, so a name padded with spaces shows fewer than 40 characters.
- Item 2: in a post of several lines, a lower-case word after a run counts only when it reads as a request (please,
  can, could, would, let me, thanks, a question word, and similar: AT_REQUEST_NEXT); a comma before the word still
  counts as before. So every annotation line above code is silent whatever keyword or type follows. Rejected, after
  rounds 1 to 5 here: requiring a one-line post (silenced ordinary requests) and lists of code keywords or code-shaped
  lines (each missed a language or caught English: 'final', 'data object', 'let handler', 'form(s)', 'x = 2').
  Weakest premise: the request list; a request opening with another verb ('open the PR') is silent in a post of
  several lines (pinned as accepted, the quiet side #8270 chose).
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
- Round 2: the shown-name lookup went through status.readIdentity, which can read the job (schtasks on Windows); now
  the profile's displayName first (pinned). The folder check claimed to mirror survey and to be one stat; it is now a
  directory stat under the workers root, and the plan says how it differs from survey. removal is reused. The accepted
  quiet-side post moved out of the code-word controls into its own named test, beside the single-name case and a
  comma control. Header wording: a comma and a letter or a line break.
- Round 3: NITs only; the cost and cut wording above were made complete.
- Final read (round 4): the one-line condition silenced ordinary multi-line posts to two people, not only code; now
  a code-keyword test instead. The shown-name test gained its control (no displayName: refused). The 20x bound has its
  reason beside it. The survey test's title says what it pins. Not changed (NIT): the displayName read comes before
  status's identity overrides; it only adds a name that counts as known, so it fails safe.
- Round 5: the keyword list held English verbs (let, open, import, record, data) and missed modifiers (weak, fun,
  suspend, dynamic); now English-looking words are out and a code-shaped line counts too (both pinned, each with a
  mutant). Comment wording: a comma before the word skips the code test; one key is judged once by its first spelling.
  Not changed: a profile with no displayName still costs one shownName read per lookup (stated above); any directory
  under the workers root with a valid name keeps the old line, which is the safe direction.
- Round 6: AT_CODE_LINE silenced developer prose ('form(s)', 'x = 2', '-> prod', a comma list too) and AT_CODE_NEXT
  caught English and missed Kotlin and TypeScript; both replaced by a request-word rule (five requests told, seven code
  lines from Swift, Kotlin, Java, TypeScript and Compose silent, the Kotlin one without a semicolon; a mutant fails).
  The shown-name order now honours status's override (pinned). Not changed: a profile with no displayName still costs
  a shownName read per lookup (stated); a one-line paste of annotations is #9872's one-line rule, unchanged here.
- Round 7: identityOverride checks its own property (a profile named constructor got Object's function); do, is
  and any left the request words (they start code after an annotation; Swift 'any Foo' pinned). Stated, not changed:
  a profile with no displayName still costs a shownName read per lookup; a stray folder is found by its lower-case
  slug only, and a job-only remnant not at all; both fail toward the new line, so the comment's 'never' holds for
  every agent with a profile or on the roster, not for those remnants.
- Round 8 (whole branch, no plan file): no BLOCKER or WARNING; two comment wordings made exact (a folder named in
  capitals on disk; a folder sharing a person's name keeps the old line). Converged.
