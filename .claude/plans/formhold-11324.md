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

## Still to do
- The page check: 8 cases (two engines, 390x844 and 1024x640, a Gemini and a Grok key) for the failure, the code step, the late link, Connect's answer and a refused Cancel, each with a control without the guard or the holding; held back, then shown once after closing and on coming back; with no form open as before.
- From a run: can #11255's messages (`frRevealReason`, no guard) move the page off another form, or off Claude's code field? From reading, the second looks possible. And an OpenAI form that stays open after leaving the step.

## Checks so far
`server.connect.test.js` (13 matching tests) and three connect test files (35) pass. Nothing run in a browser.
