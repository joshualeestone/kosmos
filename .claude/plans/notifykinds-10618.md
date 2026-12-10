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
