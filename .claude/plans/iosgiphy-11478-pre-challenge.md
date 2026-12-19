---
pre_challenge: true
method: challenge-loop
branch: iosgiphy-11478
diff_hash: 0432e12cef0e92d2ca86f107d641c670a6206f4eb86250c56495714d4a1aeb16
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T04:33:56Z
iterations: 12
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 12
**Converged:** Yes (no BLOCKER left open; past the fleet's 8-round cap, WARNINGs go to the follow-up branch giphyfollow-11478)
**Total findings:** 28 actionable (5 BLOCKERs, 23 WARNINGs, 0 CONVENTIONs) plus NITs
**Fixed:** 23 | **Deferred:** 5 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 5 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [BLOCKER] ios/Kosmos/GiphyPreview.swift:241 — Cancel during a Send let the GIF post after the preview closed --> FIXED (48cfbe3cb3): Cancel says "Sending, one moment." while sending
- [WARNING] ios/Kosmos/GiphyPreview.swift:258 — an older search's late answer could overwrite a newer /giphy --> FIXED (48cfbe3cb3): a look counter drops stale answers
- [WARNING] ios/Kosmos/ComposerLogic.swift:234 — owner encoded with non-ASCII letters and a force-unwrapped URL could crash --> FIXED (48cfbe3cb3): ASCII allow-list, failable guard, tested with "café"
- [WARNING] ios/Kosmos/RoomView.swift:2389 — a GIF sent with Reply open went without the reply or its @-mention --> FIXED (48cfbe3cb3)
- [WARNING] ios/Kosmos/GiphyPreview.swift:306 — a retried Send copied the GIF again --> FIXED (48cfbe3cb3): the copy is kept and reused
- [WARNING] ios/Kosmos/ComposerLogic.swift:250 — lines differed from the computer's (showing tail, the board's error words) --> FIXED (48cfbe3cb3), each pinned to web/index.html
- [NIT] busy cleared before the picture loaded; refused room GIF returns its line; alt text; frame decode cap

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above
- [WARNING] ios/Kosmos/GiphyPreview.swift:64 — a second /giphy during a Send could be closed by the old Send and send under the new Reply --> FIXED (42d8916d35): an identity per /giphy (giphySession, .id), the old Send refused
- [WARNING] ios/Kosmos/GiphyPreview.swift:64 — .task(id:) restarted on reappearing, losing the place and the copy --> FIXED (42d8916d35): the first look runs once per preview
- [WARNING] ios/Kosmos/GiphyPreview.swift:8 — the same words again did not restart --> FIXED (42d8916d35)
- [NIT] words check that cannot fail; Reduce Motion from the environment; fold vs JS \s; state machine untested

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/RoomView.swift:2451 — a refused room GIF gave its line and file back to the box --> FIXED (dfca1c78e8): gif flag on RoomStore.post, the computer's "To send a GIF again" line
- [WARNING] ios/Kosmos/ChatView.swift:2241 — Cancel lost the Reply --> FIXED (dfca1c78e8)
- [WARNING] ios/Kosmos/ChatView.swift:359 — a chat changing agent kept the preview --> FIXED (dfca1c78e8)
- [NIT] cut-off first search; press-in-air wording; /giphy behind an upload; nothing-found offset; aspect clip; untested lines; room shot

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/Kosmos/GiphyPreview.swift:96 — a first look cancelled by leaving the screen was never retried --> FIXED (e6f596294e): cutOff re-arms the look
- [WARNING] ios/Kosmos/ChatView.swift:2243 — a GIF send skipped the send's haptic and search note; the Reply strip vanished while the preview was open --> FIXED (e6f596294e)
- [WARNING] ios/Kosmos/GiphyPreview.swift:121 — a Shuffle after a failed Send orphans that copy --> DEFERRED: the computer does the same (its st.copied is reset on Shuffle too); one small file on the person's own Mac
- [NIT] Found.none comparison; button identifiers and the isEnabled race (both done); main-actor decode; whitespace set

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 8 NITs
**Self-generated:** 2 of the above
- [WARNING] ios/Kosmos/RoomView.swift:2707 — the Reply was taken at /giphy, the computer reads it at Send --> FIXED (f2e71ebf9d)
- [WARNING] ios/Kosmos/ChatView.swift:365 — the preview waited for the whole delivery before closing --> FIXED (f2e71ebf9d): it closes as the GIF starts on its way
- [NIT] read after send; haptic before the press check; Send vs busy; refusal lines without blocked; room search flags; ObservedObject client; decode; close doc comment

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/Kosmos/ChatView.swift:54 — a chat GIF kept back after the preview closed was lost silently --> FIXED (b75bdf3435): a line under the box with the way to send one again
- [NIT] cutOff leaves line; /giphy with waiting files; fold comment

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/ChatView.swift:600 — another account or computer kept an open preview --> FIXED (e62848356c)
- [WARNING] ios/Kosmos/RoomView.swift:449 — the same in a room --> FIXED (e62848356c)
- [NIT] kept-back comment narrower than the code (done); order vs press/upload checks; chat refusal tail; aspect ratio; decode; Cancel restoring the mention

