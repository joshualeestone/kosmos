# codeview-11424: what #11324's review left, in first-run setup's provider step

Addresses #11424. Built on formhold-11324 (PR #11425), which is not yet in main: this branch is rebased onto main once #11425 merges, and only then pushed.

**Finished looks like:** every item on #11424 (the card body, its "Done when" and the three smaller things) is either changed with a check that goes red without the change, or measured and written down on the card; the page check and the unit tests pass on this Mac and in Linux; the review loop has converged.

## The changes
1. **A refused code with another form open (the card's title).** "Use code" in Claude's box is the person working there, so the answer to it (a refused code) is brought into view even with Gemini's or Grok's form open, once. `frConnSubmitCode` sets `FR_CLAUDE_OWN_CODE` to `'sending'` on the press and to `true` once the board has received the code ("Code sent."), unless something ended it meanwhile; a reveal while it is `'sending'` neither moves the page nor uses it; `frRevealClaude` reads it through `frClaudeOwnCode()`, which forgets it at once. It ends: on a press, or the cursor, in the other form (`frClaudeOwnCodeEnd`, on `pointerdown` and `focusin`); on any provider's Connect (`frProviderPressed`); on a send the board answers with an error, or that never reaches it; and on a paint past the code (connected, stuck, over). It outlives `signin-completing`: the board says that as soon as it has typed the code, and a refused code comes back about six seconds later as `signin-awaiting-code` with a reason (`engine/connect.js`, the `awaiting-code` arm). It lifts only the open-form part of `frMayMoveToClaude`: not while setup is closed or another form is on its way.
2. **A ChatGPT sign-in started again by its own button** ("Sign in" in ChatGPT's step) no longer carries the mark of an earlier press of Claude's Connect (`frCollapseProviders.left`). That button passes no press, so before this a mark left by Claude's press made `frLeftSignIn()` true for a sign-in the person had just started themselves, and Claude's box could move the page off ChatGPT's step. `frOpenaiSubStart` clears the mark.
3. **The download question leaves a ChatGPT sign-in under way alone** (`frClaudeConfirmOpen` passes `frOpenaiSubRunning()` to the collapse), as Claude's Connect without a download has done since #11324.
4. **Gemini's or Grok's Connect, passed by a later press** (Meta's, say) while its read was on its way, now opens nothing and closes what it started (`frKeyedConnect` returns when `frProviderAnswered(press)` is false), as ChatGPT's and Meta's already did. Before, both forms opened: Meta's Connect counts a press (`frProviderPressed`) but does not collapse Gemini's or Grok's panel, so `FR_KEYED_GEN` did not move and the late answer opened its form. Measured: with this change taken out, "gemini then meta" fails with both forms open.
5. **A code step (or a failure) held back, then a refused Cancel:** the Cancel line used to take its place as the one thing owed, so closing the form showed the line and not the code field. `FR_CLAUDE_OWED_CODE` keeps what the box owed under the line; when the form closes it is brought into view, then the line (the line last, so it is the one in view if both do not fit). Only while the box still says what was held back. The line scrolled into view alone is not the box seen: `frClaudeInView` asks for the box too while something is kept under the line.
6. **The comment beside `frRevealClaudeLine`** said Claude's line is gone once the step is left. Measured: a refused Cancel's line is gone, "We could not start connecting" stays. The comment now says that; the line itself is not changed.

## Decisions (each reversible in one change)
- **Item 3, the download question:** leave the sign-in alone. It finishes on OpenAI's page; stopping it undoes what the person is part way through there. Rejected: stopping it (main's behaviour), which keeps one panel open at a time. The cost: the question and ChatGPT's step can be open together, as the code step and ChatGPT's step already can. What would change my mind: Josh or Liu Kang preferring one open panel over the sign-in.
- **Item 5:** code step first, then the line. Rejected: the line only (main), which leaves the field the person still needs out of view; and the code step only, which hides why their Cancel did nothing.
- **Item 6:** correct the comment, not the line. Clearing "We could not start connecting" on leaving the step is a behaviour change the card does not ask for, and the line is the last result of the person's own press.

## Weakest part
`FR_CLAUDE_OWN_CODE` ends on a press or a focus inside the other form. A form that takes focus by script (a provider's own step moving focus) also ends it, so the refused code is then held back as before #11424. That errs toward #11324's rule (leave the open form alone), the safer side, but it is read from the code, not measured. The other way round: the mark lasts until the next reveal of Claude's box, whatever brings it. After a code the board has, the next reveal is normally the refused code's (the `signin-completing` paint reveals nothing), but "once" means one reveal, not one answer to that press.

## Checks
- `docs/browser-checks/render-connect-linux-stuck-5449.js`, new cases:
  - 8a: a refused code with Gemini's form open, at every height the code field can have, 390x844 and 390x500. CONTROL with the press not counted: the field is lost at some height. With the cursor in Gemini's form: that form stays where it is.
  - 8a2: a code step held back, then a refused Cancel, at 390x500 (in a taller window nothing is held back, so it cannot tell). CONTROL: only the line comes into view. The Cancel line is gone on coming back.
  - 8a3: "We could not start connecting" is still there on coming back, with and without Gemini's form open.
  - 8f "chatgpt under way, a download first" and "gemini then meta".
- `server.connect.test.js`: the one-time mark (press, a second reveal, cursor in the form, a press in or outside it).
- `web.provider-collapse.test.js`: Connect and the download question ask whether a ChatGPT sign-in is under way; the reveal asks what the press left; a sign-in started again clears the mark.

Every check of a change on this branch was run red with that change taken out (the controls are listed in the PR). The `frConnectStart` half of the provider-collapse test guards #11324's behaviour, which this branch does not change, so it has no such control here.

## Measured on this Mac (2026-12-17, queued runs; numbers in the PR)
- The page check passes in Chromium and WebKit. WebKit page loads time out at varying points in some runs tonight, with and without this branch (#11459); 8a, 8a2, 8a3 and "a download first" have passed in WebKit; "gemini then meta" had not run in WebKit on this Mac, because the runs that had it stopped on such a timeout first.
- In Linux (node:22-bookworm-slim, Playwright 1.62.1) at c48ce6f1c6: 336 of 336 passed, Chromium and WebKit, "gemini then meta" included. The pre-PR validation passed on the same head (4986 tests, 0 failed).
