# train85-april: iPhone build 85, train 1 (kosmos#9923 piece 1 + kosmos#9726 via PR #9729)

**Why a train:** Splinter, Fleet Builders 12-04 16:28: iPhone changes ride in trains, so the hosted Macs run the iPhone suites once. Baron, m9800 (12-04 17:1x): April opens build 85's train with her pastefile-9923 (18209dfac5). Kitty, m9805 (17:42), on Baron's word: #9729 (kosmos#9726) rides it too; Kitty closes #9729 when the train merges. Not in 0.8.47.

**#9932 (PR #9935) left the train, 17:55.** Its iOS 26.0 minimum makes ContentView.swift fail to compile on CI's Xcode 26.6 ("ui build (sample board)" red on #9935 alone, run 47443724502, and on this train at 498a9d6a50, while #9729 alone passed the same job). Angel's call, agreed (m9812): drop it from the train; Angel brings it back as its own PR once it builds on 26.6. #9935 stays open and is not closed by this train.

**Finished looks like:** one pull request whose iPhone jobs are green, carrying the two pieces unchanged from their own reviews, on current main.

## The pieces
| Card | What | Reviewed on | Commits here |
|---|---|---|---|
| #9923 piece 1 | Both composers hold a pasted phone file address (file:///var/mobile/...) on the first Send with a line pointing to + and Files, and send it on the second | pastefile-9923, 8 blind rounds, converged | 12, cherry-picked from 18209dfac5 |
| #9726 (PR #9729) | The iPhone a11y scroll UI test's sample reports where the list started, its target, height, content and whether it is on screen, so the next flake names its cause (DEBUG only; the stall-timing fix itself was withdrawn in its review 1) | stallstart-9726, its own loop, converged | 6, cherry-picked from ea1f04f0f1 |

Both cherry-picks applied with no conflict onto origin/main 17590be146 (#9729 was rebased onto that same main by Kitty).

## Where the pieces meet
- Files: none in common. #9923 touches ios/Kosmos/BoardLogic.swift, ChatView.swift, RoomView.swift, ios/LogicTests/main.swift and its plan files; #9726 touches ios/Kosmos/ChatList.swift, ios/KosmosUITests/A11yScrollUITests.swift and its plan files.
- Behaviour: #9726 changes only what a DEBUG-build UI-test sample reports from ChatList and what the test prints; nothing a person sees. #9923 adds no `#available` check and no API newer than iOS 16, so it does not depend on the deployment target.
- What the train adds: this plan, its proof, and review edits that are prose only (the #9923 plan names the double-tap limit, two more spellings that are not held, and that the paste was seen on iOS 27 only) plus one Swift comment in ChatList.swift (the `Int(exactly:)` comment names the fields it covers).

## Weakest premise
That two diffs with no common file cannot interact. The one shared surface is the build: both must compile in the same target on CI's Xcode 26.6. Each piece's own CI compiled it alone; the train's CI compiles them together.

## Not yet measured
#9923's paste behaviour (a file pasted as its file:///var/mobile/... address, the file dropped) was seen on an iOS 27 simulator only. Piece 2 of #9923 starts by repeating it on an older simulator. The hold itself is a plain string check, and a second Send always goes, so it is safe either way.

## Proofs
The proof committed earlier on this branch covered a train that held #9932; the branch was rebuilt without it (old head 498a9d6a50), so this branch's review was run again and train85-april-pre-challenge.md is rewritten at the end of that loop. The pieces' own proofs (pastefile-9923-pre-challenge.md, stallstart-9726-pre-challenge.md) come with their commits on purpose, as the record of each piece's review.

## Validation
CI's ios workflow (logic tests, simulator build, the UI build and both UI jobs) on GitHub's hosted Mac, once for both. Nothing iOS is built on this Mac (focused validation rule, Splinter 11-30); a local typecheck is not a substitute for CI's Xcode.

## Back-out
Each piece's commits are listed above, so a real red can be traced to one card and reverted alone.
