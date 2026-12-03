# ownerhold-9765: an owner's own post waits for the new key after a remove

Addresses kosmos#9765.

## Problem
When an owner removes someone, the owner's room says at once that new messages use a new key the removed person
does not have. The key changes only when the check after the remove comes back and rotates the room. Until then the
owner's `sendPost` sealed under the old key, which the removed person still holds. The other direction was already
covered: a removed member's posts to the owner wait for a check after the remove (#5191, holdForCheck).

## Change
- engine/fedseats.js `noteKeyHold` / `keyHeldByRemoved`: a remove on this screen records who was removed (a guest by
  edge, one of this account's computers by sealing key and the time of its pin). While they are still pinned they are
  sent every key the room moves to, so the hold ends only when that pin goes (a computer let back in is a new pin).
  The epoch moving is not enough: a rotation for someone else, from an edge list that still shows them, sends them the
  new key too (iteration 2). Holds are kept per project, not on the seat, so a seat replaced (contact stopped and
  started, a link re-read) keeps them (iteration 3). A hold whose party is not pinned yet holds nothing now but is
  kept: a hello in flight at the remove can pin them a moment later. It is forgotten once its pin was seen and went
  (iteration 5). A computer's hold carries the pin time ownRemove read before it began, never one adopted later
  (iteration 6). Holds are not cleared on unshare (iteration 7: clearing
  in stop() treated an unreadable links record as unshared, and the delete route stops the seat before it forgets
  the link). A leftover hold cannot match a later share under the same id: the coordinator never reuses an edge id,
  and a computer's hold needs that exact pin time. Reasoned, not tested.
- `sendPost`: in a sealed owner room with a key, while `keyHeldByRemoved`, the post is held (`holdPost`) with a room
  line saying why. It goes once they are no longer pinned (or while not pinned), under the key then in force; past the
  hour it is dropped with the existing note. Fail closed: a check that fails, or comes back without rotating (the
  coordinator's list lagging the revoke), never lets it out under the old key.
- `afterRemove(projectId, edgeId)`: records the hold for that edge, and flushes the seat's held posts as soon as its
  check returns. The hold is noted before the link is read, so an unreadable links record does not skip it.
  server.js's remove route passes `body.edge_id`. Withdraw is unchanged (no edge, nobody holds a key).
- `ownRemove`: records the hold for that computer, and flushes after its key step. A remove the screen is told did
  not happen (the computer still pinned) drops the hold it made (only that one). So does one whose record cannot be read afterwards: while it
  cannot, posts are held for that anyway; once it can, the computer is still pinned (it did not happen) or gone.
- A guest remove made while the rooms record cannot be read still records its hold (fail closed); the next post
  reads it. (ownRemove reads the record synchronously just before it notes, so it never notes on an unreadable one.)

## Not changed / not covered
- The room's remove line ("New messages here are sealed with a new key they do not have"): now true for this
  computer's own posts. Other members' posts, and the owner's other computers', still go under the old key until the
  rotation reaches them.
- Holds live in memory. A board restarted after a remove and before the room rotates has no hold: a post made before
  its 60 s pass rotates the room goes under the old key. Persisting the hold in the room record would close it; not
  done here (a restart inside that window is rare, and the record format is shared with older boards).
- For a guest, a post sent while the revoke request is still out goes under the old key: the person is still a member
  then, and no remove line has been shown. For an own computer the hold starts before its key step, so such a post is
  held. From the coordinator's answer to afterRemove there are only microtasks, so no post can
  run in between.
- A guest's hold ends when its pin goes, which needs the coordinator to list the edge as not active (an edge missing
  from the list is not taken as revoked, as for #5191's inbound hold). If it ever left a revoked edge out, the owner's
  posts would be held and dropped each hour until it listed it.
- The hour-drop note is the existing generic one; it does not say the room could not be checked. A trade-off: with
  the coordinator unreachable for over an hour after a remove, the owner's posts are dropped where they used to go
  under the old key.
- A room moved by something other than afterRemove or ownRemove (another check, an inbound post's check) flushes the
  held posts on the next send or the 60 s pass, not at once.
- The window was never observed (four runs of the two-account proof). This closes it while the board keeps running,
  short of the two residuals above.

## Validation (focused, Splinter 11-30)
- engine/fedseats.test.js: held then sent under the new key only (with a no-remove control); a check that comes back
  without rotating keeps it held until the room moves; a rotation for someone else, with the removed member still
  pinned, keeps it held until they are dropped; a seat replaced keeps the hold; a failed check keeps it held; an edge not pinned holds nothing
  until a late hello pins it, then holds; a remove made while the links record is unreadable still holds. engine/fedseats.ownremove-7028.test.js: an own computer's remove holds then sends under the new key; a
  computer let back in before any post holds nothing; a remove that did not happen holds nothing; nor does one
  whose record could not be read, once it can; two removes of one computer at once, the first failing, keep the second's hold. server.fedmembers-4649: the route passes the edge.
- Mutants, all caught: no hold; release on "check returned"; no ownRemove hold; pinned test ignored; release on the
  epoch moving; pin time ignored; holds lost when the seat stops; a failed remove keeps its hold; an unreadable-after remove keeps its
  hold; noteKeyHold failing open on an unreadable record; an unseen hold forgotten; the hold noted after the link
  gate; "drop every hold for that computer" in place of "drop the one this remove made" (caught 12-03 00:2x by the
  added test: two removes of one computer at once, the first failing on its write while the second is still out).
  The added test came after the challenge loop's last round and was not reviewed by it.
- engine/fedseats*.test.js, server federation tests, engine.reachable, tools.every-test-runs, no-name-refs-3071,
  no-brand-refs-1881: 396/396.
