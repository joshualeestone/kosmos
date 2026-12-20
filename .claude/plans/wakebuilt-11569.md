# wakebuilt-11569: the wake reminder says what a task's built mark means for the holder told

kosmos#11569, a follow-up to kosmos#10624. When a task's wake comes, engine/taskwake.js tells one holder "that time has
come. Pick it up now." and says nothing about a built mark on the task, so a holder opens the task to find out whether
a colleague's mark covers its part. The idle nudge (engine/agentnudge.js) already answers this (kosmos#8067, #11144).

## Change
- engine/agentnudge.js: the facts the marked line reads (`markFacts`) and the line itself (`markedLine`) move out of
  openParts and nudgeText into two exported functions. nudgeText and openParts call them; their words are unchanged
  (all 25 agentnudge test files pass unchanged).
- engine/taskwake.js: owed() items carry the task; tellText(item, card, who, now) adds, before "Pick it up now":
  - a colleague's or an unnamed mark: the idle nudge's own sentence for that holder (markFacts plus markedLine);
  - the holder's own mark: "You marked it built (when), so this is about why the wake was set, not about doing the work
    again.";
  - a mark that frees everyone (builtFreesAll): it covers everyone on it, with the same "why the wake was set" clause;
  - for those two, when done-when checks are not reported met, the count of them in place of "not about doing the work
    again" (a mark can stand with a note of what is left);
  - which checks are open comes from one function both lines read (agentnudge.openChecksOf: not reported met, and not
    reported unmet and moved to another task);
  - the borrowed sentence leaves out "and Kosmos stops nudging you about it" (markedLine's forWake), which is about the
    idle nudge, not the wake. That is the only difference, and a test holds it to that.
  - nothing for no mark or a repeating task. A holder with no open part of its own (the agent that set the wake, told
    when nobody holds a part) hears who marked it, with the same clause or check count, since that mark covers it
    (tasks.builtForReader); an unnamed mark says nothing to it. The own-mark and everyone sentences do not depend on a
    part.
  The sweep passes the picked holder and its clock.
  A record the mark facts cannot read drops only that sentence (caught), never the reminder. The task rides on owed()
  items as a non-enumerable field, so sweep's results do not copy the whole record.

## Tests
engine/taskwake-built-11569.test.js: a colleague's mark gives the idle nudge's exact sentence for the same holder (and
the nudge itself carries it, as a control); the holder's own mark; no mark (control); a repeating task, no snapshot, a
holder with no part; the person's mark (covers everyone); an unnamed mark (the nudge's words); an unreadable record;
the setter's own mark with two open checks and no part; checks met or moved, not counted; nobody holding a part, a
colleague's mark, the setter told (the no-part guard's own case). Mutations: the call removed, the own-mark branch
removed, the no-part guard removed, the repeat
guard removed, the everyone branch removed, the catch removed, the task made enumerable; each reds. All 33 test files
naming agentnudge or taskwake pass (659).

## Rejected
- Skipping the reminder for a holder whose colleague marked it built: the wake was set for a reason, and a colleague's
  mark does not finish the reader's part.
- A sentence of the wake's own: two wordings for one fact drift.

## Weakest premise
That the report's bare line came from the wake path. The idle nudge already carries the sentence. If another bare path
turns up, it should call markedLine too.

## Review notes
- A holder with two open parts gets the facts for its first one; the idle nudge writes one line per part. Rare, and
  one wake line per task is what the wake sends.
- tellText's time words now use the sweep's clock (o.now) rather than Date.now(); the server passes Date.now().
- With open checks, the own and everyone sentences give the count and stop: the work is not done, so neither "why the
  wake was set" nor a command is added. The colleague sentence names each check because the idle nudge's does.
