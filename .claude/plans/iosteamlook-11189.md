# iosteamlook-11189: a team added from the iPhone names its team on the project it makes (kosmos#11189)

Started by Mona Lisa (2 commits, review 1), handed to PigeonPete 2026-12-18 07:36 CST. Rebased onto main at 0abaaa3ca0.

## Problem

With #11188 the Mac page sends `fromTeam: <team key>` when it makes a team's project, and the board gives that project
the team's icon and colour. The iPhone's team step makes the project with only a name and a description, so a team
added from the phone leaves its project plain (its agents still get the badge, since member details pass through whole).

## Change

- `NewProject.Draft` gains `fromTeam: String?` (nil by default). `NewProject.body` sends it only when set and non-empty.
- `NewTeam.projectDraft(_:name:)` builds a team's project draft: its goal, and the team's key.
- The key is sent only when it fits the board's own team-key pattern (#11188's `TEAM_KEY`, no leading `-`). A board with
  #11188 refuses the whole project for a key that does not fit that pattern (`cleanFromTeam`; a well-formed key it
  does not know is stored with no look), so a key the phone's looser `isKey` accepts must not cost the person the team. Keys come from the board's catalogue, so this should never trigger.
- `NewAgentView`'s create step uses `NewTeam.projectDraft` instead of building the draft itself, so the screen and its
  test draft the project the same way.
- LogicTests: a team's project carries the key; an ordinary project sends only name and description; the screen's
  draft has the goal and the key of the team being made.

## Older boards

The board's `POST /api/projects` reads named fields only (name, folder, agents, description, done, testOnly, parent,
federation_ref), so a board before #11188 ignores `fromTeam` and makes the project as before. Read in server.js on main,
not run against an older board.

## Weakest point

Nothing here draws anything: the icon and colour appear only on a board with #11188. Until #11188 is on main and
served, a team added from the phone still shows a plain project, and the card's "done when" (seen on the Mac page)
waits for that. The logic test proves the key is sent, not that the board stores it.

## Not in this card

Drawing the team's icon or badge inside the phone app (#11194 does the team list), and Android (no team create there).
