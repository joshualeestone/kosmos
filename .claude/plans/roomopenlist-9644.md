# roomopenlist-9644: count a room drawn by the new list apart from one drawn by the lazy list (kosmos#9644 slice 2, engine half)

## Why
Slice 1 (PR #9983) moves project rooms onto the new UIKit list, switch on by default. The board's room open count
(engine/chatopens.js, `room` block, POST /api/phone/room-open, merged with the counting step) cannot say which list drew a
showing, so after slice 1 a build's room count mixes both lists. Deferred in slice 1's review ledger as R4 WARNING.

## Done when
- POST /api/phone/room-open-uikit counts a showing in its build's `roomuikit` block, with the same four numbers and the same
  refusals (malformed body, bad JSON, an agent's token) as the other three paths.
- `room` stays the lazy list's rooms; chat blocks are untouched; a body field cannot pick the block.
- A malformed `roomuikit` block in the file is dropped, not the build.
- The phone half (RoomView sends to room-open-uikit when uikitShowing) rides slice 1's rebase over #9981, since that branch
  is re-reviewed and re-pushed anyway and no iOS run may start before build 84 is cut.

## Call
A new route, not a field: the chat's #8221 rule. A board older than the route answers 404, so a showing is lost there,
never counted as a lazy room. Rejected: a `list` field in the body (an older board ignores it and counts the showing as a
lazy room, which is the mix this removes); a lookup table for the routes in server.js (server.ios-routes-6838.test.js
reads routes by their literal `pathname === '...'` form).

## Weakest premise
That losing new-list room showings on boards that have not updated yet is better than counting them as lazy. Boards update
within a day of a promote, and the chat made the same trade.

## Tests
server.chatopens-7420.test.js: new slice 2 test. Control: with the route taken out of server.js the test fails (200
expected, got 404); restored, 10 of 10 pass.
