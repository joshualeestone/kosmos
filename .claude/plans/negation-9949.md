# negation-9949: feedback triage, a negative answer after the problem word (kosmos#9949)

## Finished looks like
- A fixture of negated and non-negated lines sorts correctly, including the mixed case (engine/feedback-triage.test.js, "#9949").
- A bare answer to the form's question shows no nothing-is-broken candidate (the real store's two have more after
the answer and stay candidates, so the PR says Addresses, not Closes).

## What was live
The #4415 negation only looks back from a problem word. Lines that name the word first and answer after it
("Is anything broken? No.", "Broken: nothing today.") were candidates with "names something to change or fix (broken)".
Lines written the usual way ("Nothing is broken", "No bugs today") were already below the bar.

## Decision
Rewrite the answered span to "nothing wrong" before classifying only when (a) the label is made of a closed set of
words that ask whether anything went wrong, (b) the answer ends its clause or is followed by a time/scope word, and
(c) nothing comes before the label or follows the answer but scope or all-clear words (today, so far, all good,
thanks; scope words only in the clause of a nothing/none/zero answer, which governs it) or another such answered
question. Every other item scores exactly as on main.

Rejected, in the order tried:
- A label-length cap with a wh-question exclusion. Review 1: it dropped "Is the crash fixed? No." and "Upload broken:
  nothing in the logs.", and backtracked on runs of spaces.
- Rewriting whatever follows, then letting the rest decide (reviews 2 to 7). Each version let the #4415 clean rule
  swallow a real gap after the answer phrased in words the tool does not know ("sluggish", "Sync lags", "the colors
  are ugly"): the label's problem word was main's only safety net for those. Vocabulary patches (froze, had to
  restart, would love) lifted clean lines instead; a rest-is-clean check with contrast words still missed comma and
  short gaps. Removed.
- A neutral blank instead of "nothing wrong": same exposure, reached differently.

Cost, stated: the real-store shape "Anything broken: No. Everything I touched worked: <list>" stays a candidate, as on
main. Telling that list from a gap needs words the tool lacks. Five reviews in a row found a real report hidden by the
looser rules; a visible false positive is the cheaper error in an advisory digest.

Weakest part: whether Splinter's four lines of 2026-12-04 were bare answers (fixed) or answers with more after them
(unchanged). The collected store needs a token this computer does not have. What would change my mind: those lines.

## Evidence
- This computer's stored reports (31 files, 189 items): 0 flip. Both nothing-is-broken items there have more after
  the answer and stay candidates (see Cost). The collected store needs a token this computer does not have.
- Controls: every below-the-bar fixture clears the bar on main; the timing guard is red on the first pattern
  (506.7 ms vs 16), with the depth cap removed (326.8 vs 85.3 ms on the doubling check), and with `\s*` back after
  the delimiter on one run of 40000 newlines (777.1 ms vs 16).
