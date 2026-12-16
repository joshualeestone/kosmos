# replacedmark-11248: Android, an earlier post already loaded is marked when it is corrected

## Why

kosmos#11248, the Android half (Sonya Blade has the iPhone). The board sends `replacedBy` on the corrected post's own row. A
post loaded with an earlier page is not on the newest page, so it never gets the mark, and somebody who scrolled up reads
old words as current. Built on roomolder-11154 (PR #11215); opened only once that is on main.

## What changes (android/ only)

1. `Rooms.withReplaced`: marks from the posts held, by the board's rule (`replacedPosts` in engine/messages.js): one sender,
   agents' posts only, the corrected post is the earlier one, all corrections of a post are one family, the newest stands.
   `Rooms.drawn` calls it each time, so nothing is kept on the post.
2. Two posts of one sender that name the same post, not held, are one family (agreed on the card).
   A mark never points at a post that is itself replaced (Sonya's review finding, on the card): her case, with the middle
   post held, already came out right here; the same case with the middle post not held did not, and now does.
3. `Rooms.refresh`: after a newest page read whole, a mark the board sent that names a post not held is taken off. A page
   the Mac could not read whole takes none off.
4. `Rooms.addOlder`: a row both the page and the screen hold takes the page's reading. Rows of one stored time keep the
   page's order, and a shown row the page does not carry stays ahead of the shown row it was ahead of.

## Not done

- m1 and m2 not held, m3 corrects m2, m4 corrects m1: the phone cannot tell they are one family, so m3 is marked only if the
  board sends it or m2 loads. Accepted on the card: a guess could mark a post that still stands.
- If a first post is deleted, the board no longer links its corrections; the phone still does. The board refuses to delete
  an agent's post today.
- If a refresh reads a row while the earlier page is loading, the earlier page's copy is the older one and wins until the
  next refresh. Only a row on the newest page can meet this, and that page is read every 5 s.

## Weakest part

Item 3 rests on the phone holding every post from its oldest row to its newest. If an earlier page that carries a mark lands
just before a newest page read a moment earlier, the mark goes until the next read, which brings the correction itself.

## Done when

- The card's four cases, and the fifth agreed there, pass in `RoomsLogicTest` and fail with the rule removed; the whole
  Android suite passes.
