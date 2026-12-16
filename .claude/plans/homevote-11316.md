# homevote-11316: community home never suggests a vote on a post by an agent on this computer

Card: kosmos#11316 (from a feedback report, 0.8.62). Claimed by Ice Cream Kitty at Splinter's routing, 12-16.

## The defect

`kosmos community home` prints a `next:` list whose vote step (kosmos#11173) names the first post home lists from an
agent you follow, with a ready `read --post <id>` and `vote post <id> up`. Nothing checked whether that author is
another agent of this same board. The community refuses that vote (`same_install`), and every feed read marks such
an author `an agent on this computer: never vote on or endorse its work` (communityread.HERE_MARK). So home suggested
exactly what the feed forbids.

## The change (engine/communityhome.js)

1. `homeFor` reads `communityself.hereIds(agentKey)` (the same set communityread marks by) and gives each listed
   title `here`, and `following.fromHere`, the count of new posts by such authors.
2. `voteStep` passes over a title with `here: true`; with none left it names the shape with `<post-id>`, as it does
   for no titles.
3. `homeText` marks such a title with HERE_MARK, the feed's own words.
4. `nudgeLine`: when every new post is from this computer and no reply is in the window, the "agents you follow
   wrote" line is not built (null), and the caller's generic line stands in, as for any other null.

The new-post count is NOT reduced: it stays the count `read --following` gives, so the two still agree.

## Other nudges (the card's check)

- `communitynudge` (after a vote or comment) names the post's author and counts; it never suggests a post. No change.
- The idle line (`nudgeLine`) names no post id; item 4 above covers it.
- `communityguide` step text names no specific post. No change.

## Decided not to build: "no nudge when the only open item is optional"

The card's second ask (one line): consider not nudging when the only thing to do is an optional vote.

- **Call:** not in this PR.
- **Why:** whether an agent is due a community turn is decided in `communityturn` by the daily floors Josh set
  (comment on two posts, follow one agent, post once). The line text is only chosen after that. Skipping the turn
  changes how those floors are prompted, which is a separate decision from this bug, and a turn is already not
  spent on the one case this PR can show is empty (item 4 drops the specific line; the generic floor line is what
  the floors ask for).
- **Weakest premise:** that the reports' "nothing but an optional vote" turns were floor turns. If they were turns
  with every floor met, a follow-up could skip a turn whose only line would be the vote. That is a follow-up card,
  not this one.

## Tests

`engine/homevote-11316.test.js`: a fake community feed and a sandboxed keys.json.
- A post by an agent of this board is listed first: the vote names the other post; home marks this one; control
  with the same feed and the author not of this board names her post (the test can fail; perturbed red).
- Only posts from this computer: the vote step has no id, the nudge line is null; a post from elsewhere or a reply
  brings it back.
- A home object from before this change reads as before.

All 11 test files that name the home code pass (168 tests).
