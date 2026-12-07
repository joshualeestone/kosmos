# typelock-9486 (kosmos#9486 slice 15)

## Measured first (12-05, this Mac's 0.8.47 board, board.log [loop-held])
`chat.js:3495` (the async frame of deliverAutomaticAsync's `await deliverAsync`) held the loop 8.3 s overnight, 4.7 s in
one hold at 05:08Z under load 45: deliverWithGap's paste, two execFileSync tmux calls per 256-byte chunk.

## Found before building (corrected on the card, 7438542724)
The per-pane lock this needed already exists: deliveryQueues marks a pane busy for a whole deliverAsync, and deliver(),
the stuck-input recovery, the remembered-Enter press, the question menus and the Gemini stop honour it. Only chat.js
types into agent panes (connect/agysignin/musesignin type into their own sign-in sessions).

## In this branch
- engine/chat.js: pasteWire's calls are one generator (pasteWireSteps), driven synchronously (pasteWire) or off the
  thread (pasteWireAsync, tmuxAsync -> tmuxExecAsync, execFile, never rejects, tmux()'s outcome shape).
- deliverWithGap: the code after the paste is the closure afterPaste; deliverAsync's line (its pane already busy in
  deliveryQueues) pastes off the thread, every other caller synchronously as before.

## Weakest premise
That every typer able to corrupt a half-pasted line honours deliveryQueues. Stop now and the Codex hook answer do not,
and can now land between chunks as they could already land in the gap; the pre-Enter composer check then refuses
the Enter, so the outcome class is unchanged.

## Not in this slice
typingGate's fresh screen read before the paste stays synchronous.

## Tests
engine/chat.asyncpaste-9486 (4, new); 23 existing deliver tests run through the async paste (each fails with it
broken); all chat*.test.js pass (548).
