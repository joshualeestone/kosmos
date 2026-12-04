# phonehalf-9731: the iPhone half of kosmos#9731's one-tap Allow

Finished looks like: after a sign-in whose second step was finished by a text, on an account whose second step was
already texts, the iPhone's waiting screen says "Press Allow on your computer." with the code small beneath it ("If
your computer shows a code, it is 482913."). Every other sign-in (texts set up during this sign-in, an authenticator,
no second step) keeps today's match-the-code words. The several-computers list is unchanged. The Android half is #9807
(merged); the board half #9812 (merged); the relay half is relay #905.

## Why it is separate
Written 12-03 on onetapphone-9731, which never got a pull request (found 12-04 by the stranded-branches detector).
This branch is that one commit on current main.

## Checks
- LogicTests (run.sh): the rule and both strings, no em dash. 3019/3019 on main 170eda54e5.
- The app builds for the simulator.

## Weakest premise
That a computer older than the board half still shows a code: the aside keeps the code on screen for that case.
