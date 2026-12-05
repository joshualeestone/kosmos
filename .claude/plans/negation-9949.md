# negation-9949: feedback triage, a negative answer after the problem word (kosmos#9949)

## Finished looks like
- A fixture of negated and non-negated lines sorts correctly, including the mixed case (engine/feedback-triage.test.js, "#9949").
- A real day's digest shows no nothing-is-broken candidate.

## What was live
The #4415 negation only looks back from a problem word. Lines that name the word first and answer after it
("Is anything broken? No.", "Broken: nothing today.") were candidates with "names something to change or fix (broken)".
Lines written the usual way ("Nothing is broken", "No bugs today") were already below the bar.

## Decision
Rewrite the answered span to "nothing wrong" before classifying, only when the label is made of a closed set of
words that ask whether anything went wrong, and the answer ends its clause or is followed by a time/scope word.

Rejected:
- A label-length cap with a wh-question exclusion (first version). Review 1 showed it dropped real reports:
  "Is the crash fixed? No.", "Upload broken: nothing in the logs.", and it backtracked on runs of spaces.
- Matching only the form's own question exactly. Agents paraphrase it ("Anything broken:", "Any errors?").

Weakest part: the word set is hand-written. A clean answer to a question phrased outside it stays a candidate
(a false positive, the safe direction). What would change my mind: a day's digest with a nothing-is-broken
candidate in a phrasing the set misses, or a real report the set swallows.

## Also in this branch
- "Nothing new is broken" joins the clean phrases (it cleared the bar on detail alone).
- Review 2: erasing the question's problem word exposed lines whose real gap has no problem word of its own
  ("the agent froze and I had to restart it", "the button does nothing"). Main kept them only because of the
  question's word. Added: froze/freeze/frozen/unresponsive, "had to restart/reload/kill" (not negated), "does
  nothing" (not "did nothing wrong").

- Reviews 3 and 4: rewriting to a clean phrase lets the #4415 clean rule clear a request that follows the answer,
  exactly as main already does for "Nothing is broken. Would love ...". Fixed for both forms: request wording counts
  as something to change. A test holds the answered form equal to the written-out form. Left: a complaint in words
  the tool does not know ("takes forever") after a clean opener is below the bar on both forms, as on main.

## Evidence
- This computer's stored reports (31 files, 189 items): 2 flip candidate -> below, both "Anything broken: No. ...";
  none flip the other way. The collected store needs a token this computer does not have.
- Controls: every below-the-bar fixture scores 1 on main; the timing guard is red on the first pattern (506.7 ms vs 16).
