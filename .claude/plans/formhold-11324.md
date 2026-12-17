# formhold-11324: Claude's part does not move the page while another provider's form is open

Addresses #11324. Built on interruptfold-11253 (PR #11322); rebased onto main and opened only once that is in.

**Finished looks like:** with another provider's form open in first-run setup, nothing Claude's box does takes that form out of view: not a failed sign-in, not the code step, not its link, not the answer to Connect or a refused Cancel. What was held back is brought into view once, later. With no other form open everything is as it was.

## The change
- `frRevealClaude` is the one place that decides: it asks `frMayMoveToClaude` (#11322's guard, no second one) and either moves the page or holds it back. The code step, its link and a failure go through it. `frConnRevealCode` stays the plain move.
- **Held back means owed:** the box's phase and reason are remembered. It is brought into view once, when the last other form has closed, or on coming back to the step, and only if the box still says the same. A box that was in view beside the form owes nothing.
- `frConnectStartConfirmed` (answer and error) and a refused `frConnCancel` paint inside `frHoldOpenForm`.

## Decisions
- **One watcher on `hidden`, only while something is owed.** A form closes in about twenty places; a call in each would be missed by the next one added. It asks again on the next frame, because one panel often gives way to the next.
- **The same rule for a failure and for the code step.** Liu Kang decided it for a failure (m10477: not yet seen, brought into view once on coming back). "The other form has closed" counts as coming back, since a person who finishes there would otherwise press Continue without learning that Claude failed or waits for a code.
- **An interruption keeps #11322's own rule** (shown the first time the step is met).

## Weakest part
Closing the other form can be its success ("Grok is connected"), and the page then moves to Claude's box. Whether that takes the success line out of view is not measured yet. If it does, the success case should wait for the next visit to the step.

What is owed lives in the page: after a reload an old failure is met on arriving and does not move the page, as on main.

## Found while writing the page check (fixed here)
- **A press of Claude's Connect with another form open** left that form open, so the code step the person had just asked for would have been held back. The press now closes other providers' forms, as it already did when the download question opens.
- **Connect's late answer "a download is needed first"** opened that question and closed the other form, with the key half typed in it. With another form open it now says so in Claude's line, and the next press asks.
- **A key refused late** can take the page off Claude's code field (`frRevealReason` had no guard). It now leaves the page alone while the cursor is in that field.

All three are from reading the code. The page check tries each one.

## Still to do
- Run the page check (sections 8, 8b, 8c of `render-connect-linux-stuck-5449.js`), each control included, Mac and Linux.
- The weakest part above, and an OpenAI form that stays open after leaving the step.

## Checks so far
`server.connect.test.js` (76) and four more connect and guard test files (41) pass. Nothing run in a browser yet.
