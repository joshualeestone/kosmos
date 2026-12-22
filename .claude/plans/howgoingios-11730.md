# kosmos#11730: "How is it going?" in the iPhone's Talk bar

Slice 2, step 2 of Talk mode (#11642) on the iPhone, after the Mac (#11727). Reads the Mac's
`GET /api/agent/:name/progress` (#11697, merged as #11701) through `BoardClient.throughMac` and
speaks the sentence with the phone's own voice. Reads only; nothing is sent to the agent.

## Behaviour

- Shown while the agent works and Talk is in the person's turn: waiting, or listening with nothing
  said yet (`Talk.progressShown`). Never in a wait Talk chose itself (`choseWait`).
- A press closes the microphone, enters `.askingProgress`, announces it to VoiceOver, and asks.
  The answer, a refusal, a failure, or 8 s with nothing (`Talk.progressGiveUp`) is spoken.
- Afterwards Talk returns to the turn it was asked in (`Talk.progressReturn`); a listening return
  starts a fresh turn, so words typed meanwhile never count down by themselves.
- A send that fails during the ask or its reading comes back Not sent (`Talk.failedSendCameBack`),
  also while a card is up. A card during the ask returns to the turn before it (`Talk.beforeAsk`).
- A failure line is held 6 s after its reading, only in listening or waiting (`Talk.barText`).
- No audio: the answer is shown in the bar. With VoiceOver on, Talk waits instead of listening.
- At the accessibility text sizes the bar's words get their own row; the button becomes an icon
  with the same name when its label does not fit.

## Files

- `ios/Kosmos/TalkLogic.swift`: the pure rules above.
- `ios/Kosmos/Talk.swift`: TalkMode (the ask, the reading, the return) and TalkBar.
- `ios/Kosmos/BoardClient.swift`: `readProgress`.
- `ios/Kosmos/ChatView.swift`: the bar's wiring.
- `ios/LogicTests/talk/main.swift`: tests for the rules.

## Validation

- `bash ios/LogicTests/run-talk.sh`: all pass.
- Simulator build of the Kosmos target, as CI's "Simulator SDK build".
- No UI test: Talk cannot start in the simulator (microphone and speech permission), as for #11644.
  Seen on a real iPhone once served.
