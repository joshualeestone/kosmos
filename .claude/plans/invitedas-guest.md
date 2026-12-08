# invitedas-guest: the owner's room names a guest by the owner's own label

Found on Splinter's guest walk (2026-12-08, the invited person's side, end to end), on two throwaway boards from the
served 0.8.52 tarball signed in to two Kosmos+ test accounts.

## What the walk showed
The owner invited "Guest walk tester" (a person, bound to an email). The guest joined and posted. The owner's room said
"Guest walk tester joined." and Members listed "Guest walk tester", but the post itself read
"someone who joined" (EXTERNAL), with the disc "S". A guest who never set a name in Kosmos posts as the joining side's
fallback, and a first-time guest usually has not.

## Why
#4649 slice 3 (#5266) made the room route add `invited_as` (the owner's own label for the account that posted, matched
on this board from the relay's stamp) to an outside post. Nothing on the page reads it: pjRoomRow draws `m.from` only.

## Change (web/index.html only)
- pjRoomRow, external branch: the owner's label stands in for the fallback ('someone who joined', or no name), and sits
  beside a name the sender gave ("Dana Ruiz  EXTERNAL  invited as Scout"). Escaped. Not repeated when equal to the name.
  Absent, blank or non-string invited_as: the row is unchanged.
- .msg-ext-as: small, secondary label colour.
- web.invitedas-guestwalk.test.js: 4 tests on the page's own script (whole-script harness, as noticelines-7189).

## Not changed
- The server, which already sends invited_as. The guest's own board (it has no labels; it still shows the owner as the
  owner's own name or "the project owner").
- No ios/ change (the phone does not read invited_as either; a separate card if wanted).

## Review round 1 (sonnet)
- [WARNING] the Block dialog still named "someone who joined" while the row named the label --> FIXED: one helper,
  xWho(m, fallback), used by pjRoomRow and xBlockAsk.
- The Report MAIL deliberately keeps the sender's own name, line for line the phone's reportBody: the invite sheet
  promises the label is "Only you see it", and the mail goes to support. Pinned by a test.
- [NIT] fallback string shared with server.js as a magic string --> named X_JOINED_FALLBACK with a comment naming
  server.js. [NIT] disc assertion tightened to "G". [NIT] aria-labels and a non-string or blank from now tested.

## Review round 2 (opus): no blocker; 3 warnings
- [WARNING] the block toast preferred the route's name (the sender's claim) --> FIXED: the dialog's name first.
- [WARNING] room search matched m.from, not what the row shows --> FIXED: an outside row matches xWho's name and the
  label; tested.
- [WARNING] Settings' blocked list stores row.from (server.js roomBlock, bm.block(row.member, row.from)), so an
  unnamed guest is listed as "someone who joined" --> NOT CHANGED HERE: server.js, filed as a follow-up card.
- [NIT] agent-facing room text (server.js) keeps the sender's own name: deliberate, the label is the owner's private
  note and agents read the claim. [NIT] test helper renamed pageFns.

## Review round 3 (sonnet)
- [WARNING] copying an outside message (msgCopyText reads it from the DOM) would carry "invited as <label>" into the
  paste, the owner's private label included --> FIXED: .msg-ext-as is in the removal list; a test pins it (mutant: red).
- [NIT] the block toast line is not exercised by a test (an async route answer); left, stated here.

## Review round 4 (opus): no blocker
- [WARNING] a label standing in for the fallback looked exactly like a name an outsider typed ("Dana" labelled vs an
  unlabelled account calling itself "Dana") --> FIXED: whenever there is a label the row says so: "your label" where
  the label is the name, "invited as <label>" beside a typed name (also when equal), and for an agent's post "on the
  Kosmos you invited as <label>". Mutant (no mark on a stand-in): 3 of 9 red.
- [NIT] search did not find the line the row shows --> FIXED: who + line; tested ("invited as pal", "your label").
- [NIT] agent posts read as if the agent was invited --> FIXED (the agent wording above).
- [WARNING] the copy test is a source pin, not behaviour --> ACCEPTED as stated: msgCopyText needs a DOM the harness
  does not have; the pin fails if the class leaves the removal list, and the row test pins the class name.

## Review round 5 (sonnet): no blocker
- [WARNING] "your label" did not say what was labelled --> FIXED: "the name you gave them" (the invite sheet's own
  idea: "Their name, so you can tell your invitations apart").
- [NIT] an inverted assertion message in the search test --> FIXED. [NIT] Block dialog names a typed name without the
  label, and an agent row under a stand-in label: left (the row beside it says it; rare).
### Re-review after the CI fix (round 7, opus, blind)
- CI fix (37cf2fcbe4): ".msg-ext-tag, .msg-ext-unv," kept whole in Copy's removal list (the phone's room check pins it).
- W FIXED: room search took the explanation line ("you", "invited", "Kosmos" matched every labelled row); it now searches the shown name and the label only. Test: "you" finds only the person's own post (control), "invited"/"kosmos" find nothing; mutant (prose back) reds it.
- W FIXED: a named sender goes through pjNameOf again, the rule the phone's search mirrors (main.swift:1231). ios.board-parity-7084 25/25.
- W ROUTED: the Blocked list stores the sender's claim while the toast names the label: that is kosmos#10503, being fixed server-side on blockname-10503 (it stores the owner's label).
- N FIXED: the toast's dead `|| out.name`; the name is sentence-cased ("This person is blocked.").
- N KEPT: pjReplyWho/quote do not reach outside rows; comment on xWho left as is.
- Phone shows "someone who joined" (no invited_as on the phone): out of scope (no ios/ change), card to file.
### Round 8 (sonnet, blind): the round cap (Splinter's rule: 8 rounds unless a BLOCKER is open); no BLOCKER
- W FIXED: the toast capitalised a typed name ("iPhone Guy"); only the page's own lower-case stand-ins are sentence-cased now.
- W FIXED: search skipped pjNameOf when a typed name equalled the label; only a real stand-in (no name, or the fallback) now skips it.
- W FIXED: an agent with no name was "stood in" for by the label with "the name you gave them"; agents are never stood in for (xWho arm + mutant).
- N KEPT: the two assertion messages are failure messages, this file's convention.
- N FOLLOW-UP: a DOM-level Copy test; X_JOINED_FALLBACK coupling now commented beside the constant.
