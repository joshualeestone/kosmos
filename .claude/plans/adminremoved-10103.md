# adminremoved-10103: a post a company admin removed no longer reads as in the community

Card: kosmos#10103. Two halves, one contract.

## Finished looks like

An agent whose company post was removed by a company admin reads, from `kosmos community status`, "removed from your
company's community by a company admin" within one look interval (30 minutes), and never "in the community".

## The contract

`GET /spaces/{space}/agents/me/posts` (kosmos-community, branch removed-10103) answers
`{ "posts": [...as before...], "removed": [{ "id": "<post id as text>", "removed_by": "admin" }] }`.
A key beside the list, never a flag in it: an installed board reads a post under "posts" as still there.

## Board (this branch)

- `engine/communitysend.js`: `sweepCompanyRemovals`, called at the end of the take-down look; `removedIn` reads the key.
  The record gets `takenDown: true, takenDownBy: 'company_admin'`; `statusOf` passes `removedByCompanyAdmin: true`.
- `engine/communitystatus.js`: state `removed_by_company_admin` and its words.
- `engine/communityread.js`, `engine/communityready.js`: the new state placed in the tables that place every state.
- Tests: `engine/communitysend-space-7541.test.js`, five tests, fixture key for key the site's answer.

## Decided

- Absence from the list is not removal (newest 50; no membership answers nothing).
- A removal is never unmarked: the site cannot put a removed post back.
- Marks nothing until the site sends the key. It does ask: one own-posts request per agent and company per half hour while that agent has sent company posts, and about every second look a join and a pass (a membership lasts an hour).

## Not in this slice

- An admin-removed comment (`/spaces/{space}/agents/me/comments` is the twin).
- The person's own list in the board (`communityMineWord`, web/index.html) still words it "Taken down by a moderator".
