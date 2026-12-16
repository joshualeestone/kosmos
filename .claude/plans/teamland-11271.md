# After adding a team, stay on the new team (#11271), and two small marketplace faults (#11272)

Found on the second walk of public 0.8.62 for #11093.

## What changes (all in web/index.html)
1. `tcGoToTeam`: while the gold ring is up and the person has not touched the page, scroll again whenever the topmost new
   card's place in the list changes. Before, it scrolled once, and the "Last talked to" re-sort then moved the new cards away.
2. `.mk-all` ("See All") uses `--gold-edge`. It asked for `--k-link`, which nothing defines, and fell back to `--gold`
   (2.13:1 in light). Now 5:1 in light and 8.66:1 in dark.
3. The setup step's "Answer this one to go on" line goes as soon as the question it names has an answer.

## Decisions
- Follow the place in the list, not the pixel position: the list scrolls inside different containers in the two layouts,
  and a place does not move while a smooth scroll is running.
- Scroll to the topmost new card, as before, so the rest of the team shows below it. Focus stays on the agent it was given
  to, so after a re-sort the two can be different new agents. Accepted: the next Tab brings the focused card into view.
- A card the re-sort MOVES loses keyboard focus just as a redrawn one does, but was still connected, so nothing gave it
  back. Focus now returns to it in both cases (review round 1).
- Rejected: waiting for the re-sort before the first scroll. It can take several seconds, or never come when the list is
  sorted another way.
- Weakest premise: on a busy board other agents can be talked to within the 10 seconds and shift the new cards by a place,
  so the page moves a card's height. Any key, click or wheel stops it.
- Rejected for 3: naming the next unanswered question as the person types. Continue already does that.

## Checks
- `render-teamcreate-4557.js`: 12 agents already there (40 in the list view), 390 wide. Nobody touches the page: a new agent
  is on screen and focused after the re-sort, in the card and list views (a phone through Kosmos+ always shows the list). The person presses a key first: the page is left alone.
- `render-guidedsetup-10405.js`: the line stays for another question's answer and for spaces, and goes for a real answer.
- `render-marketplace-10403.js`: See All is at least 4.5:1 in both themes. Two parked PRs (#11117, #11210) edit the same
  one-line README row; whichever lands second rebases.
- All three were run against main's page as the control: each new check fails there, in both browsers (See All in light only).
- The focus assertion fails in both browsers and both views with the focus change taken out.
- One line carried for Mona Lisa (#11201): the corner check failed in a real Chromium window at 2x because of the Refund Desk
  picture's own ring, so that corner at that size is named in its list. It passes without windows either way.
