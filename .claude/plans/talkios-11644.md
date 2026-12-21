# talkios-11644: Talk mode on the iPhone (slice 1 of kosmos#11642)

Addresses kosmos#11644. Decisions are on kosmos#11642 (comment of 12-21): labs' voice modes cannot be reached from the
command-line tools Kosmos runs, so Talk is built from Kosmos's own on-device parts; the button is in the header, not the
input box (Josh 10-09); 1.5 s of quiet then a 2 s countdown; a permission question is read and answered by tap only.

## The change

- ios/Kosmos/TalkLogic.swift: the decisions, pure (countdown, which reply to read, the spoken text, the bar's words, the
  on-device refusal). Tested by ios/LogicTests/run-talk.sh (new suite, wired into ios.yml).
- ios/Kosmos/Talk.swift: TalkMode drives the composer's existing Dictation (unchanged) and AVSpeechSynthesizer; TalkBar.
- ios/Kosmos/ChatView.swift: a Talk item in the "..." header menu; the bar above the box; the box, the dictation's state
  and the rows fed to TalkMode; Talk sends through the chat's own send (every guard applies).
- ios/KosmosUITests/TitleMenuUITests.swift: the menu's item list includes Talk.

## Rejected

- Changing Dictation (eight review rounds behind it): Talk drives it from outside.
- The phone web path: its recognition sends audio to Apple or Google.
- Voice answers to a permission question.
- Stopping the reading by speaking (needs the microphone open while the voice plays, with echo cancellation): slice 1
  stops it with a tap; measured on a device before it is built.

## Tests

- run-talk.sh: 35/35.
- xcodebuild for iphoneos27.0: BUILD SUCCEEDED, no warnings in the new files.

## Weakest premise

That on-device recognition restarts cleanly after each reading, many times in a row, on a real iPhone. It is the card's
done-when; nothing in the simulator can show it.
