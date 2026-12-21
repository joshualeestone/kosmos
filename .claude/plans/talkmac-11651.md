# talkmac-11651: Talk mode in the Mac app (slice 1 of kosmos#11642, after the iPhone's #11644 / PR #11647)

Addresses kosmos#11651. Same behaviour and decisions as the iPhone (comment on #11642): header control, not the input
box; 1.5 s quiet then "Sending in 2"; a permission is read and waits for a click; on-device only.

## Where

web/index.html, the direct-message view only, and only in the Mac app: `html.has-hf` is set where the voice bridge
is the app's native one (VoiceBridge: on-device, refuses a language without an on-device model) and the page can speak.
A browser and the phone web page (whose recognition sends audio away) get no Talk.

## Built from what is there, unchanged

- Listening: voiceToggle / voiceStop / voiceCancel on #d-mic (the #4409 dictation, its 20+ review rounds untouched).
  Talk sees its events by wrapping `window.kosmosVoiceEvent` once.
- Reading: speakVoice (on-device voices only), speechTextOfRow, convOpening(CONV_MAX), speechChunks: Conversation
  mode's parts. Conversation mode itself stays held (CONV_ENABLED); Talk is its own control (#d-hf).
- Sending: the #d-send click, so every guard a typed message meets applies.
- Permission: DM_CHOICES with a `request` (the page's live permission card); answered when it goes.
- Rows: hfFollow(thread) beside convFollow in paintTalk.

## Rules (pure, run by the node test)

hfAdded, hfCountdownLeft, hfNext, hfBarLine, hfPermissionLine: the iPhone's TalkLogic in the page's terms.

## Not in this slice

Rooms, a browser, a phone page; answers while the agent works (slice 2); voices (slice 3); stopping a reading by speaking.
