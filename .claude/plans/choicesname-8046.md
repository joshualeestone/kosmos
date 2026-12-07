# choicesname-8046: TalkBack names the permission card's other choices (#10329 review follow-up)

Kano's review of #10329 (A2), note 1: under Show details, TalkBack reaches the other options ("Yes, and don't ask again
this session") straight after the detail text, with nothing saying they are choices too. The iPhone names that group
"Other choices" (ChatChoices.swift, `ChoiceButtons(groupLabel:)`). Liu Kang m8692: its own small PR off the shell once
#10347 is in.

## Finished means

1. With Show details open on a permission card, the other options sit in one group TalkBack names "Other choices";
   closed, nothing new is there. Seen in the emulator's layout dump (content-desc on the group, its buttons inside).
2. A question's own buttons and the Allow/Deny row are unchanged (no label, no extra stop).
3. Gradle tests and build pass through the queue; challenge loop converges.

## Decision

The name is its own TalkBack stop, read once before the options. VoiceOver's `.contain` labels a group without a stop;
TalkBack has no such group label in Compose 1.7, and the alternatives (folding "Other choices" into the first option's
spoken words) would make one option read differently from the rest and repeat on every visit. Weakest part: one extra
swipe. Would change my mind: a TalkBack user preferring the folded form.
