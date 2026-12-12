# iostools-batch: four iPhone tool and test changes in one pull request

Every change under ios/ or to the iPhone workflow needs a full iPhone UI run on hosted Macs before it merges. These four
change no line the app ships, so they share one run. Each was reviewed on its own branch; its plan and review record are
beside this file.

| was | card | what it does | plan |
|---|---|---|---|
| PR #10058 | kosmos#9727 | a hand-run check of the iPhone sign-in against the real server, no simulator | signinlive-9727.md |
| PR #10317 | kosmos#9919 | 8 re-opens in place of 20 (since the 12-12 rebase only this: main's #9864 already runs the class on the UIKit list) | talluikit-9919.md (its move and its two controls were dropped on the rebase) |
| PR #10315 | kosmos#10311 | the flake counter reads pull request runs and every attempt | flakyprs-10311.md |
| PR #10400 | kosmos#8993 | iPhone logic builds on our own runners can be kept to one at a time; nothing changes until a variable is set | iosone-8993.md |

## Finished looks like
- The pull request's UI run is green, and its "ui tests (sample board) 2/2" job shows the three ChatTallOpenUITests checks run and pass (the half main's #9864 put them in).
- Three of the four changes are in this branch exactly as reviewed (the same patch-id, code files only); #9919's is cut down to REOPENS 8, as the last section says.

## Rejected
- Four pull requests: four UI runs of four hosted Mac jobs each, for changes no person sees.
- Adding PR #10094 here: it changes what people see, so a red there should not hold these, or these it.

## Weakest premise
That the four do not touch each other. Two edit ios.yml (different steps) and one edits ui-sample.sh; a review of the whole batch looks for it.
If the run goes red, the four branches still exist and can be split out again.

## Rebased onto main 12-12, after kosmos#9864
Main deleted the lazy chat list (#9864): every UI check draws the UIKit list, and ChatTallOpenUITests already runs in the plain job there, with its UIKitListArm.assertDrawn. So the #9919 part of this branch shrinks to its one remaining change, REOPENS 20 to 8 (and the ui-sample.sh comment that named 20). Dropped as moot: moving the class to the UIKit job (it would have run twice) and the two lazy-list controls (NOOPENLAND, ANCHORATOPEN), whose app side is gone with the lazy list. package.json: main and this branch each added a test to test:shell; both kept. The other three parts (#10058, #10315, #10400) rebased with no line changed.
