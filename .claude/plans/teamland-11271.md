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
- Scroll to the topmost new card, as before. Focus handling is untouched.
- Rejected: waiting for the re-sort before the first scroll. It can take several seconds, or never come when the list is
  sorted another way.
- Weakest premise: on a busy board other agents can be talked to within the 10 seconds and shift the new cards by a place,
  so the page moves a card's height. Any key, click or wheel stops it.
- Rejected for 3: naming the next unanswered question as the person types. Continue already does that.

## Checks
- `render-teamcreate-4557.js`: 12 agents already there, 390 wide. Nobody touches the page: a new agent is on screen after the
  re-sort. The person presses a key first: the page is left alone.
- `render-guidedsetup-10405.js`: the line stays for another question's answer and for spaces, and goes for a real answer.
- `render-marketplace-10403.js`: See All is at least 4.5:1 in both themes. Its README row is not edited, because two parked
  PRs (#11117, #11210) edit that same one-line row.
- All three were run against main's page as the control: each new check fails there, in both browsers (See All in light only).
- Not from this branch: the #11201 corner check fails in Chromium at 2x on this Mac, with main's page too.