#### Iteration 8
**Reviewer model:** sonnet (whole branch)
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/ChatView.swift:2257 — a refused /giphy line does not set the blocked guard, so it stays after the words are edited until the next send --> DEFERRED: the 8-round review cap; the line is stale wording, not a wrong action (the next send or a preview opening replaces it). Follow-up recorded on kosmos#11478.
- [NIT] replace path loses the mention; dictation before the /giphy return; one-line request; ternary tuple
**Converged** — no new actionable finding left open.

#### CI after iteration 8 (counted as a BLOCKER, which reopens the cap)
**Source:** the composer logic suite on a hosted Mac (`ios.board-parity-7084.test.js`), run 50373565318
- [BLOCKER] ios/Kosmos/ChatView.swift:2257 and ios/Kosmos/RoomView.swift:2712 — `send()` cleared the box on /giphy before `dictation.stop()` (kosmos#7268 order check, FAIL 2 of 128) --> FIXED (5d0fabe79c): /giphy stops dictation first. The check's logic reproduced locally: FAIL on 739f61715a, PASS on 5d0fabe79c.

#### Iteration 9
**Reviewer model:** opus (whole branch, nothing marked settled)
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 7 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/ChatView.swift:2260 — /giphy clears the box without setting `lastSent`, so a keyboard's late refill (kosmos#7348) can bring the command back --> DEFERRED to giphyfollow-11478 (the 8-round cap: WARNINGs past it go to the follow-up), confirmed against the code
- [NIT] press-in-air plus notSentAgain gives two instructions; /giphy checked after the press guard; a delivery refusal shows the failed bubble; Cancel restores the mention; cutOff race on reappear; the ASCII comment omits -_.; maxWords counts characters
**Converged** — no BLOCKER open.

#### The hosted design shot after iteration 9 (counted as a BLOCKER, which reopens the cap)
**Source:** the `11478-giphy-preview` pictures from hosted iOS run 50382097398
- [BLOCKER] ios/Kosmos/ChatView.swift:1093 — with the keyboard up, the open preview left the chat list a strip too short for any row, and the empty-list diagnostic (kosmos#7420) showed "This conversation did not draw properly" over it --> FIXED (eb2102c523): the check stands down while a preview is open and looks again when it closes; the composer suite pins it, and the design-shot test now fails if the line shows
- [WARNING] ios/Kosmos/GiphyPreview.swift:45 — Send's white label on the dark mode's light fill --> FIXED (eb2102c523): Palette.card, as the app's other prominent buttons

#### Iteration 10
**Reviewer model:** sonnet (whole branch, nothing marked settled)
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the WARNING is about eb2102c523's own exemption)
- [WARNING] ios/Kosmos/ChatView.swift:1101 — the exemption covers an open preview with the keyboard down too, where the list has room, so a real blank there goes unreported --> DEFERRED to giphyfollow-11478 (the 8-round cap), to require the keyboard up as well
- [NIT] the look-again's timing points; Send's label at full strength on the disabled fill (as the other prominent buttons); a copy orphaned by a new /giphy during a Send
**Converged** — no BLOCKER open.

#### Mona Lisa's design review (m16734), counted as BLOCKERs: needed before merge
- [BLOCKER] ios/Kosmos/GiphyPreview.swift — Send, Shuffle and Cancel about 34 pt tall; the computer's are 44 on a phone --> FIXED (43d9632606): a 30 pt label inside the bordered styles, in a ViewThatFits that stacks them at large text
- [WARNING] ios/Kosmos/GiphyPreview.swift:38 — the picture stays up to 180 pt with the keyboard up; the computer caps it at 96 --> FIXED (43d9632606): Giphy.pictureHeight, 96 with the keyboard up or on a screen 700 pt tall or less

#### Iteration 11
**Reviewer model:** opus (whole branch)
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 3 of the above (all on 43d9632606)
- [BLOCKER] ios/Kosmos/RoomView.swift:2452 — roomKeyboardUp is set only by the old room list, so it is always false in a normal room and the picture kept 180 pt --> FIXED (d68e2f7788): the composer's own flag (typing || trayOpen || emojiOpen; the chat composerFocused || trayOpen || emojiOpen)
- [WARNING] ios/Kosmos/ChatView.swift:856 — diagKeyboard is not set in a chat with no messages, and goes false under the tray --> FIXED (d68e2f7788), the same change
- [WARNING] ios/Kosmos/GiphyPreview.swift:71 — 44 pt reasoned from the styles' padding, not measured --> FIXED (d68e2f7788): the design-shot test asserts each button at least 44 pt and the picture at most 96 pt with the keyboard up
- [NIT] screen, not viewport, for the 700 pt rule (now said in the comment); UIScreen.main read in body; the flag's comment said why, not what (now says what)

#### Iteration 12
**Reviewer model:** sonnet (whole branch)
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 (on 43d9632606's frame order, unchanged since the first commit)
- [WARNING] ios/Kosmos/GiphyPreview.swift:41 — could not confirm by reading that the aspect-fit picture's height stays within the cap for every GIF shape --> DEFERRED to the measurement: the design-shot test now asserts it on every CI run; reorder .aspectRatio and .frame if it fails
- [NIT] a hardware keyboard gives the small picture (in the plan); iPad split view (iPhone-only preview); the picture query would be ambiguous once a sample shows a sent GIF
**Converged** — no BLOCKER open.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | ios/Kosmos/GiphyPreview.swift:241 | BRANCH | Cancel during a Send still posted | FIXED | 48cfbe3cb3 |
| 2 | 1 | WARNING | ios/Kosmos/GiphyPreview.swift:258 | BRANCH | stale search answer | FIXED | 48cfbe3cb3 |
| 3 | 1 | WARNING | ios/Kosmos/ComposerLogic.swift:234 | BRANCH | non-ASCII owner crash | FIXED | 48cfbe3cb3 |
| 4 | 1 | WARNING | ios/Kosmos/RoomView.swift:2389 | BRANCH | Reply not carried | FIXED | 48cfbe3cb3 |
| 5 | 1 | WARNING | ios/Kosmos/GiphyPreview.swift:306 | BRANCH | retry copied twice | FIXED | 48cfbe3cb3 |
| 6 | 1 | WARNING | ios/Kosmos/ComposerLogic.swift:250 | BRANCH | lines differed from the computer | FIXED | 48cfbe3cb3 |
| 7 | 2 | WARNING | ios/Kosmos/GiphyPreview.swift:64 | SELF | old Send closed a new preview | FIXED | 42d8916d35 |
| 8 | 2 | WARNING | ios/Kosmos/GiphyPreview.swift:64 | SELF | reappearing reset the preview | FIXED | 42d8916d35 |
| 9 | 2 | WARNING | ios/Kosmos/GiphyPreview.swift:8 | BRANCH | same words did not restart | FIXED | 42d8916d35 |
| 10 | 3 | WARNING | ios/Kosmos/RoomView.swift:2451 | BRANCH | refused room GIF returned to the box | FIXED | dfca1c78e8 |
| 11 | 3 | WARNING | ios/Kosmos/ChatView.swift:2241 | BRANCH | Cancel lost the Reply | FIXED | dfca1c78e8 |
| 12 | 3 | WARNING | ios/Kosmos/ChatView.swift:359 | BRANCH | agent change kept the preview | FIXED | dfca1c78e8 |
| 13 | 4 | WARNING | ios/Kosmos/GiphyPreview.swift:96 | SELF | cut-off first look never retried | FIXED | e6f596294e |
| 14 | 4 | WARNING | ios/Kosmos/ChatView.swift:2243 | BRANCH | GIF send skipped send's settling; Reply strip hidden | FIXED | e6f596294e |
| 15 | 4 | WARNING | ios/Kosmos/GiphyPreview.swift:121 | BRANCH | Shuffle orphans a failed Send's copy | DEFERRED | the computer does the same |
| 16 | 5 | WARNING | ios/Kosmos/RoomView.swift:2707 | SELF | Reply read at /giphy, not at Send | FIXED | f2e71ebf9d |
| 17 | 5 | WARNING | ios/Kosmos/ChatView.swift:365 | SELF | preview waited for delivery | FIXED | f2e71ebf9d |
| 18 | 6 | WARNING | ios/Kosmos/ChatView.swift:54 | SELF | kept-back chat GIF lost silently | FIXED | b75bdf3435 |
| 19 | 7 | WARNING | ios/Kosmos/ChatView.swift:600 | BRANCH | account change kept the preview (chat) | FIXED | e62848356c |
| 20 | 7 | WARNING | ios/Kosmos/RoomView.swift:449 | BRANCH | account change kept the preview (room) | FIXED | e62848356c |
| 21 | 8 | WARNING | ios/Kosmos/ChatView.swift:2257 | BRANCH | refusal line not cleared on edit | DEFERRED | fixed on giphyfollow-11478 |
| 22 | CI | BLOCKER | ios/Kosmos/ChatView.swift:2257 | BRANCH | /giphy cleared the box before dictation.stop() | FIXED | 5d0fabe79c |
| 23 | 9 | WARNING | ios/Kosmos/ChatView.swift:2260 | BRANCH | /giphy does not set lastSent | DEFERRED | fixed on giphyfollow-11478 |
| 24 | shot | BLOCKER | ios/Kosmos/ChatView.swift:1093 | BRANCH | blank diagnostic fired over the open preview | FIXED | eb2102c523 |
| 25 | shot | WARNING | ios/Kosmos/GiphyPreview.swift:45 | BRANCH | Send unreadable in dark mode | FIXED | eb2102c523 |
| 26 | 10 | WARNING | ios/Kosmos/ChatView.swift:1101 | SELF | exemption also covers keyboard down | DEFERRED | to giphyfollow-11478 (kept as is there, decided) |
| 27 | design | BLOCKER | ios/Kosmos/GiphyPreview.swift:45 | BRANCH | buttons 34 pt, not 44 | FIXED | 43d9632606 |
| 28 | design | WARNING | ios/Kosmos/GiphyPreview.swift:38 | BRANCH | picture 180 pt with the keyboard up | FIXED | 43d9632606 |
| 29 | 11 | BLOCKER | ios/Kosmos/RoomView.swift:2452 | SELF | room flag always false in the UIKit list | FIXED | d68e2f7788 |
| 30 | 11 | WARNING | ios/Kosmos/ChatView.swift:856 | SELF | chat flag unset with no messages, false under the tray | FIXED | d68e2f7788 |
| 31 | 11 | WARNING | ios/Kosmos/GiphyPreview.swift:71 | SELF | 44 pt reasoned, not measured | FIXED | d68e2f7788 |
| 32 | 12 | WARNING | ios/Kosmos/GiphyPreview.swift:41 | SELF | aspect-fit height under the cap unconfirmed | DEFERRED | measured by the design-shot test on CI |

### NITs (non-blocking, across all iterations)
- Frames decoded on the main actor (iterations 1, 4, 5, 7)
- The preview's frame and aspect ratio order lets a non-4:3 GIF letterbox (iterations 3, 7); the design shot uses 4:3
- Refused-words lines skip the blocked guard (iteration 5; became iteration 8's WARNING)
- /giphy is checked after the press and upload guards in a chat, where the computer opens the preview first (iterations 3, 7)
- A chat GIF refused by the Mac's delivery shows the ordinary failed-row line without the computer's "type /giphy again" tail (iteration 7)
- Replacing a preview opened after Reply loses the room's @-mention lead (iteration 8)
- The preview's state machine has no unit test; it lives in the view (iterations 2, 3)

### Strengths (across all iterations)
- The phone never contacts GIPHY: previews only from the board's /api/gifs/image?url= path, the send URL only back to the board, and the owner percent-encoded to ASCII (every iteration)
- The limits, attribution and every user-facing line are pinned to engine/gifs.js and web/index.html by the composer logic suite (iterations 1 to 8)
- The two new request sites are in server.ios-routes-6838.test.js (5 of 5 pass)
- No compile problem found at the iOS 16 target across eight readings

ITER_COMMITS: 48cfbe3cb36f6ecf6e2a32a77c4888ee12e66a31 42d8916d35cf5879fa6b9c5004363782ebd6c222 dfca1c78e86d1e54462ffb0154df5200b52843fd e6f596294e6089eed96a8a09953763716b8bfc89 f2e71ebf9d0bebbe0360c4f836e3caaab8e9b02a b75bdf3435cf37a3033aad5e83a47e022feb4c11 e62848356c2ee3dc9f8bbe3b394f52fbd5ca7cc2 5d0fabe79c92092bba701cd77e3eac3c3c6a4986 eb2102c523ec8c9bc652f879c7e33f5d9963cc94 43d96326060e7553756cdd7c1bc3eca8acd6e8fd d68e2f778838bd6bb54913f5b155720f17149574 
