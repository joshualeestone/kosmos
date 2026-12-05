# fasttype-10145: measure whether a box loses or doubles keys at full typing speed

Card: kosmos#10145. Test only, opt-in.

## Finished means
FastTypeUITests types one 41-character line 20 times at full speed into a room box and into a chat box, and fails with
how many came out wrong and at which character each first went wrong. It runs only when asked
(TEST_RUNNER_KOSMOS_UI_PLUS=1 and TEST_RUNNER_KOSMOS_FASTTYPE=1, -only-testing:KosmosUITests/FastTypeUITests), so it
adds nothing to the sample runs. The UI test target compiles.

## Why
"Rom one / Room twoo" on PR #9935's run; on main the room Return test went red or flaky 2 of 15 UIKit runs, chat 0.
Reading the code found no writer that competes with the keys; the lead is key 2, when the first letter swaps the
microphone for Post and the room box lays out again.

## Reading the result
Room wrong, chat right: the room box. Both wrong at similar rates: XCTest's typing. Wrong at character 2: the swap.

## Weakest premise
That XCTest's typeText speed is close enough to a fast person's to matter. A clean run does not prove a person can
never hit it, and a dirty one shows the app can lose a key, not that a person types that fast.
