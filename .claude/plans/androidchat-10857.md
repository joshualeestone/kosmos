# androidchat-10857: Kosmos's wake hello and an agent's answer buttons, in the Android chat

Addresses #10857 and #10699 (the Android halves; the iPhone and the board have both). Part of #8046.

## Why
- When Kosmos starts an agent it sends a hello for the person. Android drew it as the person's own message.
- An agent can offer answers on its reply (`kosmos reply --option`). Android showed only the words, so the person never learned there were choices.

## Finished looks like
- The wake hello is Kosmos's line, in the board's words, and says when it did not arrive. A hello the person typed stays theirs.
- The newest agent reply with answers shows them as buttons until the person writes. One press sends the answer once; a second press sends nothing.
- A long answer wraps at large text sizes.

## The change
- `ChatLogic.kt`: `Row.wake`, `Row.options`, `Row.automatic`; `wakeLine`; `offered` decides which row has buttons and whether they are off.
- `ChatPoller.kt`: `answer` checks `offered` again at the press, then uses the ordinary send.
- `ChatScreen.kt`: `OfferedAnswers`, one answer under another.

## Decisions
- **An answer that got no reply from the computer keeps the buttons off.** It may have arrived. The message's own "Tap to try again" looks before it sends, and deleting that message brings the buttons back. The iPhone lets the person press again here, which can send the answer twice; Liu Kang asked that nothing go twice.
- **An answer the computer took hides the buttons before the next read.** Otherwise they come back for a moment.
- **No buttons until this opening has read the conversation, and none while the computer is not answering.** The question may have been answered on the board since. Question buttons already follow this rule (`withoutChoices`); the iPhone's offered answers do not.
- **Buttons that arrive on the newest message scroll the chat down to them.** They come with the first read, after the chat has opened, so without this they sat below the screen at large text sizes. Found on an emulator. Only a reader at the very end is moved: the buttons also go and come back with a missed read, and a reader part way up a long reply stays put.
- **No buttons while the search row is open:** a search leaves rows out.
- **What is typed in the box stays,** as on the iPhone.
- **One column at every text size,** as the iPhone; the board wraps them in a row.

## Weakest part
`offered` compares a sent message's `after` with the reply's time. If the agent's reply arrives while an earlier message of the person's is still on its way, that message does not count as an answer, which is right, but the buttons are off until it lands.

## Checks
- `ChatOfferedTest` (rules and sends) and `chat/ChatOfferedAnswersTest` (the real chat screen, native text measuring). Each rule was taken out in turn to see a test fail.
- The app's readers were run on the answers of a throwaway board started from this code, not only on rows written by hand.
- Looked at on an emulator (Android 15, 2026-12-16), the app's real screens against a throwaway board started from this code, no account: the wake hello and a typed hello, short and 80-character answers at normal and double text size, a double press (the board got one message), the search row. Looked at again after the last fix, at double text size with the connection cut and restored: a reader part way up stayed on the same lines while the buttons went and came back, and a reader at the end had every answer in view. Not seen: a real phone, TalkBack, a sign-in, a real push.
- The whole Android suite's result is in the PR.
