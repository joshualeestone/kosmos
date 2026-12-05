# adminkey3-7892: #7892 slice 3, no promise of a new admin key on a build with no kosmos-se

## Problem
Slice 2's round 8 warning: "You can make a new one.", "so you can make one for your company" and "Set it aside to
make a new one." are untrue on a build with no kosmos-se helper.

## Decision
Soften, not refuse: adminkey.withoutMake(line, canMake) swaps the four promising lines for versions that say "This
Kosmos cannot make admin keys." The route decides stuck/asideable from the plain lines and wraps
only what it sends. Refusing a set-aside was rejected: clearing a damaged or foreign key is still worth doing.

## Weakest premise
That a person who sets a key aside on such a build reads the line before the next read hides the box (round 2).

## Review rounds

### Round 1 (Sonnet, blind): no BLOCKER; two WARNINGs, two NITs
- WARNING (accepted): make() reads the kept record before the helper, so a hand-made POST could get the plain
  otherOrg/unreadable line. The make refusal is wrapped too; a route test covers both (a mutant turns it red).
- WARNING (accepted, as a pin): the route tests cannot reach the helper-present arm (faking one writes a binary into
  the checkout). A source pin requires three withoutMake sends, one helperPath() call, and no plain SAY send.
- NIT (accepted): the route reads the helper once (canMake), so the offer and the lines cannot disagree.
- NIT (accepted): a route test for a pressed Make with another company's key or a damaged record.

### Round 2 (Opus, blind, whole branch): no BLOCKER; two WARNINGs, two NITs
- WARNING (accepted): nothing checked the route on a build WITH a helper. A route test stubs enrolsign.helperPath and
  gets the plain lines, with a no-helper control; a mutant hard-coding `false` on the GET turns it red.
- WARNING (declined, residual for the next slice): after a set-aside the page reads again, gets no offer and no error,
  and hides the box, so the no-make line goes with it. That is slice 2's page behaviour (review 4: once a read lands
  the state decides); keeping a press's line past a read is page work of its own.
- NIT (accepted): "until it is updated" is untrue where an update never adds kosmos-se (Linux, Windows, a checkout).
  Now "This Kosmos cannot make admin keys."
- NIT (declined): the premise test fails loudly on a checkout with a hand-built bin/kosmos-se, never falsely passes.
