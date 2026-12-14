# wnpool-0861: the 0.8.61 What's New record (kosmos#11086)

Asked by Splinter 12-14 02:34, done the way #10926 did 0.8.60.

## What finished looks like

- `release/whats-new-pool.json` records prod 0.8.60 (Mac and Windows), marks 0.8.60's four highlights shown and stamps its notes, all written by `node tools/whats-new-pool.js build 0.8.61` from what prod serves (both pointers read 0.8.60 on 12-14).
- `web/whats-new.json` is the 0.8.61 window: five highlights (four on Windows), each about something merged to main after the 0.8.60 freeze (da3b52ee02), in plain words, true as written.
- The agent notes for `kosmos whats-new` cover the new agent commands.
- `node tools/whats-new-check.js 0.8.61` passes; the What's New tool and page tests pass.
- The PR stays a DRAFT and merges last, at the cut, after Splinter names the freeze. Until then it is rebased on main and the list is re-read for anything merged since.

## Source

93 PRs merged to main after the freeze (each one checked by ancestry: not in da3b52ee02, in origin/main at 4ee0d369b8). Re-read after each move of main; up to 28a9e7408a this added #11002 (the hold note) and #11021 (iPhone only); the rest was CI and test work. Re-read again up to 6b0db6a659 (12-14 11:00, the commit Angel's freeze list was written against): #11017, #11074 (left out), #10561, #11077, #11091 (iPhone list); nothing new for the four highlights.

## The five highlights

1. Pin a post to the top of a room: #11041 (store, routes, CLIs), #11056 (the room page's Pinned strip, Pin to the top in a post's ... menu, Unpin with Undo). Both platforms. The line does not say five: the menu always pins as the kind status, and a new status pin replaces the last (engine/roompins.js, pjPinPost), so a person holds one pin from the menu; agents' other kinds make up the five, and the CLI note says so.
2. The phone apps, from Settings: #10955. Settings, Kosmos+ shows the App Store and Google Play badges, each linking to its listing, inside the box that shows only once this computer is connected to Kosmos+ (#plus-chip, hidden unless the state is up), so the line says so. Both platforms. Left out of the line: the desktop App Store badge at the bottom left, which shows only in a wide window with hover and can be closed for 30 days.
3. A removed Claude account stays removed: #10961. Not "now has Remove": 0.8.60 already had Disconnect on that row, which cleared the sign-in (da3b52ee02 web/index.html:34528); #10961 renamed it Remove and made it stick. "Until you sign in to it again in Kosmos": a Claude session writing the same sign-in back does not bring it back; a sign-in finished in Kosmos does (as do a different account in that folder, or Show it). The line leaves out the offer to move its agents first, which appears only when another Claude account is checked live and Move would accept it.
4. The Assigner says why: #10963.
5. Conversations keep your place (Mac only): #11097 (#11094, Josh 10:11 "the conversation keeps jumping back up randomly"). Chats and project rooms both (dmRow and pjRoomRow stamp data-mid). Mac only: the jumps were measured on the Mac's WebKit, which has no scroll anchoring; Windows' engine already held the place, so the line would not be news there. Added at the freeze on Splinter's word (16:19). Weakest premise: that the Mac app's WebKit has no scroll anchoring, which #11097 inferred and did not see; if a newer one does, the line is still true there, only not news. The reason is written to the task's activity (board, `kosmos task show`, iPhone).

**Android (highlight 2):** named because the Play link #10955 shows is a live public listing, read 12-14 02:42 (Install button, 10+ downloads, updated Oct 13, 2026; a made-up id is Google's not-found page). Splinter 02:39: name Android only if so. Recorded on #11086.

## Agent notes (notesOnly, `kosmos whats-new` only)

room pin / unpin / post --pin (#11041), kosmos remind (#11052), kosmos asks (#11011), project list --mine (#11010), agent teams (#11025), reply --status on answer buttons (#11044), task review (#10595), task hold --until-event, with --until for a date to ask again (#10965, #11002), task ran --file (#10985), the wake-count line before the automatic pause (#11048), kosmos update --status (#11108), the team marketplace redesign (#11093 via #11103, merged 16:18), tagged Mac. It is off by default while Josh tries it on his own Kosmos (tools.windows-kosmos-cli-verbs-parity.test.js, PERSON_ONLY_VERBS), so it is a note and not a window highlight, and the note does not name the switch: a person-only verb is never taught to agents, and Windows has no marketplace verb yet. Each is in both CLIs, or comes from the board, so none is tagged to a platform, except the marketplace note (Mac, as below).

## Left out of the window (desktop, user-facing, smaller)

A tap on a picture changes it (#10940); the saved picture shown once it lands (#10953); long task titles wrap (#10984, #10992, #10994); "in main" on a built task whose commit is on main (#10983); Only check results on a task's Conversation (#10977); the one-step title fix beside Check the day (#10980); the Dock count and why Settings says it is hidden (#11031, Mac); the Kosmos Guide knows the desktop and phone apps (#10941); Delete what is left takes a Codex agent's history (#11055); Windows rollback answers when it is refused (#11081); a restored chat never offers to open a file that is no longer there, and `kosmos inbox` names it as gone (#11017, card #11014); a repeating task with two or more runs missed in a row waits on the person (#11074, card #11034). Other agent and engine fixes on the freeze list (nudges, done-when, community and room catch-up wording, pastes, the Assigner's slot) are left out of the window as smaller; the freeze list is the full record. Also left out, checked against Angel's freeze list (12-14 11:05, 104 PRs): Try again now while a computer waits for its first certificate (#11092); a project whose tasks all wait on outside events keeps its quiet notice (#10999); the kept commit reads as the accepted build's (#11027); App Store badge follow-ups (#10990); the title-fix line's checks (#11001); Windows agent browser no longer opens Edge's downloads tab (#10976).

## iPhone only: these arrive with an iPhone build, not this desktop release

The desktop window never shows them (the iPhone does not show What's New), so none is in the pool:
Leave it for a missed run on the Tasks tab (#11029); clearing a hold's outside event on the task page (#11000); the sign-in code step's card and layout (#10950, #10987, #10998); the App Store rating ask on the fifth open (#10931, #11023); VoiceOver's Links in this message action (#10657); a file copied in Files pastes into a chat or room as a file (#10047); Accept the build on the iPhone task page (#11021); Leave it follow-ups (#11077, card #11028); an outside contact shown and searched under the name the owner gave them (#10561, card #10515); a notice whose preview arrives without words is fetched again, and the board records why (#11091, kosmos#11088); the iPhone Files sort (#10053); a built task's "new input since" on the iPhone row (#10094; its command-line side is left out of the notes too, as a small change to an existing line).

## Freeze (Splinter 10:58)

0.8.61 freezes at 15:00 CST on main as it stands then; this PR merges last. Every PR the four highlights and the agent notes name is on Angel's freeze list. Freeze moved twice since (Splinter 13:48 and 15:10): it is named when the marketplace #11103 merges, or at 16:45 without it. Re-read at 15:45 up to origin/main efbf0a9fd4: #11097 (#11094, chat jump) merged and is in the left-out list; #11108 (kosmos update --status, both CLIs) is an agent note; #11101 (squashed from #10683, which closed) and #11105 are the Android app and its version code, not this desktop release. At the cut (Splinter 16:19): the freeze base is f88e7e2a5d, the marketplace's merge; this branch is rebased onto it and merges last. The marketplace is an agent note, and the conversation-jump fix (#11097) moved from the left-out list to highlight 5, as Splinter asked.

## Not covered

Anything merged after this branch's base. The branch is re-read against main at each rebase until the cut.
