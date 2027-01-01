# dmholdci-12098: render-dm-picture-hold-11094 passes when it is the first check in a Linux job (kosmos#12098)

## The finding

Mona Lisa, PR #12096 (store badge only): render-dm-picture-hold-11094 ran first in browser-checks shard 1
(job 164376747078) and failed both attempts. On #12054 it passed only on its retry.

## What was measured (hosted ubuntu, branch bcmeasure-12098, never merged)

| pass | run | arm | result |
|---|---|---|---|
| 1 | 53087202974 | cold (the check alone) vs warm (render-file-preview-4930 first), 6 each | cold failed its first attempt 6/6, warm 0/6 |
| 2 | 53088362313 | two animation frames after every wait (the #12074 fix), cold, 10 | 10/10 failed twice: frames on the short waits let pictures load before the reader parked |
| 3 | 53089428483 | two frames only after the long DELAY waits, cold, 10 | 9/10 still failed the WebKit first-page control |
| 4 | 53090441200 | resource timing at that control, cold, 6 | first picture requests start at 2.8 to 4.3 s page time on WebKit's first page, 0.8 to 1.4 s on later pages; all loaded within 1.5 s after the fixed wait |
| 5 | 53092159195 | this fix, cold, 10 | 10/10 passed, first attempt |
| 6 | 53092804423 | this fix with the page's picture hold removed (`__watchPictures` returns at once), cold, 3 | all 3 failed both attempts, about 33 Chromium and 16 WebKit #11094 failures each, every CONTROL passed |

## The fix

In every direct-conversation arm, at the control that failed in WebKit (anchoring off, 400 px: the pictures above the reader load and grow by more
than a screen), keep the fixed `DELAY * 4` wait as the minimum, then wait up to 10 s more until 2 pictures above the
reader have loaded, the count the control checks (its height half follows from two loaded pictures with today's fixture). The pictures are `loading="lazy"`, so the wait is for
those pictures only, never for every picture. Only WebKit's first page needed it; on every other arm the pictures are already in and the loop ends on its first read.

## Rejected

- Two frames after every wait: measured worse (pass 2). The short waits must stay short, because the room controls need
  the reader parked before any picture loads.
- Two frames after the long waits only: measured no better (pass 3). This is not the rendering-update effect of #12074.
- A throwaway warm-up launch: hides the cause and costs a launch per run; Splinter asked for what settles it (12-31 18:04,
  on #12074).
- Adding the check to the PR allowlist: not in this card.

## Weakest premise

Chromium's hidden-then-shown assertion failed cold once in pass 1 (and in Mona's job), and not in pass 5's 10 runs.
Ten runs make a Chromium rate of 1 in 10 unlikely but not excluded. If it comes back, it is a second cause and a new card.

## Tests

- web.picture-hold-11094.test.js 27/27, browser-checks-reason-grep.test.js 7/7.
- pre-pr once after the review converges.
