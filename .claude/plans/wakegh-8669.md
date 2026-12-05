# wakegh-8669: a PR or branch wake says which GitHub connection it reads (the gh tool)

Card: kosmos#8669 (task wakes). Follow-up to Baron Draxum's 0.8.10 review comment on the card (2026-11-18).

## What is wrong (measured on origin/main 510db95605, 2026-12-04)

- `engine/taskwake.js` `prepare()`: with no gh on the computer, a `--pr` or `--branch` wake is refused with
  "... Connect it under Connections, then set the wake again".
- `wakeGh()` in server.js reads GitHub only through the gh tool.
- The GitHub door under Connections has two roads (web/index.html `svcDoorLiveHtml`, `paint`):
  - **gh missing:** an install link for gh, and "Connect without installing anything" (Kosmos's own device sign-in,
    engine/githubdevice.js). That second road is the one the wake never reads, so a person who presses it is refused
    again in the same words. This is Baron's finding.
  - **gh present:** Connect runs `gh auth login --web` (engine/github.js `loginArgs`), which signs in exactly the gh the
    wake reads. So "(Connections)" in the signed-out problem was right, and must stay.
- `probe()`: with gh gone after a wake was set, the task row says "GitHub is not connected with the gh tool on this
  computer", which also points at Connections without saying which road.

The card's other open item (a `--file` wake refusing a file that does not exist yet) is already fixed on main by
#9659 (aa50588cee); not touched here.

## Decided

Three sentences, as constants beside `CANNOT_WATCH`:
- `NO_GH` (refusal when setting a wake, gh missing): install gh (Connections has the link), press Connect there, set the
  wake again; the no-install connection does not reach gh, so it does not count.
- `NO_GH_NOW` (task row, gh gone after the wake was set): install gh (Connections has the link) and press Connect.
  No "set the wake again": the wake is already set and its next check reads gh once it is there.
- `GH_SIGNED_OUT` (gh present, signed out): sign it in with Connect under Connections, GitHub, or gh auth login.

Rejected:
- **Reading Kosmos's own GitHub sign-in (the slice-1 deferral).** On a clean Mac there is no gh at all, so this needs
  a GitHub client of the wake's own (two API reads with a bearer token). Bigger than this follow-up; if wanted it is
  its own card.
- **Handing gh the Kosmos-held token as GH_TOKEN.** GH_TOKEN overrides gh's own sign-in, so on a computer where gh is
  signed in to another account the wake would silently start reading as a different identity.
- **Naming only `gh auth login` (iteration 1 of this branch).** Wrong for the gh-present case: Connect under
  Connections is the gh road there and needs no terminal.

Weakest part: the sentences name the page's button ("Connect") and its install link; if the GitHub door's wording
changes, these go stale with nothing to catch it. What would change my mind: a guard that reads both, or the door
offering one road only.

## Tests

- engine/taskwake-8669.test.js: all three sentences pinned word for word; the branch wake gets the same refusal as
  the PR wake.
- server.task-wake-8669.test.js: the board route's refusal names gh and where to install it.
- Control: with main's engine/taskwake.js the new assertions fail (2 of 17 in the engine file).

## Not in this branch

The card's done-when (a PR-merge wake measured on a real board). Planned: set a wake on this PR from the Mortals
board once it is open, and record when it fires against the merge time.
