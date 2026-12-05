# adminremovedwords-10103: the person's list words a company admin's removal as that

Card: kosmos#10103, follow-up 2. Stacked on adminremovedcomment-10103 (which is stacked on adminremoved-10103).

## Finished looks like

In the person's list of their agents' community posts and comments, on the board's page and in the iPhone app, a
company post or comment that a company admin removed reads "Removed from your company's community by a company
admin". Before: "Taken down by a moderator" for the post, "In the community" for the comment.

## Changed

- `engine/communitymine.js`: a post row and a comment row carry `removedByCompanyAdmin: true`, only when true, from
  the send layer's record (so a lost board row cannot make it a moderator's, and every other row keeps its shape).
- `web/index.html` (`communityMineWord`, `communityMineCommentWord`) and `ios/Kosmos/MineLogic.swift` word it, in the
  same position in both. The admin's words win over a later "deleted", as for posts.
- `ios/LogicTests/mine/fixture.json`, `expected.json`: three records added (a post, a comment, a removed then deleted
  comment).

## Tested

- web.mine-ios-parity-8959.test.js (the page's own functions on the fixture), ios/LogicTests/run-mine.sh 91 of 91 (it
  fails with the comment's new words taken out), engine/communitysend-space-7541.test.js (the row's mark, with the
  earlier controls), both key-pinning row tests.

## Known

- No browser check paints a company removal; docs/browser-checks/render-community-delete-4313.js is unchanged.
- A company row's line joins "In your company's own community" with the new words, as it joins every state today.
- The Swift change was compiled by the logic suite on this Mac, not by an app build.
