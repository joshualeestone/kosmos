# wakegh-8669: a PR or branch wake's refusal names the gh tool, never Connections

Card: kosmos#8669 (task wakes). Follow-up to Baron Draxum's 0.8.10 review comment on the card (2026-11-18).

## What is wrong (measured on origin/main 510db95605, 2026-12-04)

- `engine/taskwake.js` `prepare()`: with no gh on the computer, a `--pr` or `--branch` wake is refused with
  "... Connect it under Connections, then set the wake again".
- `ghFailure()`: when gh answers signed out, the problem stored on the task says "GitHub is not signed in on this
  computer (Connections)".
- But `wakeGh()` in server.js reads GitHub only through the gh tool. A GitHub connection made under Connections
  through Kosmos's own sign-in (engine/githubdevice.js) is a different road that the wake never reads. A person who
  does what the sentence says is refused again, in the same words.

The card's other open item (a `--file` wake refusing a file that does not exist yet) is already fixed on main by
#9659 (aa50588cee); not touched here.

## Decided

Change the two sentences so they name gh and `gh auth login`, and say that a Connections connection does not count
for a wake. The sentences live in two constants (`NO_GH`, `GH_SIGNED_OUT`) beside `CANNOT_WATCH`.

Rejected:
- **Reading Kosmos's own GitHub sign-in (the slice-1 deferral).** On a clean Mac there is no gh at all, so this needs
  a GitHub client of the wake's own (two API reads with a bearer token). Bigger than this follow-up; if wanted it is
  its own card.
- **Handing gh the Kosmos-held token as GH_TOKEN.** GH_TOKEN overrides gh's own sign-in, so on a computer where gh is
  signed in to another account the wake would silently start reading as a different identity.

Weakest part: the sentence still offers no route for a person without a terminal habit; `gh auth login` is a terminal
command. Agents set most wakes, so that is accepted for now. What would change my mind: a report from a person who
set a wake from the page and could not follow it.

## Tests

- engine/taskwake-8669.test.js: no-gh refusal names gh and gh auth login, never "under Connections"/"Connect it";
  the branch wake gets the same sentence; the signed-out problem is pinned word for word.
- server.task-wake-8669.test.js: the board route's refusal names gh, never "under Connections".
- Control: with main's engine/taskwake.js the new assertions fail (2 of 17 in the engine file).

## Not in this branch

The card's done-when (a PR-merge wake measured on a real board). Planned: set a wake on this PR from the Mortals
board once it is open, and record when it fires against the merge time.
