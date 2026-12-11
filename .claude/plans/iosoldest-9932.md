# kosmos#9932 way 2: draw the app on the oldest iOS GitHub's Macs carry

Finished looks like: a CI job, advisory and never holding a merge, that runs the keyboard and chat list checks on the oldest iOS simulator runtime a hosted Mac carries (at or above the app's iOS 16 minimum). It says which runtime it drew on, and the card says which versions stay undrawn.

Decided (Splinter 12-11 09:03): way 2, after #10781. Hosted Macs only, nightly or on iPhone PRs only.
- Chosen: nightly, by hand, and on PRs that change the job itself. Rejected: every iPhone PR, which would take one more hosted Mac per iOS PR while queues already reach hours (#8993).
- The UIKit arm only (the list phones draw), six classes about the keyboard and the chat list: 33 tests.
- Weakest premise: the runner image's oldest runtime is probably iOS 17 or 18, so 16.x stays undrawn. This PR's run shows which.
