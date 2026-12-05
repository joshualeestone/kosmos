# adminkey3-7892: #7892 slice 3, no promise of a new admin key on a build with no kosmos-se

## Problem
Slice 2's round 8 warning: "You can make a new one.", "so you can make one for your company" and "Set it aside to
make a new one." are untrue on a build with no kosmos-se helper.

## Decision
Soften, not refuse: adminkey.withoutMake(line, canMake) swaps the four promising lines for versions that say "This
Kosmos cannot make a new one until it is updated." The route decides stuck/asideable from the plain lines and wraps
only what it sends. Refusing a set-aside was rejected: clearing a damaged or foreign key is still worth doing.

## Weakest premise
"until it is updated" assumes the cause is an old build; a helper that is present but not runnable reads the same.

## Review rounds

### Round 1 (Sonnet, blind): no BLOCKER; two WARNINGs, two NITs
- WARNING (accepted): make() reads the kept record before the helper, so a hand-made POST could get the plain
  otherOrg/unreadable line. The make refusal is wrapped too; a route test covers both (a mutant turns it red).
- WARNING (accepted, as a pin): the route tests cannot reach the helper-present arm (faking one writes a binary into
  the checkout). A source pin requires three withoutMake sends, one helperPath() call, and no plain SAY send.
- NIT (accepted): the route reads the helper once (canMake), so the offer and the lines cannot disagree.
- NIT (accepted): a route test for a pressed Make with another company's key or a damaged record.
