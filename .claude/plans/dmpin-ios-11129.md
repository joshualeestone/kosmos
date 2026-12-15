# dmpin-ios-11129: the iPhone shows and sets a direct conversation's current decision

Card: kosmos#11129, the direct-conversation half. Renet Tilley holds the card and built the room half (PR #11137, branch
iospins-11129); this branch is stacked on hers and goes in after it. Split agreed with her 12-14 19:54: mine are
BoardLogic.swift, BoardClient.swift and ChatView.swift; ComposerExtras.swift is shared (her `pin` on the long-press
sheet is reused, with a label so a direct chat says its own words); her room files are not touched. The server and the
board's page are Baron's #11128 (kosmos#11115): this follows its routes and words.

## What the server gives (PR #11128)
- GET /api/agent/<name>/thread carries `pinned`: { at, from, by, setAt, excerpt, cut }, or null. The answer's ETag hashes
  the whole body, `pinned` included, so a pin change reaches a phone whose rows did not change.
- POST .../thread/pin { at, from, ifNone?, agentRow? }: 200 { ok, pin, replaced? }; 404 no message at that time; 409 two
  share it, or (ifNone) a newer decision since, with newer: true.
- POST .../thread/unpin { at, from }: 200 { ok, cleared }; 409 newer: true when another decision was pinned meanwhile.
- GET .../thread/pin: { pinned, words } (the whole message), or { pinned, words: null, ambiguous: true }.

