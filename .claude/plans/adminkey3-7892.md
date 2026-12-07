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

### Round 3 (Sonnet, blind, whole branch): no BLOCKER; one WARNING, four NITs; no code change (converged)
- WARNING (declined again, residual): the set-aside line goes when the next read hides the box. On a build with no
  helper there is nothing left to offer once the key is aside, so the box going is accurate; only the line's time on
  screen is short. Keeping a press's line past a read is page work for the next slice (with round 2's).
- NIT (declined): noHelper says "Update Kosmos and try again" while the no-make lines name no remedy. The no-make lines
  are the truthful ones everywhere (round 2); noHelper is slice 1's and unchanged here.
- NIT (declined): said() now accepts the no-make lines too; make() never throws them.
- NIT (declined): the web test fixtures keep the plain lines; they test the client, which shows whatever it is sent.
- NIT (declined): the source pin is redundant with the behaviour tests; kept as the cheap guard on a fourth send site.

### Page fix after round 3 (the residual rounds 2 and 3 both raised)
Built after all, because two reviewers named it: asideSaid keeps a successful set-aside's line, and the block, up
through a read that offers nothing, until a read with its own line, a new press, or leaving the company view replaces
it. Two web tests (a mutant without the new visibility term turns the first red); static set 4274/0.

### Round 4 (Opus, blind, whole branch): no BLOCKER; one WARNING, two NITs
- WARNING (accepted): a read showing a key or offering Make did not retire the set-aside hold, so the old line could
  hold the block up again over a later empty read. Now retired by such a read; a test covers both (a mutant without the
  retire turns it red).
- NIT (accepted): a 200 ok with no line of its own no longer counts as a set-aside line.
- NIT (accepted): the failed-press check now starts from a held flag, so a press that forgot to clear it fails.

### Round 5 (Sonnet, blind, whole branch): no issues; one NIT declined; converged
- NIT (declined): a view moving straight from one company to another would keep the hold. A computer is in one
  company at a time, and leaving one paints the non-company view (plusAdminKeyMaybe(false)), which retires it; the
  press-line hold has the same, older exposure.

## Browser-check gates (after the rebase, 2026-12-05)
pre-pr's two browser-check gates went red on web/index.html. Decided: trailers, not new browser checks.
- Coarse gate: slice 3 changes only when the admin key block stays visible (one flag, asideSaid), no element, style
  or copy. web.adminkey-7892.test.js runs the page's own plusAdminKeyShow/Maybe/Make, lifted from web/index.html,
  against a stand-in document, with the answer order chosen by the test; that is where this logic is asserted.
- Surface gate: the token it matched is 'msg' in plus-org-adminkey-msg. render-unread-edge-3743 and render-agentdm-3414
  assert message rendering and name nothing of the admin key block (0 matches for plus-org-adminkey in either).
- Weakest premise: a stand-in document cannot show a layout or paint defect; this change has none to show.
