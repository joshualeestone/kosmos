# Talk mode on Android (kosmos#11691, slice 1 of #11642)

The iPhone's Talk (#11647, card #11644) ported to the native Android chat (#8046): the same loop, the same words and the
same decisions, so the two phones behave alike.

## Pieces

1. **TalkLogic.kt + TalkLogicTest (done):** the pure decisions ported from ios/Kosmos/TalkLogic.swift, pinned to the same
   cases. These cover the timings, the countdown, added words, the reading order with a permission first, the spoken text,
   the bar lines and the refusals.
2. **Dictation on Android:** `SpeechRecognizer` with partial results writing into the composer box from a base (the
   words before and after the caret), as the iPhone's Dictation does. Prefer `createOnDeviceSpeechRecognizer` (API 31+).
   Talk refuses where there is no on-device recognizer; no audio leaves the phone. Needs `RECORD_AUDIO`, asked at the
   first press.
3. **TalkMode.kt:** the controller, ported from Talk.swift. It runs a 250 ms ticker, reads aloud with `TextToSpeech` (a
   local voice, with audio focus ducking others), and closes the mic before any reading. It ends when the app leaves the
   screen, and keeps the screen on while Talk is on.
4. **ChatScreen wiring:** a "Talk" item in the chat's "..." menu (as the iPhone has it), a TalkBar above the composer
   with the same buttons (Cancel, Send / Try again, Talk, Stop, End) at 44 dp, and rows fed from the chat's own read. It
   sends through the chat's own send, so every guard a typed message meets still applies.

## Decisions (reversible)

- **Same words as the iPhone,** so the help and the cards describe both phones at once.
- **On-device only:** refused rather than sent to Google's servers. *Weakest premise:* many Android phones below API 31
  have no on-device recognizer, so Talk may be refused there. What would change it: Josh accepting server
  recognition, said on the card.
- **No spoken countdown,** because the open mic would hear TalkBack.

## Done when

A person holds a three-turn spoken conversation on an Android phone, including one permission card.
