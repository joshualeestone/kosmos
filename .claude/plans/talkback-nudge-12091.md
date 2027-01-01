# kosmos#12091: the first TalkBack swipe lands on a long message whose foot is showing (Android)

Built on #12087 (`talkback-tall-12087`, PR #12092).

**Problem.** A chat opens with its newest message's foot in view. If that message is taller than the screen, the first TalkBack
swipe left from the message box nudges the list and leaves focus on the box. The second swipe lands.

**What happens.** TalkBack asks for the message to be shown in full. Compose 1.7.3 asks the list for the smallest scroll that
lines up one of its ends: a small one, which still cannot show it in full. The list answers that it scrolled, and with that
answer TalkBack does not move its focus (the same answer as #12087's scroll by 0).

**Change.** `noEmptyScrolls(list)`: a scroll after which one item still covers the whole list is made and answered "no". Chat and
room lists. Scrolls among shorter items are answered as before. So is a page scroll, which accessibility services ask for with the
same action: Compose makes it exactly the list's height less its content padding, and it is told apart by that length.

**Rejected.** Refusing that scroll without making it. It cures the first swipe as well, but a file card cut off at the edge of
the same tall message asks the same way, and stayed cut off (measured: the last card in 2 of 2 positions).

**Measured** (Android 15 emulator, TalkBack 15, the three builds in the same runs)

| | #12087's fix only | Refuse | Scroll, answer no (chosen) |
|---|---|---|---|
| Foot showing, first swipe left lands: chat | 0 of 11 | 11 of 11 | 11 of 11 |
| Same, room | 0 of 3 | 3 of 3 | 3 of 3 |
| A card that starts half hidden is shown whole | 2 of 2 | 0 of 2 | 2 of 2 |
| Left from the first card to the long words above it | 2 of 5 left the list for the header; 3 of 5 landed after a jump to line 1 | 5 of 5 | 5 of 5 |

Short messages, tables, and messages already filling the screen: the same stops in the same order on all three, 3 tries each.

**Weakest part.** Once in 11 tries the chosen build's third swipe left went back to the long message; 0 of 11 on each of the other
two. Not seen in the 8 tries made to repeat it, cause not known. A swipe again moves on.

**Page scrolls.** Tested through the accessibility provider, both ways in the chat and back in a room: claimed, and the list moves.
On the emulator: inconclusive. TalkBack often ignored the drawn page gesture on every build, the old one included, so that run
says nothing either way.

**After that fix** the first swipe was measured again on the final build: 3 of 3 in the chat, 3 of 3 in a room. The file card and
short message rows above were measured on the build before it, which differs only in how a page scroll is told apart.

**Left out.** The permission details and unsent-messages boxes: they have no list to ask, and keep #12087's rule.
