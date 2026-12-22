# howgoing-11727: "How is it going?" in Talk mode's bar (Talk mode slice 2, step 2)

Card: #11727 (sub-card of #11642). Builds on #11697 (GET /api/agent/:name/progress, PR #11701), which must merge first.

## Built

- web/index.html: a `#d-hfprog` button in Talk's bar (`#d-hfbar`), before End. Shown only while the board says the agent
  is working (`#d-busy[data-state="working"]`) and it is the person's turn (listening, waiting, typing); never over a
  reading, a countdown, a send or a card (`hfProgressShown`, pure).
- A press (`hfProgress`): closes the microphone, sets the phase `progress` ("Asking how X is doing..."), GETs the route,
  and speaks `sentence` (`hfProgressSentence`, pure: only an `ok: true` body's string) through `hfSpeak(..., 'reading',
  true)` as a manual reading, so its end goes back to the turn it was on. The bar says "Reading how X is doing".
- A failure (a refusal, a bad body, or no answer in 8 s) is spoken and shown ("Could not find out how X is doing just now.",
  6 s in the bar), through the same way back as the sentence.
- Hidden while dictated words wait in the box (a press would cut the sentence). Focus after a press goes to the bar's
  line, never to End.
- Review 1: a card or a keystroke during the ask goes back to the turn before it, never to a countdown over typed words.
- A late answer (Talk ended, a newer ask, another conversation) is dropped (`progSeq`, phase and `where` checked).
- `hfTick` repaints when the working line changes between thread draws.

## Decisions

- Tap, not a spoken trigger: matching "where are you?" in dictated text is a later step (card says so).
- Mac only here; iPhone and Android get their own cards.
- Rejected: posting a question to the agent. The route only reads; asking must never interrupt the agent.
- Weakest premise: that `#d-busy` is current enough to gate the button. It lags the status poll by one tick at most,
  and a press on a just-finished agent still gets a true sentence ("not working on anything right now").

## Tests

- web.howgoing-11727.test.js (pure rules executed, wiring read from source; a mutation of the show rule turns it red).
- docs/browser-checks/render-howgoing-11727.js G0 to G13; render-talkmode-11651.js still passes.
