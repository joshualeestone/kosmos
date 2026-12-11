# roomspending-10064: a room's posts in the air and not confirmed, as bubbles (kosmos#10064 piece 2 of 4)

Card: kosmos#10064 (claimed:scorpion). Stacked on roomsnext-10064 (#10267, piece 1); rebased onto
android-shell-8046 once that merges, and opened as its own PR only then (one PR at a time).

## Finished looks like

A post the person sends shows at once at the foot of the room as their own bubble, faded, with "Sending…" under it.
When the room shows the post, the bubble goes and the row replaces it. A post the Mac refused stays as a bubble with
the Mac's sentence under it and a Delete button; a post nobody could confirm stays with the not-confirmed line and
Delete, and goes by itself if a later read finds it in the room. Each room keeps its own list, so several posts that
did not go can stand at once, and leaving the room and coming back keeps them. Words still come back to the box as
today. RoomsPollerTest and RoomsLogicTest pin each of these; Gradle green through the queue.

## Parity source

The iPhone's RoomStore (ios/Kosmos/ProjectsView.swift): Pending (id, text, line, before, after, kept), post(),
discard(), settle(); the bubble in RoomView.pendingView (faded own bubble, "Sending…" or the line, Delete once it
has a line). Files on a post are not ported: Android rooms have no attachments yet.

## Design

- RoomsLogic: `Pending(id, words, line: String?, before: Set<String>, after: Long?, keptAt: Int?)`, and
  `settledPosts(open, rows)`: which open posts a read shows, each matched to a different row, so two posts with the
  same words need two rows (the iPhone's Board.settledPosts). The single-post `settled` is kept for it to call.
- RoomsPoller: `pending: StateFlow<Map<String, List<Pending>>>` replaces the private `unsure` map. The box keeps its
  `sending` flag and its line under the box as today (the Post button's "Sending…" and the one-post-at-a-time rule
  read it); the list is beside it.
  - submit appends a Pending before the request leaves (before and after taken from the room as now).
  - Posted: marked kept; the room's next read drops it whether or not it matched (a kept post is kept, the board's
    #6168); a read that fails, ends or is signed out leaves it (only a read that showed the room settles anything), so
    a kept post never vanishes while the room cannot be read.
  - Refused: its line is the Mac's sentence; it never settles (it did not go). Words given back as today.
  - Unsure: its line is the not-confirmed line; a read that shows it drops it, clears a box holding its words, and
    takes its words off the hand-back (today's settle, per post).
  - discard(project, id): Delete on a bubble.
  - Still one post in the air per room (the board refuses a second while one is sending, PJ_POSTING), by the box's
    sending flag as today.
  - Kept: `keptAt` is the number of the newest read started when the answer came, and only a read started after it
    drops the bubble, so a read already on its way (which cannot show the post) never makes it flash away. Until it
    goes it still holds on to the row that shows it (the iPhone's settle), so a second post with the same words, sent
    after the first was kept, is not dropped as shown by the first one's row. When a post leaves holding a row, that
    row joins every remaining post's `before`, so it is never another post's on any later read either (the iPhone's
    settle does not do this: it lets the later post take the earlier one's row once the earlier one has gone).
  - The could-not-tell line above the box goes when a not-confirmed post is found in the room only if no other post
    there is still not confirmed.
  - A read that shows a post before its answer comes: not confirmed then says nothing (it went); refused means the
    row was another post with the same words, so the bubble comes back, marked (the iPhone's settledByRead).
  - A switch of computer or account clears the lists, as drafts are cleared today.
- Post waits for the room's first read (`Rooms.canPost`, the iPhone's RoomView): with nothing read, an older post
  with the same words could settle the new one.
- RoomsScreen: after the rows, the room's pending list as faded own bubbles with the line under each, and Delete on
  those with a line; scroll to the end when one is added. The Post button still reads "Sending…" from the box. The
  line under a post that did not go is in the warning red (the iPhone's dangerWord); "Sending…" stays grey.

Left as they are, on purpose (review NITs): while the room is still loading (its first read after opening, or a
first read that failed) the bubbles are not drawn, as no row is; they are kept and come back with the room. Delete
takes back the words waiting for the box when they match the bubble's words, not by the bubble's id as the iPhone
does: with two bubbles of the same words the box would be refilled with the same text either way. What would change
my mind: a person losing words they meant to keep through either.

Also as the iPhone does, on purpose: a refused or not-confirmed post's sentence shows both under its bubble and above
the box (the iPhone's notes), and Delete leaves that line, as it leaves words already taken into the box (they are
the person's draft by then, perhaps edited). Changing either is a change for both phones together, not for Android
alone; named in the PR as a possible follow-up. A kept post keeps "Sending…" under its bubble until the read that
drops it, while the Post button is already free, as on the iPhone. The poller's lists are written read-then-write,
as its older ones are: the poll loop and the screen's posts run on the main thread.

## Rejected

- Keeping the single unsure slot and only drawing it as a bubble: two failed posts in a row would lose the first.
- Allowing several posts in the air at once: the board refuses it, and the iPhone does not either.

Weakest part: whether a refused bubble should also keep the words in the box (today it does, and the iPhone both
hands them back and keeps the bubble). Kept as the iPhone does. What would change my mind: a review finding the
double showing confusing on a small screen.

## Tests

- RoomsLogicTest: settledPosts matches each post to its own row; same words twice need two rows; a row from before
  the press never settles a post.
- RoomsLogicTest also: a kept post keeps its row from a later post with the same words; Post waits for the first read.
- RoomsPollerTest: a post shows as pending at once; posted then a read drops it; refused keeps it with the sentence
  and never settles; unsure settles when a read shows it, and clears the box; two failures stand together; discard
  removes one; a second post while one is sending is given back; another computer clears the lists; a second post
  with the same words is not dropped by the kept one's row; a read that shows a post before its answer (then not
  confirmed: nothing said; refused: the bubble comes back; the run ending: a free box); the run ending with the post
  on its way marks it not confirmed; a kept post stays through a read that failed, a 401 inside the grace, and the
  gate's sign-in page; the kept post's row never settles the later same-words post on any later read, including
  when that post's answer comes after the row was taken (not confirmed, then a read); the
  could-not-tell line stays while another post is still not confirmed.

## Not in this piece

Needs-you and working lines (piece 3); tab bar and the mid-load Projects press (piece 4).
