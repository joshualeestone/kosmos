# pasteph-8333: a two-chunk message folded into one several-lines chip per chunk is ours (kosmos#8333)

**Measured 11-30 16:41Z on this Mac's board, load 77:** a 478-character room post, two 256-byte paste chunks, read before
the Enter as exactly two "[Pasted text #N +K lines]" chips in a box read empty before the paste. The delivery left it
unpressed ("box read as other"). The same post reached two agents' transcripts at 16:41:06.09 and 16:41:07.87. At idle,
Claude Code 2.1.333 keeps the same two chunks as text, so the fold is taken as load-dependent.

**Change.** engine/chat.js: multiLineFoldOfOurs counts a box as ours only when it is whole several-lines chips and nothing
else, exactly one per paste chunk (two or more), numbered in a row. The chip tie widens from "800+ characters" to
"800+ or two chunks+"; the one-line rule keeps its 800 floor inside foldedFromOurs. The after-Enter watch
(couldBeOurFold) gets the same widening, so a fold first seen after the Enter reads "other", never "sent".

**Rejected.** Counting any several-lines chip box as ours (a person's paste in the gap looks the same). A lone chip on a
one-chunk message (that IS what a person's paste looks like).

**Weakest premise.** The fold was seen once and not reproduced; what submitted that box with our Enter unpressed is not
known. Built strictly so a wrong reading leaves the message unsent.

**Residual.** Two pastes by people in the same gap, numbered in a row, on a 257 to 799 character two-chunk message read as
ours (before: 800+ characters and one-line chips only).
