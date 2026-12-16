# oneshow-11256: a failed ChatGPT or Gemini connection moves the first-run page once, and two missing checks

Addresses #11256 (follow-ups from the review of #11255, #11254). Built on #11255's head dcb8a611b5; only this branch's own commits go onto main.

**Finished looks like:** each failure brings its reason into view once and then leaves the page where the person has it; a ChatGPT status answer that arrives after its sign-in is over or replaced changes nothing; and a check goes red when any one of those lines is taken out, when the first-run guard is taken out, or when the refused-code reveal is taken out.

## The faults, measured at dcb8a611b5
1. **Gemini, Show the sign-in window fails.** The press's answer and the next status read say it in different words, so the page moved for both.
2. **ChatGPT, status reads slower than 1.2 seconds.** Two are out together. Both said the sign-in failed and both moved the page. Worse, a late answer about an earlier sign-in ended a newer one, in first run and in Settings (12 of the 13 new node tests fail on the old page).

## The change (web/index.html)
- `acctOpenaiSubWatch` and `frOpenaiSubWatch`: after the fetch, and again after the body is read, an answer whose sign-in is no longer the current one is dropped. Grok's and Muse's watchers already do this.
- `agySubDriver`: the stuck reasons already shown are kept on the driver as a set, so a Show press and the status reads share them. Both now say the same sentence for a window that did not open. Whichever comes first brings it into view. A later press that fails is brought into view again: the person just asked.
- `showWindow` says nothing once the step was left or another sign-in began, as `agreeTerms` already does.

## Decisions
- **A set, not the last reason.** After a Show press the board never answers, the next read gives the older stuck reason back; with only the last one kept, that moved the page again.
- **One sentence.** The status read's sentence is the longer one. If the press said the short one, the line would grow after it was brought into view, and its end could sit under the fade.
- **Settings' ChatGPT watcher too.** The same fault, and the same two lines.
- **The refused-code reveal stays.** The card asked whether the cursor going to the code box already does its job. It does from most places, which is why no check caught its removal. When the person has scrolled just past the line the box is already in view, the cursor moves nothing, and the refusal stays hidden: at all three sizes, in both engines.
- **The Settings arm counts requests to move, not scroll positions.** Nothing in that dialog scrolls today, so a position would pass with the guard taken out.

## Weakest part
If a press fails and the person presses Show again before the first answer is back, both answers can move the page. Two presses, two answers; left as is.

## Checks
- `web.oneshow-11256.test.js`: 13 tests, the page's own functions with every answer released by hand.
- `docs/browser-checks/render-firstrun-reasons-11254.js`: new arms, Chromium and WebKit. Taking out each line turned its own arm red and no other: the first-run guard (6 arms), the refused-code reveal (6), the Show change (6). On the old page the ChatGPT and Show arms are red (12).
- Stand-in answers only. Not seen: Safari itself, a real phone, a real sign-in.

## Found on the way, not changed here
Settings' Add a provider dialog cannot scroll, so in a short window its top and bottom are cut off. Filed separately.
