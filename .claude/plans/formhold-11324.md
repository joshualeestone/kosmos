# formhold-11324: Claude's part does not move the page while another provider's form is open

Addresses #11324. Built on interruptfold-11253 (PR #11322), which is in main.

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
"The other form closed because it is done" is read from the providers' own lines: one of them says something new. A provider that succeeds without a new line would let the page move to Claude's box. None does today.

What is owed lives in the page: after a reload an old failure is met on arriving and does not move the page, as on main.

## Found while writing the page check (fixed here)
- **A press of Claude's Connect with another form open** left that form open, so the code step the person had just asked for would have been held back. The press now closes other providers' forms, as it already did when the download question opens. A ChatGPT sign-in under way is the exception: it is left alone.
- **Connect's late answer "a download is needed first"** opened that question and closed the other form, with the key half typed in it. With another form open it now says so in Claude's line, and the next press asks.
- **A key refused late** can take the page off Claude's code field (`frRevealReason` had no guard). It now leaves the page alone while the cursor is in that field.

All three are from reading the code. The page check tries each one.

## Found by the first browser run (2026-12-17, before the rebase: Mac 244 of 276, Linux 243)
- **"Grok is connected" was pushed out of view** when a held-back failure was shown on closing. The page now stays with that line, and the failure is shown on the next visit.
- **A refused Cancel never said why.** The reason was written and then cleared by the paint after it. This is on main too. It is now written after the paint.
- **Back on the step before the board has answered**, the box is still empty, and that counted as having shown the failure. After the step was left, only the board's answer shows it. The check answered at once and could not see this; it now answers after 150 ms.
- Two of the new cases were too strict: the page takes the form up by what the footer grew (that keeps the field in view), and the code step is brought into view on every visit, as on main.

## Review
Round 1 (Sonnet): a failure held back was never forgotten when the board said something else on coming back, so the same failure could move the page later; and one the person had scrolled to by themselves was still moved to after the form closed. Both fixed, each with a check. A key half typed survives its form being closed by a press of Claude's Connect (the form is hidden, not emptied); now checked too.

Round 2 (Opus): a press of Claude's Connect left Meta's form open, so the code step the person had just asked for was held back; it closes now. Switching from one provider to another counted as a closed form for the moment before the next one opened, and moved the page; it waits for that form now. ChatGPT's form could open by itself after the press (its tool check or its download finishing later); it does not now. The lines written under Claude's box (a download is needed, the start failed, Cancel refused) are owed like a failure. A box taller than the window counts as seen when it fills the window.

Round 3 (Sonnet): the README row's last sentence read as cut off; removed. Two others are not faults: what is compared to forget a held-back failure is built from the same raw phase and reason on both sides, and a provider's press always ends in a form, another press, or a line that says it is connected.

Round 4 (Opus): a new global broke `web.provider-collapse.test.js`; the count of presses sits on `frCollapseProviders` itself now, and that test covers it. Meta's form, asked for before a press of Claude's Connect, could still open after it; it looks at the same count now. A ChatGPT key refused after its form was closed moved the page; the reason is still said, without moving it. Any provider's line changing read as "this form is done"; only the open form's own line does now.

Round 5 (Sonnet): this plan's table of checks named an older commit; updated. Three warnings are not faults: closing Gemini's or Grok's form clears its line unless it succeeded, none of the reads a press waits for can fail without an answer, and the server joins a download already under way.

Round 6 (Opus): a form that is on its way was not seen by the guard, so Claude's late download question took the place of a ChatGPT or Meta form asked for after it. `frMayMoveToClaude` says no for a form on its way too now, and Meta's press is counted like the others. A ChatGPT sign-in still starting when Claude's Connect closes its form is over: it moves nothing, and the board is told to stop it. ChatGPT's Connect says "expanded" only once its form opens. Claude's own line stops clear of the bottom fade.

Round 7 (Sonnet): nothing new. The run after it was red on five of the page check's own cases, with the page right in each: two looked for something owed while Claude's line was in view, and one gave the board's answer 150 ms, which WebKit on Linux can use up in six frames. The check now keeps an answer back until it has looked, and follows Claude's line until it is in view. The run after that was red on one more expectation: ChatGPT's form opens with Claude's line in view above it, so the line has been seen and is not owed. The check now accepts that only when the line really is in view.

Round 8 (Opus): two things this branch did worse than main, both measured. A press of Claude's Connect stopped a ChatGPT sign-in that was under way and left its old line on screen; Liu Kang decided main's behaviour comes back before this ships (m10779), so the sign-in is left alone, and Claude's code step is still brought into view, as on main. A refused Claude code can leave the code field out of view while another form is open; that has its own card.

## Decisions on the rest of the card
- **An OpenAI form stays open after the step is left** (Gemini's, Grok's and Meta's close). It keeps holding Claude's box back on every visit until it closes: it is still the form the person was in.

## From a run: provider messages and the page (card, item 4)
- **Off another provider's form:** no. Grok's refusal, arriving after Gemini's form was opened, writes nothing and moves nothing.
- **Off Claude's code field:** yes, without the guard (the control moved the page 696 px in Chromium, 729 in WebKit). Fixed here.

## Checks
Run on 2026-12-17 on the code of 142ae45212 (after review round 2), Chromium and WebKit. The run on the final code is in the proof file beside this plan.

| What | Where | Result |
|---|---|---|
| `render-connect-linux-stuck-5449.js` (sections 8, 8b to 8f are new) | Mac | 294 of 294 |
| the same | Linux container | 294 of 294 |
| `render-firstrun-reasons-11254.js` | Mac | 202 of 202 |
| "Connected" stays in view after a held-back failure, Gemini and Grok, both sizes | Mac | in view in all 8 |

Every case of section 8 has its control, with the guard and the holding off: the form leaves the view, or is closed. The unit tests that touch these functions pass.