## What the phone does, as the board's page does
1. A "Current decision" strip above the conversation: who wrote it ("You", or the agent's shown name), the words cut to one
   line, who pinned it ("pinned by you", "pinned by <name>", or "pinned"), and Unpin. A tap opens it to the whole text;
   when the excerpt may be cut it reads the whole message once per pin, and says "Shortened..." in the board's words
   until it has it or when it cannot. Opening also goes to the message when it is loaded, centred, with the 1.8 s gold
   ring the room uses for a reply's jump.
2. "Pin as the current decision" in a direct message's long-press sheet and its VoiceOver actions, on the rows the board
   offers it on: the person's own message with a time (not from an earlier part), or the agent's with a time that is not a
   question and not Kosmos's own notice in its name (`kosmos: true`, which the server refuses). The person's row is sent
   with from '' and the agent's with the conversation's name; an agent row that answers 404 (kept under an earlier name)
   is asked again by time among the agent's rows (agentRow), never the person's.
3. Unpin names the pin shown; a 409 newer leaves the newer one and says so. After an Unpin the strip says "Unpinned the
   current decision." with Undo for eight seconds; Undo pins the same message again with ifNone, so it never overwrites a
   decision pinned since. A new pin ends a waiting Undo.
4. Words are the board's (web/index.html), checked from the page by the logic suite so the two cannot drift.

## Decisions
- The pin lives in ChatView's own state, taken from each whole or first-page read and the kept copy, not read back off
  `thread`. Several client and sample paths rebuild a Thread without it; this way none can make the strip blink. The four
  BoardLogic helpers that rebuild a Thread still carry it.
- A read that started before a pin, Unpin or Undo was answered does not replace the strip (Renet's roomPinsReadApplies,
  reused: it is a rule about read numbers, not rooms).
- Refusals go on the composer line, as a delete's do, and a later pin that works takes its own line away. Successes are
  announced to VoiceOver only, as a reaction's are.
- The strip is capped at 40% of the chat's height (Renet's Board.roomPinsMaxShare, the board's 40vh) and scrolls past it.
- Rejected: a second sheet slot for the direct pin (Renet asked for one slot with a label); a fixed-height strip (Renet's
  review found it took 40% of the room for one line).

## Weakest premise
The design shots and UI tests run only on the CI hosted Macs (no simulator on the fleet Mac while Josh uses Kosmos), so
the strip's look and the jump to the message are judged there, not here. The logic suite runs here.

## Tests
- ios/LogicTests/main.swift, a kosmos#11129 section: the `pinned` read (and a read without it, and a malformed one), the
  gate, the requests and their bodies, the answers and refusals, the whole-message read, who and pinned-by, the words
  against web/index.html, and the view wiring by source text.
- ios/LogicTests/room/main.swift: Renet's check of the sheet's Pin row, updated to the labelled line, asserting the same.
- DesignShotsUITests, two tests, both launched with KOSMOS_SAMPLE_DMPIN=1 (the only sample that takes pins), light and dark, on CI: the strip, opened, and the Undo line; and testADirectMessageSheetWithPin, the long-press sheet with Pin. A logic check refuses a shot that looks for Pin without that variable.

## Merge order and review decisions

- **Merge order: #11137 (Renet's room half), then #11128 (Baron's server and board), then this branch.** The new logic section reads the board's own words from `web/index.html`, and those words arrive only with #11128. Both are now on main (#11137 merged 2026-12-15 at 7666789fcc, after #11128), and this branch is rebased onto it, so the suite runs against the branch's own page.
- **A Mac without the pin routes** (round 1): the phone talks to Macs of other versions, so Pin is offered only once a fresh read from this Mac has carried a `pinned` key, null included (`Thread.pinKnown`). #11128 sends the key on every read. The kept copy does not count: the Mac at that address may have been updated or rolled back since it was kept.
- **Earlier names stay raw** (round 1 NIT, kept): `dmPinWho` and `dmPinBy` print an earlier name exactly as the Mac kept it, where the board looks up the card's name (`tskAgentName`). The phone has no card list for a name that is no longer an agent. A follow-up can map it through the agents list if Josh wants the board's form.
- **Debug goTo sharing** (round 1 NIT, kept): once the strip has been opened, a later KOSMOS_SAMPLE_GOTO is hidden. This affects Debug sample runs only, and no test combines the two.
- **Strip order for the design review** (round 5 NIT): the phone puts "pinned by ..." above the line of who wrote it and its words. The board puts it after the words. Left for Mona Lisa's design review to call.
- **Round 9 (the whole-branch read after the routes-guard fix):** no BLOCKER. Its WARNING (a read whose pin is turned away still keeps its ETag, so the follow-up read can get 304 and the strip keeps the phone's own pin until the conversation changes) goes to kosmos#11146, the pin-race follow-up, by the 8-round rule. Its NITs are kept: `at` counted in graphemes where the server counts UTF-16 (equal for ISO times), `UIScreen.main` as the first-pass fallback, and a refused Undo left live, as the board leaves it.
- **Design ruling (Mona Lisa, PR #11160, 2026-12-15 02:09):** 8 pt of plain chat background above the strip, after its own card so in dark the gap is the chat's, only when the banner or the diagnostics line is directly above it (not under the search bar, which has its own space). The same change as #11137's room strip. CI's DM sample shows no banner, so no shot shows it; the logic suite checks the order and the condition, and two mutants (the gap inside the card, the search-bar exception dropped) each fail that check.
- **CI's iPhone UI tests on 3308d39066 (run 49495936069):** three SendMovesOnce tests failed in both shards (a settling send moved 4 pt, 363 to 359), plus EndPull, LongPressKeyboard and TableBubble in one shard. The suspect, reasoned and not yet measured: `chatHeight`, the strip's cap, was `@State` on the whole chat, so every change of the chat's height redrew the conversation, and it is the one change here that runs in every chat with no pin shown. It is now a reference box, as Settings' (kosmos#9832). The next CI run is the measurement; if those tests still fail, the next suspect is the FlashRing overlay now on every bubble.
- **Round 11 (opus, whole branch) on the CI red:** no BLOCKER. It matched the measured 4 pt to a better suspect: every bubble carried the FlashRing overlay, a stroke padded 4 pt outside the bubble, even in a chat with no pin. It also found that every sample read set `pinKnown = true`, so every sample long-press sheet gained a Pin row, which fits LongPressKeyboard's failure. Fixed both, so a chat with no pin draws what main draws: the ring exists only while it is on, and only the pin shots' sample (KOSMOS_SAMPLE_DMPIN=1) takes pins. The chat-height box stays. Its cap can lag a height change until the next redraw, and the comment now says so. Its third warning (the first read from an updated Mac redraws once per open) is once per open, not per send, so it is kept. The next CI run is still the measurement.
- **Round 12 (sonnet, whole branch):** BLOCKER: round 11's gate broke testADirectMessageSheetWithPin, which launched without KOSMOS_SAMPLE_DMPIN. Fixed, with a guard on every pin shot. Kept: the ring overlay's empty ZStack on every bubble, because an overlay cannot change its view's frame, it draws nothing while off, and main's room bubble has an always-present overlay of the same shape; a conditional modifier would change the bubble's identity each time it flashes. Also kept: the strip's height in @State, which redraws only while a pin or Undo is shown, and the one redraw per open.
- **Round 13 (opus, whole branch):** no BLOCKER. Its first WARNING: the chat-height and ring comments each named the cause of CI's 4 pt move, which no run has yet told apart. Both claims are deleted from the code; the cause stays unmeasured here until CI's UI jobs run on this head. Its second WARNING (a long decision opened in the strip is drawn uncapped for a frame before the scroll takes over, which can move the list's end marker) affects only chats with a pin; this is past round 8, so it goes to kosmos#11146, the follow-up card.
