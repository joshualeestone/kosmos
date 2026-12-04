# feedback-9829: the 12-03 afternoon feedback items (kosmos#9829)

Owner: Ice Cream Kitty. Card: kosmos#9829 (claimed by Splinter for me, 15:47 CST).

## Items in this branch
1. Typos: engine/didyoumean.js counts a swap of neighbouring letters as one edit (optimal string alignment) and names
   both commands when exactly two are equally near (three or more: none). Both CLIs share the module.
2. kosmos away: engine/awaydigest.noWindowText says which of three is true when there is no window (no report at all;
   reports with none marking the session start; reports only since the session began). server.js uses it.
3. kosmos post usage line names [--file <path>] on both CLIs.
4. kosmos agent list ends with "No longer Can't tell since your last look: <name> (<state>)". The route keeps, per
   agent token (by store key; by name for twins), the names its last list look showed as Can't tell, in memory only
   (capped at 500). Only `kosmos agent list` asks with look=1, so `kosmos agent model` does not spend the look. A
   request with no agent token (the person, a token-less agent, a script) has no last look of its own and gets none.
   A partial answer neither lists nor records. engine/clilists.recoveredSince + agentLines.

## Not in this branch (on the card)
- 5: filed by shownIn, then reverted in review 1 (shownIn is when an item was advertised, up to 80 versions after it
  shipped; the pending rule moved items between builds). Redesign: stamp the version an item shipped in at the cut,
  plus a record of released versions; after the 0.8.44 cut, as its own PR.
- 6 and the Windows lines: one line each on the card.

## Decisions
- Reversing #8948's "a tie suggests nothing": naming two is not a wrong guess. Three or more stays none.
- The away sentence is a wording fix: the record is the same one kosmos report reads.

## Weakest premise
Item 4: memory only, so the first look after a board restart lists no recoveries. Accepted: persisting a per-caller
list to disk for a convenience line is more state than it earns. A look whose answer never arrives is still spent.
The person's own CLI gets no recovered line, since a board-token request cannot be told from a token-less agent's.

## Done when
Each item reproduced on the card, fixed with a test that fails before the fix (controls run), reviewed, pushed after
the 0.8.44 cut, CI green.
