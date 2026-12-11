# iostools-batch: four iPhone tool and test changes in one pull request

Every change under ios/ or to the iPhone workflow needs a full iPhone UI run on hosted Macs before it merges. These four
change no line the app ships, so they share one run. Each was reviewed on its own branch; its plan and review record are
beside this file.

| was | card | what it does | plan |
|---|---|---|---|
| PR #10058 | kosmos#9727 | a hand-run check of the iPhone sign-in against the real server, no simulator | signinlive-9727.md |
| PR #10317 | kosmos#9919 | ChatTallOpenUITests runs on the UIKit list, with 8 re-opens in place of 20 | talluikit-9919.md |
| PR #10315 | kosmos#10311 | the flake counter reads pull request runs and every attempt | flakyprs-10311.md |
| PR #10400 | kosmos#8993 | iPhone logic builds on our own runners can be kept to one at a time; nothing changes until a variable is set | iosone-8993.md |

## Finished looks like
- The pull request's UI run is green, and its "uikit list (sample board) 1/2" job shows the three ChatTallOpenUITests checks run and pass.
- Each of the four changes is in this branch exactly as reviewed (the same patch-id, code files only).

## Rejected
- Four pull requests: four UI runs of four hosted Mac jobs each, for changes no person sees.
- Adding PR #10094 here: it changes what people see, so a red there should not hold these, or these it.

## Weakest premise
That the four do not touch each other. Two edit ios.yml (different steps) and one edits ui-sample.sh; a review of the whole batch looks for it.
If the run goes red, the four branches still exist and can be split out again.
