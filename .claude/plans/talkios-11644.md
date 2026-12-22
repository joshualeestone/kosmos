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

- run-talk.sh: 53/53. Mutants: `added` without the draft comparison fails 3; `next` without the late permission fails 3;
  `asking` without the live check (round 1's rule) fails 2.
- xcodebuild for iphoneos27.0: BUILD SUCCEEDED, no warnings in the new files.

## Placement

The decision on #11642 said "beside search"; search is now an item in the header's "..." menu (#10800, Josh 12-11), so
Talk is an item in that same menu, still in the header and not the input box.

## Review

- Round 1 (Opus): 4 MAJOR, 4 MINOR, NITs, all taken:
  - a draft already in the box was sent as if spoken: only words added since the microphone opened count (`Talk.added`);
  - a refused send repeated every 3.5 s: a `.notSent` phase, no countdown until Try again or Cancel;
  - the countdown was announced into the open microphone (VoiceOver): shown, never announced;
  - a permission whose agent state arrived late was read as words and never re-checked: `asking` comes from the row
    itself, and a row read as words that becomes a permission is asked aloud (`Talk.next`, permission first);
  - the spoken line said tap where the phone has no buttons: it says the computer then (Board.liveChoices);
  - `.waiting` had no way out: a refilled box means not sent; a Talk button speaks again while waiting;
  - replies during a reading or a countdown were skipped: rows are looked at again after each;
  - on-device checked once: checked before every opening of the microphone;
  - NITs: the send comment, inline code and underscores, the ticker runs while scrolling.

- Round 2 (Sonnet): 1 BLOCKER, 2 MAJOR, 4 MINOR, 1 NIT, all taken:
  - BLOCKER: round 1's row-only rule kept an answered permission asking forever: `Talk.asking` is the chat's own rule
    (newest ask row, live buttons or the agent waiting), tested, and an answered one turns false;
  - the agent's state arriving after the row was never looked at: ChatView watches the computed rows (state included);
  - words stranded when a permission interrupted, the bar saying "Sent": Talk goes back to where it was, words still go;
  - Cancel cleared a typed draft: it puts back the box as it was when the microphone opened;
  - the microphone opened and closed at the end of a reading: rows first, then listen;
  - typing while waiting read as "Not sent": only the sent words coming back do;
  - a countdown whose recognizer ended left no microphone after an edit: it opens again;
  - NIT: a comment on the failed audio session.
- Round 3 (Opus): 1 MAJOR, 2 MINOR, 3 NIT, all taken:
  - MAJOR: a permission answered while its line was still read opened the microphone under the voice, whose end then
    turned the audio off under it: Talk tracks its current utterance (only its own end counts) and an answer mid-line
    stops the voice and releases the audio before the microphone opens; never two utterances queued;
  - a No-only request said "tap": Yes is on the computer there, so it says the computer;
  - no Stop on a long permission line: Stop shows whenever the voice reads;
  - NITs: start reads a waiting permission before any microphone; a comment moved back to sendOrSayWhy; the send
    comment's timing; "Not sent" no longer promises a reason line.
- Round 4 (Sonnet): no BLOCKER or MAJOR; converged. MINOR taken: Stop with no voice playing moves on itself. NIT kept:
  the utterance check compares ObjectIdentifier across the hop (the reviewer judged reuse there negligible; comparing the
  object itself would need an unchecked Sendable capture).
- Not tested on a Mac: TalkMode's own transitions (UIKit and audio); its rules are in TalkLogic, which is.

## Weakest premise

That on-device recognition restarts cleanly after each reading, many times in a row, on a real iPhone. It is the card's
done-when; nothing in the simulator can show it.
