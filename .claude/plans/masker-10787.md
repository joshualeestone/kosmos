# masker-10787: teach the random-run rule the shapes that are plainly not keys (kosmos#10787)

## Problem

The secret masker's last rule (`long_token`) reads any long run of letters and digits that looks random as a key.
URL paths and slugs such as `docs/garden-tools-erc20-guide-2024` or `/commits/3f9a1c7` match it. The backup scanner
treats a hit as a secret and leaves the whole file out. Measuring #10780 on real files found citations and links doing
this in PDFs and office files that hold no key.

Splinter (05:48): do not weaken the rule; teach it the few shapes that are plainly not keys. Check every caller, and
where hiding too much costs nothing, keep the old rule. Measure on the 610 PDFs and 1,289 office files, then Renet
attacks it once.

## Change

- `mask(text, { plain: true })` asks for the narrower rule, and the cache key includes the option. With no option the
  masker behaves exactly as before.
- With `plain`, `plainShape(run)` runs before `looksRandom`. Its doc comment in `engine/secretmask.js` lists the
  shapes it accepts:
  - pieces are split at `/`, then at `-` and `_`;
  - each piece must be a word, a word with a short number, a mark, a number, a date, or a git word followed by one
    commit id;
  - there are limits on digits (8), on marks (at most 2, and fewer than the words) and on dates;
  - a run needs at least two words.
- Every named key rule (GitHub, AWS, Stripe, private keys and the rest) still runs before this one, so a known key
  shape is refused whatever its surroundings.
- `engine/backupscan.js` passes `{ plain: true }`. Once the office and PDF readers (#10780) are on main, they pass it
  too.

## Callers checked

Only the backup scanner uses `plain`. These keep the old rule, because hiding a link there costs nothing:
deliverystreak, win32streamstate, repohistory, diagredact, hostedguide, and the server's phone and guide text.
backupsnapshot already excludes `long_token`.

## Review: Renet's attack

Renet found five keys that passed under `plain`. All are now refused:
- marks are capped, and must be fewer than the words;
- only the first date is free of the digit count;
- one commit id is allowed per run, and only after a git word;
- git words do not count as words.

Controls hold.

## Measured

With the plain rule in the backup readers (the #10780 PDF branch plus this masker):

| Files | Taken | Refused | Notes |
|---|---|---|---|
| 610 PDFs | 494 | 87 as secret, 15 as too big | 481 taken with the old rule |
| docx | 199 | 6 | |
| pptx | 33 | 3 | |
| xlsx | 1,036 | 4 | |

8 PDFs moved from secret to too big; they are refused either way.

## Weakest premise

A key cut into pronounceable lowercase pieces with `-` or `/` between them passes as a slug. Every random key format
we know is either named by an earlier rule or does not split into vowel-bearing words of 3 or more letters.

## Tests

`engine/secretmask-10787.test.js`:
- the slugs, paths and commit links found in real files are kept under `plain` and masked without it;
- Renet's five attacks are masked;
- each limit has one string that breaks only that limit.

All 18 mutants are killed (11, then 7 for the limits).
