# provreason-11254: when a provider's connection fails in first-run setup, the reason is in view

Addresses #11254.

**Finished looks like:** at 1280x720, 1024x640 and 390x844, from every scroll position measured on #11249, the sentence that says why ChatGPT, Gemini, Grok or Muse could not be connected is fully in view and clear of the step's bottom fade.

## The fault
Each provider writes its reason on a line under its own row, inside the step that scrolls. Nothing brought that line into view, so where it landed depended on how far the person had scrolled when they pressed Connect. For a ChatGPT sign-in at 1280x720 it was below the fold on an ordinary first try, and the person saw only the sign-in button come back.

## The change
- One helper, `frRevealReason(line)`: brings that one line into view with `scrollIntoView({ block: 'nearest' })`, on the next frame so it runs after the press's own focus moves.
- A scroll margin on the eight lines keeps them 44 px clear of the bottom edge (the fade is 32 px), as the Claude code row already has.
- Called where a failure is written: the ChatGPT handlers, the shared key and install handlers (Gemini, Grok), and a small `fail` beside `say` in the three sign-in drivers (Grok, Gemini, Muse).

## Decisions
- **Once per failure.** Most failures end the status reads. Where they go on (a Gemini or Muse sign-in stuck on a step, an expired Muse code, a refused Gemini code), it moves only for a reason not already shown in that wait, or a new refusal. A status read that gets no answer in between does not count as a change.
- **The line, not the box.** A box taller than the window can line up by its bottom edge and leave the reason hidden.
- **Nothing in Settings.** Its dialogs share the sign-in drivers; the helper acts only inside `#firstrun .fr-body`.
- **Claude's box is not touched.** It has its own helper, `frConnRevealCode` (#11249, #11253, Scorpion's). Agreed before building.
- **The person's own Stop brings nothing into view.** A Gemini or Muse sign-in the board reports as stopped without that press does: the person is still waiting on it, and the line says why it ended.
- **Rejected:** moving focus to the reason. It would take the cursor out of a key field the person is about to correct.

## Weakest part
If the person has scrolled on to read about another provider while a sign-in fails, the page moves back to the failure, once. Chosen on purpose, as #11249 did: they started it and it needs them.

## Checks
- The #11249 sweep again, on a throwaway 0.8.62 board with this change added to its page: 16 failures, three windows, 10 positions, 480 of 480 fully in view. Before the change: 306 of 480.
- `docs/browser-checks/render-firstrun-reasons-11254.js`, Chromium and WebKit.
- Taking out each call turned that failure's own arm red and no other: ChatGPT start, status, key, install; Grok sign-in; the shared key and install handlers; Gemini; Muse. Taking out the scroll margin turned 12 arms red; taking it from Gemini's install line alone turned that one arm red. Making Gemini or Muse reveal on every read turned its "left where they went" arm red.
- Changed but driven by no case: the ChatGPT install that fails after it started and its ten-minute limit, an expired Grok sign-in, a press with no key, a Muse new-code request that fails, a Gemini terms answer or Show-window press that fails, and Gemini's Windows sign-in.
- Stand-in answers only: no provider program, account or key. Not seen: Safari itself or a real phone.
