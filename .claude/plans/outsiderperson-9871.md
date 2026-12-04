# outsiderperson-9871 (kosmos#9871)

## Problem
Feedback 12-04: an agent @-named a person outside Kosmos in a project room for two weeks; nobody could receive it and
nothing told the agent. Its task looked like an agent that had not answered.

## Measured on main 3c6149d3f1
- Header form (`Leo -> Marla:`): #8566 sentence. `@agent-off-project`: #8270 sentence. `@Marla`: nothing. Bare `Marla,`: nothing (by design).
- `task add --who Marla`: "that agent is not on this project, so the task cannot be given to it", no next step.

## Change
1. engine/messages.js unmatchedNote: @-names of no member get the #8566 sentence (same filters; skip e-mail, @scope/pkg,
   code spans, all/everyone). The sentence adds that no room reaches someone outside Kosmos, naming task hold --for-you.
2. server.js withAddMemberHint: a name that is no agent this board runs gets notAnAgentRefusal (not an agent here; keep it
   with an agent; task hold <project> <n> --for-you). An agent the board runs keeps #8501's --add-member step.
3. engine/agentnudge.js: the --for-you clause also covers a task that waits on someone outside Kosmos.

## Tests
engine/messages.outsider-9871.test.js, server.task-person-9871.test.js (each fails against a mutant removing its branch);
updated expectations in messages.unmatched-8566 (the new sentence) and messages.mention-4642 (a capitalised
@Notanagent gets the no-member sentence; lower-case @notanagent and @cream stay silent as before); agentnudge-foryou-9810 wording.

## Review decisions
- Round 1 W1 (deferred): an @-name of no member beside a member who WAS woken (`@Kano and @Marla`) says nothing,
  as #8566 decided for the header form: the note speaks only when the post woke nobody, since a woken member can answer
  or point the poster at the gap. Widening it would change #8566's rule for headers too; a separate card if wanted.
- Round 1 W2 (fixed): only a capitalised @-word counts, and common code words after @ (annotations, JSDoc tags, CSS
  at-rules) never do, so a lower-case @-name stays silent (a false negative, the quiet side, as #8270 chose).
- Round 1 W3 (fixed): a name some agent answers to, even ambiguously, keeps the old refusal (rosterAnyNamed).
- Round 2 (fixed): an @-word counts only placed as an address (line start, or followed by , : ? ! or the end of the
  post), since no list of code words after @ is complete; the list stays as a second filter. A name not found on an
  incomplete roster read (kosmos#9217) keeps the old line. The refusal is worded for a task or a part, add or assign.
- Round 3 (fixed): the room line's outsider advice is conditional ("If it is someone outside Kosmos"), since the name
  may be a typo; a refused task add says to add it with --who me first (no task number exists yet); an agent's shown
  name (Ice Cream for icecreamkitty) is matched too. Residual, written at the code: a member on another computer typed
  by a shown name this roster does not hold also gets the line (it says "on this computer", which stays true).
- Round 4 (fixed): a stopped agent Kosmos still knows (a profile, no pane) is looked up among the registered agents
  before the line is given, and an unreadable survey counts as named (registeredAnyNamed). An @-word counts only
  before , : ? ! or the end of the post, or opening the post before a lower-case word; names may carry letters outside
  ASCII (@José). Residual: a post that OPENS with an unlisted annotation before a lower-case word (@Transactional public)
  is told, as '@Marla can you' is; the two cannot be told apart by placement. The 4653 CLI fixtures carry the new sentence.
- Round 5 (fixed): the line needs a roster that says it is complete (=== true); both callers pass safeRoster's, which
  always carries the flag. Deferred: prose like "ping @Foo!" before punctuation is told it named no member; the
  sentence is conditional and the plan already accepts the noisy side there, since placement is the only signal.
- Round 6 (fixed): in a post of more than one line (read from the raw text, since the cleaned text loses its line
  breaks) an @-word counts only before , : ? or !, so a pasted block that opens or ends on an annotation stays silent.
  Names in another script get their own dedup key. The refusal's first step reads for a caller with no card too
  ("add it for an agent on the project (--who me, when you are one)"). Comments now say what the loop reads.
  Not taken: dropping the apostrophe from O'Brien in the refusal is kept, since the name sits inside a single-quoted
  --because; the test-order note in server.task-person-9871 stays, as a comment beside the test it governs.
- Round 7: nothing new (two restated deferrals). The static set before queueing then failed fixture-discipline (a
  roster built by hand in the incomplete-read test); it now copies the installed fleet's real rows. Round 8 reviews that.
- Round 8 (fixed): one name in another script said twice is said once; the nudge says "reaches that someone" so the
  pronoun cannot point at the outsider. The comma-list WARNING (`added @Transactional, @Cacheable`) went to its own
  card, kosmos#9872, per the 8-round rule. Final whole-branch round (no plan file): no BLOCKER; its WARNINGs restate
  rounds 1 and 3, and no CLI matches the old refusal text. Review-round notes were removed from code comments (they
  live here).
