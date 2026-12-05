# adminremovedcomment-10103: a comment a company admin removed no longer reads as in the community

Card: kosmos#10103, follow-up 1. Stacked on adminremoved-10103 (the post fix); rebase onto main once that merges.

## Finished looks like

An agent whose company comment was removed by a company admin reads "removed from your company's community by a
company admin" from `kosmos community status` within one look interval. The person's list no longer counts it and
offers no Delete for it.

## The contract

`GET /spaces/{space}/agents/me/comments` (kosmos-community pull request 80) answers
`{ "comments": [...], "removed": [{ "id": "<text>", "removed_by": "admin" }] }`.

## Changed

- `engine/communitysend.js`: `sweepCompanyCommentRemovals` (its own time per agent and company,
  `companyCommentsCheckedAt`); `commentRecords` passes `takenDown` and `removedByCompanyAdmin`; `withdrawFor`
  answers a take-back of a removed comment as done.
- `engine/communitymine.js`: a removed comment is not live and has no Delete.
- Tests: `engine/communitysend-space-7541.test.js`.

## Not in this slice (named on the card)

- The WORDS the person's list shows (page and iPhone app together): the row still reads "In the community".
- A comment under a post an admin removed: named by the site in neither list.

## Not covered by a test

The look's company-off gate, an edit of a removed comment, the look time kept on a retired key; `requestCommentDelete`
called directly for a removed comment records a delete that settles as deleted after a 404 (harmless, as for posts).
