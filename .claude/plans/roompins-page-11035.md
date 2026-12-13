# kosmos#11035 slice 2: the room page's pinned posts

## Finished looks like
A room with pins shows them as a strip above the thread, oldest first, five at most, after any number of newer posts;
Unpin takes one away; a room post's message menu offers Pin to the top; a room with no pins paints exactly as today.
Served, with a design review of the strip (desktop and phone, light and dark).

## Shape (page), decided
- **Above the thread, outside it** (#pj-pins before the earlier-pages line), so the window's paging, the reader's place
  and the archive view never move or drop a pin. Painted from every read loadRoom makes (search and window), so a pin
  shows however far back its post is.
- **One line per pin:** the kind word, who posted (You for the person), the post's first line (ellipsis), who pinned it,
  Unpin. Not the whole post: five multi-line pins would push the room off a phone.
- **Pin from the page: the message menu ("Pin to the top"),** for room posts only (rows with reactions), never in a DM.
  It pins as kind `status`, so it replaces the room's status pin, as the card's decision says. Kinds other than status
  are for the CLI (`post --pin <kind>`), where tools name their state.
- **No jump from the strip:** the jump finds only rows loaded in the window, and a pinned post is often hundreds back.
- Rejected: a pin button on every row's hover bar (seven controls already; the menu is where message actions went in
  #7614).

## Weakest premise
Pinning from the page always uses `status`. A person who pins twice replaces the first. If people want several of their
own pins, the menu can ask for a word; the stored shape does not change.

## Waits on slice 1 (Ice Cream Kitty, roompins-11035)
web.api-routes-3957 (the two pin routes), the browser check under docs/browser-checks/, and design shots need the server
to return `pinned`. Rebase onto slice 1, add the browser check, shoot, then PR. Not pushed until then: the pre-push
browser-check gate refuses a web change without its check, and a skip trailer would be false.
