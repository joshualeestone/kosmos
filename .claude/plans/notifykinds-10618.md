# notifykinds-10618: the kind switches decide this computer's notices too, in their own box (#10618 slice 2)

Josh 12-09 16:22 via Splinter: a Notifications section with the Mac's permission, a switch per kind for Kosmos's own
notices (agent direct messages, project posts, needs-you, ready work), and links. Slice 1 (#10621) made the section.
Agreed with Angel (m13099) after her #10614 (Mac notices for project posts, needs-you and ready work) merged.

## Finished looks like
- engine/phonenotify.js happened(): past the kind, its route, its project's level (#7210) and its switch (#6254), the
  Mac app's list is filled (macListAdd, with its own cooldown as the phone's, route.cls/route.ms), BEFORE the phone's
  gates (on, token, Kosmos+ live, the phone's cooldown). So a project post reaches the Mac with phone notifications
  off or Kosmos+ off here; a kind switched off reaches neither.
- server.js: the Mac app's own poll carries macReplied (phonenotify.macRepliedOn, the "When an agent answers me"
  switch; a failed read is on) beside macNotices.
- web/index.html macNoticeTell(agents, notices, replied): with replied false, no message notice, and the messages are
  still marked seen (no burst when switched back on). An older board (undefined) is on.
- The five switches move from Phone notifications to their own box, What Kosmos notifies you about (#nk-box), second
  in Notifications after Notifications on this computer; "These choices apply on this computer and on your phone."
  paintKinds shows it in the Mac app (macNoticeAppPresent) whatever the phone's state, elsewhere only while phone
  notifications are on and connected, as before. The Mac box's hint now points at it; the room switch's hint says
  "does not fill your notifications".

## Decision
The kind switches stay the board's one record (PUT /api/phone-notify { kind, on }, which never needed the phone on).
Rejected: a second set of Mac-only switches (two places for one choice, which is what the card is against).
Weakest premise: outside the Mac app with phone notifications off the box is hidden, since the switches change
nothing there; a person on Windows sees them only once phone notifications are on. No em dash.

## Checks
- server.macproj-10611: the "phone switch off: not listed" arm becomes the new rule (Angel's ask): phone off still
  listed, Kosmos+ off still listed, the kind off not listed, macReplied false then true (CONTROL at the default).
- native-app.macnotice-9827: new test (replied off: nothing sent, still seen, no burst after; CONTROLs on and older
  board); the call-line pins updated. native-app.macproj-10611: the hint pin updated.
- web.phone-notify-718: the box holding the switches starts hidden. web.settings-nav: the new order.
- render-notifysec-10618: new arm (in the Mac app with the phone off the box shows second with the board's values,
  both sizes; CONTROL plain page with the phone off hidden).

#### Iteration 1
Blind review (opus). BLOCKER: toggleKind still refused unless the phone was connected and on, so in the Mac app with
the phone off a shown switch did nothing. Fixed: kindsUsable(st) is the one rule for showing and pressing; the browser
check presses When an agent answers me with the phone off and asserts the PUT and On. Also: the phone box's hint said
"below" (now points up at the new box); the box sentence was false outside the Mac app (now #nk-where per place); on a
demo or test install the Mac list stopped at noPush (moved after macListAdd; the list never leaves the computer).
mobile-shots' settings-phone-notify-6254 scrolls to #nk-box.

#### Iteration 2
Blind review (sonnet). The four fixes hold; phone path, badge and return values unchanged. Findings fixed: the sentence
now follows the notice bridge (an older app, badge bridge only, says the phone's sentence; the browser check's arm
asserts it); a demo-install test (KOSMOS_NO_PHONE_NOTICES=1: Mac listed, phone sent nothing), shown to fail on the old
order. Accepted and written on the card: a demo board's notices reach this Mac's own list (it never leaves the
computer, and the Mac app shows that board). Clean otherwise.

#### Iteration 3
Blind review (opus), whole branch. [SHOULD-FIX] taken: an older Mac app (kosmosBadge only) with the phone off showed
and saved switches that changed nothing, and the browser check pinned that as a pass. The switches now show where this
Mac app shows Kosmos's notices (macNoticeHandler) or the phone can receive (on, connected, not noPush); #nk-where names
only those places (three sentences). The check now expects the box hidden for a badge-only app with the phone off, the
computer-only sentence with the phone off, and both places with the phone on. [NIT] taken: a notice retried each minute
was added to the Mac list again each Mac cooldown; an id already listed inside the window is now refreshed and moved to
the end (test added, shown to fail without the fix). [NIT] taken: the testing note's "these" now says notifications.
[NIT] accepted, written on the card: the kind choices sit in phone-notify.json under the Kosmos+ state folder, so Forget
resets them. [NIT] accepted: outside the Mac app the page cannot know whether a Mac app is also open, so it names only
the phone. Unit runs: 97 of 97 and 238 of 238; the 31 browser checks this round reaches re-run in the queue.

#### Iteration 4
Blind review (sonnet), whole branch. CLEAN: no blocker, no should-fix. Checked happened()'s order, the Mac list's
dedupe against the page's own seen set, macReplied's three values, kindsUsable shared by paint and press, the three
sentences, the badge-only app, noPush, accessibility (aria-pressed, the per-row status rows), and that every new test
has a control. Two [NIT]s accepted: with "Notify me on this computer" off or macOS notifications denied, the
computer-only sentence still shows (the Mac box directly above says notifications are off there, and the switches keep
the choice for when they come back on); a retried id keeps its entry and the Mac cooldown set at its first add, the
same rule as the phone's cooldown. Converged.

#### Iteration 5 (CI)
PR CI found two pins on sentences slice 2 reworded: the iPhone settings drift check (ios/LogicTests/settings, run by
ios.board-parity-7084) reads the board's postedRoom hint, now "does not fill your notifications. At most one per room
every few minutes." for both places, so ios/Kosmos/SettingsLogic.swift takes the same words; web.no-email-hint-6489
pinned the phone hint's old "choose below", now "above, under What Kosmos notifies you about". Both were red in CI and
are green locally (ios.board-parity-7084 settings suite, 6489, 7010, 718: 36 tests). No behaviour changed.
