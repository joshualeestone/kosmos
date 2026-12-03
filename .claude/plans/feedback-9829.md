# feedback-9829: the 12-03 afternoon feedback items (kosmos#9829)

Owner: Ice Cream Kitty. Card: kosmos#9829 (claimed by Splinter for me, 15:47 CST).

## Items in this branch
1. Typos: engine/didyoumean.js counts a swap of neighbouring letters as one edit (optimal string alignment) and names
   both commands when exactly two are equally near (three or more: none). Both CLIs share the module.
2. kosmos away: engine/awaydigest.noWindowText says which of three is true when there is no window (no report at all;
   reports with none marking the session start; reports only since the session began). server.js uses it.
3. kosmos post usage line names [--file <path>] on both CLIs.
5 (part 1). engine/releasenotes.notesFor files a shown item under shownIn, and a pending item written at or after the
   last promoted release under the build; an older pending item keeps since.
4. kosmos agent list ends with "No longer Can't tell since your last look: <name> (<state>)". The route keeps, per
   caller (agent by token name, the person as one caller), the names it last showed as Can't tell, in memory only
   (capped at 500 callers); a partial answer neither lists nor records. engine/clilists.recoveredSince + agentLines.

## Not in this branch (on the card)
- 5 part 2: a line for a version that shipped no notes, which needs a record of released versions.
- 6 and the Windows lines: one line each on the card.

## Decisions
- Reversing #8948's "a tie suggests nothing": naming two is not a wrong guess. Three or more stays none.
- The away sentence is a wording fix: the record is the same one kosmos report reads.
- Release notes: shownIn over since (132 of 212 shown items were shown later than since). Restart notes may now say
  restart to an agent that already has a fix; that errs toward restarting.

## Weakest premise
Item 4: memory only, so the first look after a board restart lists no recoveries. Accepted: persisting a per-caller
list to disk for a convenience line is more state than it earns.
That `since >= lastProd` marks a pending item as the coming build's own. An item written before a promote and left
pending through it keeps since (by design), so it would appear under an older version.

## Done when
Each item reproduced on the card, fixed with a test that fails before the fix (controls run), reviewed, pushed after
the 0.8.44 cut, CI green.
