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

## Review round 1 (Opus)

No BLOCKER: 140,000 generated keys in seven shapes, none taken under plain where main refused it; named keys and
assigned values still refused; no change for callers without { plain: true }. Three MAJORs, all ordinary links still
refused, fixed:
- Permalinks with a short path name (src, pkg, cmd, img, css and a few more) and words with y or four consonants in a
  row (nightly, landscape): the short names are allowed and not counted; y counts with the vowels inside a word, and a
  word may have four consonants in a row, not five.
- Dated paths (/2024/03/15/ and /2024/03/): read as one date, so the first one is free of the digit limit; marks may
  be up to 4 when words outnumber them 3 to 2 (how-we-scaled-our-postgres-cluster-to-10x).
- A slug ending in one id (Notion, Medium): allowed in round 1, taken out in round 2 (see below).
Tests fail on the code before; 8 of 8 mutants killed; the reviewer's 140,000 keys rerun after the fix, 0 through.
Left as a known limit: a Google Docs or Drive file id and a YouTube playlist id are random, so a file citing one is
still refused, as a random-looking credential is.

## Review round 2 (Sonnet)

One BLOCKER, in round 1's own change: a hex id after three words also let `datadog-api-key-<32 hex>` and a reset link
with a hex token through (about 9 in 10 of random 16 to 32 hex keys after three words, where main refused them). Round
1's note that this let through nothing main refused was wrong: main refuses hex with words in front. The allowance is
taken out; Notion and Medium links ending in a hex id are a known cost again (refused, named to the person). A test
holds the keys and the two links. No MAJOR: passphrases from a word list (3,000 per layout), random lowercase chunks and
the relaxed word test opened nothing; ordinary shapes still pass.

## Review round 3 (Opus)

No BLOCKER: 360,000 random keys in 18 shapes, 0 taken under plain where main refused them; real key formats (1Password
secret keys, TOTP seeds, bech32 keys, webhooks) fail on their own pieces; 105,071 engine lines masked the same with no
option as on main. Two MAJORs, ordinary links still refused, fixed:
- A site id with any other digit in the slug went over the 8-digit cap (Stack Overflow, The Verge and other Vox
  sites): one whole segment of 5 to 9 digits that is not a date is now free, like the first date. Unpadded /YYYY/M/D/
  was tried and taken out again: those digits fit under the cap, so it changed no result.
- Bill and figure numbers with 4 digits (hb1234), capitals with a number (PMC1234567), a capital with one letter (St)
  and three lowercase letters standing alone between slashes (pmc) are marks now; a real-estate link with a house
  number, ZIP and listing id passes with the free id. The lone-segment condition on three letters is a deliberate
  narrowing with no observable effect today (main never refuses a run of letters with no digits), so its mutant
  survives by construction.
The reviewer's 360,000 keys, and rounds 1 and 2's probes, rerun after the fix: 0 through. 7 of 8 mutants killed (the survivor is the lone-segment narrowing above). Known cost, added: links whose id is random (an Amazon
ASIN, Figma, LinkedIn, Spotify, a UUID, a Zillow id) are refused, as a random-looking credential is. NITs: the comment
now says what the word and mark rules do.

## Review round 4 (Sonnet)

No BLOCKER. One MAJOR, in round 3's own allowances: marks that carry 4 to 8 digits could stack (two `ab1234` or
`WHQB0179` pieces after a few words) or sit beside a free site id, so a random tail of about 50 to 64 bits passed where
main refused it (3,000 of 3,000, 1,632 of 1,632 and 643 of 643 in its three shapes). Fixed: a mark with 3 or more digits
is heavy; a run holds at most one, and none beside a free site id. The MINOR on stacking the free id, the free date and
a mark is closed by the same rule. A capitals-with-few-digits term was tried and taken out: main never refuses those,
so it changed no result. Tests fail on the code before; 5 of 5 mutants killed. Rounds 3 and 4's probes rerun: 0
through; the six random-id links stay the known cost; the round 3 ordinary links still pass. NIT: the comment names
every git word and says a mark's digits count toward the cap.

## Review round 5 (Opus), the code read as a whole

No BLOCKER. Wiring (all three backupscan.js calls pass plain, nothing else does), the cache under eviction, edge cases and
speed (linear; 1 MB inputs in 38 to 120 ms) are clean. Two MAJORs, ordinary slugs still refused, fixed:
- Common tech abbreviations and numeronyms (llm, html, sql, k8s, i18n, html5, gpt4o): a fixed list (ABBR), alone or
  with a 1 or 2 digit number. A shape wide enough for these (any 3 to 5 lowercase letters, or up to 5 letters before
  digits) was tried first and let 1,381 of round 3's random keys through; the list lets none.
- Mixed-case product and unit names (macOS, iPhone, eBay, OAuth2, 4K, 512GB, M3): a mixed-case piece whose letters
  read as a word, a unit in either case, and one capital with a number are marks.
MINOR, fixed: a plain number of 6 or more digits now counts as a heavy mark, so it cannot stack with a free site id (5
digits stays light, for a ZIP code). Left as known costs: a commit-sized hex after tree/commit/blob is free (hand-built
to carry a key); a few words fail the word test (strengths, rhythms; 279 of 210,483 dictionary words); 8x7B, an Amazon
id and a hex error code (0x80070005) still refuse their link. Every earlier probe reran: 0 keys through. Tests fail on
the code before; 9 of 9 mutants killed, including the two wider shapes.

## Review round 6 (Sonnet): converged

No BLOCKER, no MAJOR. About half a million generated keys (base62 and base58 split at random by -, _ or /, keys printed
in groups, ABBR entries used as key prefixes, the new mark shapes as carriers): 0 through, except lowercase base36 keys
cut by hand at letter and digit boundaries (about 0.01 to 0.1 percent), the residual named above. Callers without plain:
20,000 random texts masked the same as on main. Two MINORs, both left as known costs: an ordinary slug with two years
and another number (a tax folder for 2023 with 1099 in it) or with many product versions goes over the digit cap or the
mark limit and is refused; the ABBR list had two entries twice (cms, rss), now once each.
