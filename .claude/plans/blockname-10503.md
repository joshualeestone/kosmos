# blockname-10503: the Blocked list names a guest by the owner's label

Card kosmos#10503 (guest walk 12-08; review of invitedas-guest #10506 round 2 and round 7).

## Change
server.js roomBlock: `bm.block(row.member, name)` where name is the owner's label for that account
(`fedmembers.labelsFor(project).get(row.member)`, the key the room route uses for invited_as) when there is one, else
the sender's own `row.from` (as before). The 200 answer's `name` is the same. A failed read of the invites record keeps
the sender's name (labelsFor answers an empty Map on a failed read; the route's try/catch is a second guard).

Decided: the label wins even over a name the guest typed (the card's suggestion): the Blocked list is the owner's own
list, and their label is the stable name they chose; a typed name can change and two guests can type the same one.

## Tests
server.room-block-10503.test.js (real route, real invites record): two unnamed guests listed by two labels; a named
guest by the label; CONTROL: no label keeps the sender's name; precondition: the room shows the same labels.
Mutant (label never used) reds 2 of 4. Neighbours 8625 and 8631 green (17 pass).

## Review
Round 1 (opus, blind): no BLOCKER/WARNING/CONVENTION, converged. NITs: cross-project label arm ADDED (a global-map
mutant reds it); comment says the name is the blocking room's label FIXED; plan wording FIXED; the phone toast uses its
own local name: added to #10515.
