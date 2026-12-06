# roomsnext-10064: Android rooms follow-ups, piece 1 of 4

Card: kosmos#10064 (claimed:scorpion). Base: android-shell-8046 at f3c711bf0b (rooms #10091, chat #10089 merged).

## Finished looks like

One function builds every request the app sends to a Mac with its gate session. Rooms, Agents and Chat call it and
keep none of their own. Each request goes out byte for byte as before (same method, URL, headers, body), which the
existing request tests already pin, plus one test that pins the shared builder itself. Gradle green through the queue.

## Split of the card (decided, reversible)

The card holds seven items. One PR at a time per agent, and each piece reviews better alone, so four PRs in a row,
each into android-shell-8046:

1. This one: the shared Mac request builder.
2. A list of not-confirmed posts per room, drawn as pending bubbles (Sending, Not posted, Try again). This replaces
   the single unsure post the room keeps today.
3. The needs-you line and the "working on a reply" line in a room.
4. The tab bar hidden while a room is open (parity with #7847), and a Projects press while a tapped page is still
   loading (needs a page-finished signal).

Rejected: one PR for all seven. Too large to review in one sitting, and items 2 to 4 each change what the room
draws, so a defect in one would hold the others. What would change my mind: Liu Kang asking for one PR.
Weakest part: item 4's two halves are unrelated and may split again.

## Piece 1 design

- `Board.macRequest(mac, method, path, cookie, body = null, accept = "application/json"): BoardRequest?` in
  BoardLogic.kt (body before accept: Rooms passes the post's body by position), beside macCookieName and
  isCookieToken. null when the cookie is not a cookie token. Headers in this order: Accept, Sec-Fetch-Site
  same-origin, Cookie. `Agents.fetchSiteHeader` stays the name for the header.
- Rooms: `macRequest` removed; its callers call `Board.macRequest`.
- Agents: `macRequest(mac, path, cookie, accept)` removed; status and avatar call `Board.macRequest(mac, "GET", path,
  cookie, accept)`.
- Chat: `macHeaders(cookie, json)` adds Content-Type for a JSON body, and its callers add If-None-Match and a 60 s
  timeout, so Chat needs the headers, not a whole request. Checked: BoardHttp.send sets Content-Type itself whenever
  a body is sent, so Chat's own copy changes nothing on the wire, but Chat's tests may pin the map. So the shared
  piece is two functions: `Board.macHeaders(cookie, json = false, accept = "application/json")` (the three
  headers, plus Content-Type when json), and `Board.macRequest` built on it. Chat's macHeaders becomes a call to
  Board.macHeaders, maps unchanged.
- ChatLogic.kt is Sub-Zero's file. He agreed (m8452), on condition that ChatLogicTest's header asserts pass unchanged:
  none was edited, and all 31 passed in the first build.

## Tests

- A new BoardLogic test: the three headers for a token cookie, null for a missing or malformed cookie, the method
  and body passed through, every trailing slash on the Mac trimmed, as before.
- The existing Rooms, Agents and Chat request tests run unchanged: they pin each request's headers already.

## Not in this piece

Everything in items 2 to 4 above.
