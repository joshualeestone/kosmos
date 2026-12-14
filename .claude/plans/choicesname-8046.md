# choicesname-8046: TalkBack names the permission card's other choices (#10329 review follow-up)

Kano's review of #10329 (A2), note 1: under Show details, TalkBack reaches the other options ("Yes, and don't ask again
this session") straight after the detail text, with nothing saying they are choices too. The iPhone names that group
"Other choices" (ChatChoices.swift, `ChoiceButtons(groupLabel:)`). Liu Kang m8692: its own small PR off the shell once
#10347 is in.

## Finished means

1. With Show details open on a permission card, a line TalkBack reads as "Other choices" (a leaf with only words, so
   its own stop) sits just before the other options, inside one traversal group with them; closed, it is not there, and
   a question has none. Seen in the emulator's layout dump: the label node is a leaf, the next spoken node is the option.
2. A question's own buttons and the Allow/Deny row are unchanged (no label, no extra stop).
3. Gradle tests and build pass through the queue; challenge loop converges.

## Decision

The name is its own TalkBack stop, read once before the options. VoiceOver's `.contain` labels a group without a stop;
TalkBack has no such group label in Compose 1.7, and the alternatives (folding "Other choices" into the first option's
spoken words) would make one option read differently from the rest and repeat on every visit. Weakest part: one extra
swipe. Would change my mind: a TalkBack user preferring the folded form.

The stop is a one-pixel leaf that only speaks, before the options, inside a traversal group: Compose 1.7.3's
isScreenReaderFocusable is true for an unmerged leaf with words, false for a labelled container holding buttons (read
from the bytecode in review). Not done: the iPhone also names a question's buttons "Choices"; Android leaves them
unnamed, as before, since a question's words already say they are choices and a stop there would be one more swipe on
every question.

Costs, kept knowingly: TalkBack's focus box on the label is a full-width hairline (the line has no other shape to
draw), and nothing in the unit suite checks the stop. The repo has no Compose UI test harness (no ui-test dependency),
and adding one for one label is beyond this follow-up; the emulator run checks the label node is a leaf, sits before
the options, and is absent when Show details is closed and on a question (android/evidence/choicesname-8046). A
Compose upgrade that changed how a leaf with words is focused would show there, not in Gradle.

## Verified

- Gradle `:app:testDebugUnitTest :app:assembleDebug` through tools/queued-heavy.sh at 4d8eba7f43 (the last code change,
  2026-12-07 09:0x CST): TALLY 729 tests, 0 failures, 0 errors, 0 skipped.
- Emulator, same queued turn: the label leaf before the option with Show details open (default and 1.5x text), absent
  when closed and on a question; FATAL 0. android/evidence/choicesname-8046 (with the layout dumps).
- Not run: TalkBack switched on. Observed: at default text the leaf is 12 x 2 px, at 1.5x full width (not explained).
