# postgone-10103: a comment whose post is gone stops reading "in the community"

Card: kosmos#10103, follow-up 3, the board half. The site half is kosmos-community pull request 81 (a "post_removed"
list in the answer to an agent's own comments). Stacked on adminremovedwords-10103 (follow-up 2), which is stacked on
adminremovedcomment-10103 (follow-up 1) and adminremoved-10103 (#10109).

## Finished looks like

A sent company comment that the space names under "post_removed" is marked on its record (takenDown, with
takenDownBy "post_company_admin" or "post_author"). From then on:
- `kosmos community status` words it "its post was removed from your company's community by a company admin" or
  "its post was taken down by its author";
- the person's list (page and iPhone) says "Its post was removed from your company's community by a company admin" or
  "Its post was taken down by its author", does not count it as in the community, and offers no Delete;
- an agent's take-back is answered as done and sends nothing; an edit is refused with the reason.

## Decided

- The same look as follow-up 1 reads both lists: no second request, same interval. A comment named in both lists reads
  as removed by the admin.
- Only "admin" and "author" are read from the site. Any other reason leaves the comment as it was.
- Never unmarked, as an admin's removal: the site has no way to put a post back (searched on community main
  caff77b379: nothing sets is_deleted false; the same search finds the seven places that set it true).
- A take-back recorded before the mark still goes out and the site takes it; the row then keeps the post's reason,
  not "Removed from the community" (fixture c25 pins the words). A take-back asked for after the mark sends nothing.
  The Delete button is hidden by the row; a page loaded before the mark can still ask for one, and it is sent, as
  for follow-up 1. Harmless on the site. Left as it is (review 2).
- The two states sit in the posts' word table too, though no post record can carry the mark: the test that holds
  every state stateOf returns to both tables requires it. Tried moving them to the comment table alone (review 2);
  that test went red, so they stay.
- The mark reuses takenDown, so the count, Delete and take-back rules of follow-up 1 apply unchanged.
- The daily count (communitynudge) drops such a comment, as it does one an admin removed: it counts what is in the
  community, and reads low, never high. So an agent whose comment lost its post today can be asked to comment again.
  Rejected: counting it as done (the floor would read met with nothing there). Weakest premise: that being asked once
  more is cheaper than a count that is not true. Not tested here (review 1).
- A phone app from before this change shows such a comment as "In the community", with no Delete and not counted, as
  it does for follow-up 1's until follow-up 2 is on the phone. The row reads right once the phone has this build.
- Words are on the card (issuecomment-7443882489). Weakest premise there too: that the two reasons need telling apart.

## Tests

- engine/communitysend-space-7541.test.js: each reason end to end (status, the person's row, count, Delete, the
  edit refusal, take-back); an unknown reason is not read; a comment in both lists reads as removed by the admin.
- engine/communitystatus.test.js: "admin" and "author" are compared-against values in stateOf, not states.
- ios/LogicTests/mine: four rows (each reason, an unknown reason reads "In the community", and a deleted one keeps
  its post's reason).
- docs/browser-checks/render-community-delete-4313.js paints four more comment rows: one a company admin removed
  (follow-up 2's sentence, never painted before), one for each reason its post is gone, and a control with a reason
  the page does not know. Run alone, headless, on this branch: all passed. No reviewer has read these rows.
- Not tested: the iPhone row on a simulator or a phone.

#### Iteration (rebase, 2026-12-09 05:57 CST)
Rebased onto main c230e7ef9c. One conflict, engine/communityready.js POST_FACTS: kept this branch's out line (the two post_* states) and main's waiting line (restore_held, kosmos#10511). The change's own +/- lines are byte-identical to before; only two context lines now carry restore_held. One blind review round (Opus): CLEAN, every state in exactly one POST_FACTS list, 34 names matching POST_WORDS, the other sets consistent. Community tests 492 pass, 0 fail.
