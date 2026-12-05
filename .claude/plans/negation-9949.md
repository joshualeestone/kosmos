# negation-9949: feedback triage, a negative answer after the problem word (kosmos#9949)

## Finished looks like
- A fixture of negated and non-negated lines sorts correctly, including the mixed case (engine/feedback-triage.test.js, "#9949").
- A real day's digest shows no nothing-is-broken candidate.

## What was live
The #4415 negation only looks back from a problem word. Lines that name the word first and answer after it
("Is anything broken? No.", "Broken: nothing today.") were candidates with "names something to change or fix (broken)".
Lines written the usual way ("Nothing is broken", "No bugs today") were already below the bar.

## Decision
Rewrite the answered span to "nothing wrong" before classifying, only when (a) the label is made of a closed set of
words that ask whether anything went wrong, (b) the answer ends its clause or is followed by a time/scope word, and
(c) the rest of the item says nothing more (under three content words) or is itself a clean report with no contrast word.
Otherwise the item scores exactly as on main. For that rest check only, "everything (else / I touched) worked" and
"nothing new / else is broken" also read as clean, and a rest with a contrast word (but, except, though) never does.
Main's clean phrases for a whole item are unchanged (review 6: widening them hid gaps on items with no question).

Rejected, in the order tried:
- A label-length cap with a wh-question exclusion. Review 1: it dropped "Is the crash fixed? No." and "Upload broken:
  nothing in the logs.", and backtracked on runs of spaces.
- Rewriting whatever follows. Reviews 3, 4 and 5: the clean rule then cleared a real gap after the answer whenever it
  used words the tool does not know ("sluggish", "flaky", "takes forever"). Adding those words one review at a time
  (froze, had to restart, would love) lifted clean lines instead ("I would like to thank the team") and was removed.
- A neutral blank instead of "nothing wrong": the two real nothing-is-broken items would stay candidates on detail.

Weakest part: (c) leans on the clean-phrase list. A clean day described in words it lacks stays a candidate (the safe
direction). What would change my mind: a day's digest with a nothing-is-broken candidate whose rest is clean in a
phrasing the list misses, or a real report the rule swallows.

## Evidence
- This computer's stored reports (31 files, 189 items): 2 flip candidate -> below, both "Anything broken: No. ...";
  none flip the other way. A small sample: the fixtures, not this count, carry the kept cases. The collected store needs a token this computer does not have.
- Controls: every below-the-bar fixture clears the bar on main; the timing guard is red on the first pattern
  (506.7 ms vs 16) and with the depth cap removed (412 ms vs 16).
