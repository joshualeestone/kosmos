# kosmos#12118: mask binaryClean's views in parts under secretmask's cap

## Finished looks like
A binary with a view of more than 8 MiB (secretmask's MASK_TEXT_MAX since kosmos#12112), with every view at most
16 MiB and no printable run over 4 MiB (#12108's MAX_RUN), is checked, and stored when it holds nothing. A value
secretmask finds on the whole view is still found when its find spans at most 64 KiB of non-whitespace and at most
half a part (4 MiB) in length, wherever the part boundaries fall, except as listed under Given up; beyond that is a
stated trade-off. A binary with any view over 16 MiB is refused as not checked, before any masking. (A view can be
longer than the runs: the joined views also glue short pieces.)

## Stack
Built on main, which has #12108 (MAX_RUN) and #12112 (PR #12116, PigeonPete, merged 2027-01-01 as d1847d226a). This
branch changes no secretmask code.

## Design
- `maskBatches(s, max, overlap)`: a view within `max` is one part. A longer one is cut into parts of at most `max`;
  a part ends after a line break where one is in reach (runs stay whole), else at `max` (a joined view is not capped
  per run, so one run can exceed a part). Each part after the first starts with the text before it back to at least
  `overlap` characters that are not whitespace (JS \s in latin1), never more than half a part, then back to the
  previous line break when that is within `overlap` more.
- Overlap 64 KiB. Why it is enough: secretmask reads across line breaks (normalisedCopy joins a key broken over up
  to three line breaks; the held-value walk joins pieces), and binaryClean joins runs with line breaks, so a find can
  span two runs. The longest reach of any rule is private_key's (BEGIN, up to 12,000 characters, END: about 12,100);
  the split walks count their reach in characters that are not whitespace, reset at each matched piece, and the
  key-characters copy drops spaces and up to three line breaks. So the carry is counted the same way (review 2: a
  value split around a blank stretch longer than 64 KiB was carried as blanks only, and missed). Any stretch holding
  64 KiB or fewer non-whitespace characters, and at most half a part long, is whole in some part (tested with small
  sizes, every window).
- Every rule in secretmask looks at nearby text; none depends on the whole call. The one per-call limit is the
  search budget (split_search_limit), which each part now has on its own: a view that ran out of budget as one call
  can finish in parts. That is a wider check, not a narrower one.
- KEY_OPEN (a bare private-key opening) is still tested on the whole view, as before.
- Every view is measured before any is masked (review 1: a joined view can be longer than the runs views, and the
  per-view check masked the earlier views first, seconds of work before the same refusal).
- Cap: a view longer than MAX_VIEW = 2 x MASK_TEXT_MAX (16 MiB) throws TEXT_TOO_LONG before any masking, which every
  caller reports as not checked (scanFile's catch; pdfScan maps any throw to WHY.unchecked; officeScan to unchecked;
  the late-PDF second look refuses on any throw, kosmos#12108).

## Measurements (this Mac, node, --max-old-space-size=1024, one value held, scanFile on n MiB of 42-character lines
after NULs)
| runs | result | time | peak RSS |
|---|---|---|---|
| 7 MiB (one part, as before this change) | store | 8.0 s | 1.39 GB |
| 9 MiB | store | 9.8 s | 1.58 GB |
| 12 MiB | store | 14.3 s | 1.33 GB |
| 16 MiB | store | 18.4 s | 1.31 GB |
| 47 MiB (no cap, measured before the cap was added) | store | 55.9 s | 1.57 GB |

Memory stays flat (one part at a time). Time is about a second a MiB. On main before #12112, 16 MiB or more of runs
with a value held ran out of memory (PigeonPete's measurement); with #12112 alone, anything over 8 MiB is refused.

## Decided
- Cap at 16 MiB, not unbounded. The backup snapshot scans a file in one synchronous call on the board's thread
  (engine/backupsnapshot.js caps text files at 4 MB for exactly this reason). Unbounded, a 47 MiB binary froze the
  scan for 56 s. 16 MiB measured about 18 s on ordinary text (denser text or more held values take longer), about twice today's 8 s for a 7 MiB binary, and is likely to cover
  the one file PigeonPete found in the band (11.2 MiB of runs; its largest view, joined views included, was not measured,
  and it is refused if that is over 16 MiB). The times are for one whole scanFile call on that shape (four views; review 7 corrected "per view"): a PNG adds views,
  and a PDF or office file can call it many times. The data-export scan worker also runs this scan, with 60 s a file and two
  restarts (engine/dataexport.js SCAN_WAIT_MS, MAX_RESTARTS): a 16 MiB view of dense text with many held values
  was not timed, and one over 60 s is ended and left out (the safe side; review 6). On a view that is mostly blanks each carry reaches half a part, which can
  more than double the text masked (review 5; review 8 reasoned about 2.25 times at 16 MiB, not measured).
- Rejected: batching with no overlap (a split value at a boundary is missed: reproduced in the test, fails at overlap 0).
- Rejected: cutting the overlap forward to the next line break (the first version): it made the overlap shorter than
  64 KiB and a window across the boundary could be missed (the window test failed).
- Rejected: an overlap counted in raw characters (round 1 to 2): a split around a blank stretch went unseen.
- Rejected: collapsing long blank runs before batching (review 2's other option): it changes what every rule sees
  on every part, where counting the carry changes only how far back the carry reaches.
- Parts of a split view are masked with maskUncached (review 5): they are not masked again, and caching them evicted
  the board's stored rows (kosmos#11911). A view in one part keeps mask()'s cache as before.
- A file with no NUL has identical views (noNul equals the bytes), so its parts are masked twice; skipping a view
  identical to an earlier one would halve that, left for later (review 6), as it is the same on main.
- Rejected: returning false on the cap (the PDF and office readers would report "looks like a password").

## Given up, stated
- A binary with more than 16 MiB of printable text in any view is still refused as not checked (as with #12112 alone
  over 8 MiB). PigeonPete's two 49 MB tars (47 MiB of runs) stay refused; they crashed the board on main.
- A cut inside a line (a joined view with no line break for 8 MiB, or a carry starting inside a run over 128 KiB)
  gives rules anchored on a word edge a false edge (xpassword=... read as password=...). That is expected to add a
  refusal ("shaped like a credential"), not to miss a secret (long_token chunks a run of over 600 characters from where
  its match starts, so a part starting inside a run over 128 KiB can chunk it differently; contrived); #12112 alone refused all such files as not checked.
- A value split around more than half a part (4 MiB) of whitespace alone, or spread in pieces over more than 64 KiB
  of non-whitespace, is not found across a part boundary. Both need contrived padding.
- A carry stops at its 64 KiB-th non-whitespace character, so a find that needs the blanks before it can lose them
  in the carried copy. Contrived.
- The exact boundary (a view of exactly 16 MiB is checked) is not tested through binaryClean: it costs about 18 s.
  16 MiB + 1 throwing is tested.

## Weakest premise
That real secrets are never spread over more than 64 KiB of non-whitespace. The rules with a fixed reach fit inside
it (private_key, about 12,100 characters); a held value's match reaches its own length, and a held file can be up to
64 KiB (its encoded forms two to three times that), though each of its lines is also held on its own (review 6); the split-key walks reset their reach at each piece, so their total reach
is unbounded (review 3) and 64 KiB is a trade-off against contrived spreading, not a bound (review 2 showed raw
characters were the wrong measure). A new fixed-reach rule longer than 64 KiB would need BATCH_OVERLAP raised. What
would change my mind: a realistic file where the whole view finds a value that no part finds.

## Tests (engine/backupscan-maskbatch-12118.test.js)
- maskBatches on text that is nearly all blanks: parts within the limit, a bounded count, the end reached. The
  mutant floor = 0 (no half-part limit) looped forever before review 7; maskBatches now throws TEXT_TOO_LONG when a
  part adds nothing, so the mutant fails the test at once ("made no progress").
- maskBatches: one part within the limit; parts within the limit, every 150-character window (each position) whole in some part with
  parts of 1,000, a run longer than a part; parts end at line breaks.
- A held value split across two runs at a part boundary: found with the overlap, missed with none (control), found as
  one text.
- A held value split around 3,000 characters of blank lines at a boundary: found; a carry of 1,024 raw characters
  misses it (control); the raw-counting mutant fails it.
- Through binaryClean: the same split at the real 8 MiB boundary of a 9 MiB binary is found; the halves apart are
  stored (control). Mutant BATCH_OVERLAP = 0 fails it.
- 9 MiB binary stored, and the mask cache does not grow across it (review 8; the always-cached mutant fails it); a
  key in its last part refused.
- A binary whose runs views are 12 MiB and whose joined view is over 16 MiB throws in under 4.5 s (about 0.7 s; the
  per-view mutant took 6.6 s and fails it). A timing check: on a machine much faster than this one the mutant
  could pass it; a mask-call counter was not added, since binaryClean binds mask when the module loads. The
  other way, the correct code takes about 0.4 s to 0.7 s here, so a false red needs a runner six or more times slower. maskBatches refuses max <= 2 x overlap (the half-part limit would cut the overlap short).
- 17 MiB binary throws TEXT_TOO_LONG, scanFile not checked; a view of 16 MiB + 1 throws.
  Mutant MAX_VIEW = Infinity fails both.
- engine/secretmask-bounded-12112.test.js: its "9 MiB left out" test now expects store (this card's point).
