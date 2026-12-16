# filecard-11211: the iPhone app type-checks on Swift 6.4.4 again (kosmos#11211)

## Done when
`swiftc -typecheck` over ios/Kosmos exits 0 on Mortals (Swift 6.4.4), reports a planted error again, and nothing changes
on screen or in VoiceOver.

## Decisions
- FileCard's one large expression is three parts: the row, the spoken state and the spoken hint. Same modifiers in the same
  order, same words.
- Rejected: a compiler flag. Raising the solver's limit did not help (the card), and it would have to reach every caller.
- Weakest premise: Xcode's own build on 6.4.4 was not tried; the hosted Macs build it.
