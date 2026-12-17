# kosmos#9932 way 2: draw the app on the oldest iOS GitHub's Macs carry

Finished looks like: a CI job, advisory and never holding a merge, that runs the keyboard and chat list checks on the oldest iOS simulator runtime a hosted Mac carries (at or above the app's iOS 16 minimum). It says which runtime it drew on, and the card says which versions stay undrawn.

Decided (Splinter 12-11 09:03): way 2, after #10781. Hosted Macs only, nightly or on iPhone PRs only.
- Chosen: nightly, by hand, and on PRs that change the job itself. Rejected: every iPhone PR, which would take one more hosted Mac per iOS PR while queues already reach hours (#8993).
- The UIKit arm only (the list phones draw), six classes about the keyboard and the chat list: 33 tests.
- Weakest premise: the runner image's oldest runtime is probably iOS 17 or 18, so 16.x stays undrawn. This PR's run shows which.
- Found on iOS 17.5 (run 49972070091): 12 reds were the message box queried as a text field; iOS 17 reports a vertical SwiftUI TextField as a text view. ios/KosmosUITests/TextBox.swift adds textBoxes(matching:), either type, and the 13 composer lookups use it; on iOS 26 it finds the same box. Not measured: the 8 lookups by placeholderValue on iOS 17 (none of those classes is in this job); if one is ever drawn there and misses, switch it to its label.
- EndPullUITests traces each launch only when TEST_RUNNER_KOSMOS_UI_TRACE=1, which only this job sets, and ui-sample.sh prints the trace when an end-pull check fails. That trace found #11349: on iOS 17.5 a drag never scrolls the chat or room list, so those 15 checks (and only those) call knownToFailOnIOS17WithoutDrags() (ios/KosmosUITests/KnownOnIOS17.swift): on iOS 17 their failures are expected and name #11349, on iOS 18 and later nothing changes, and the job's other 21 checks still fail it (Baron's way 2, 12-17 m16020: never excuse the whole step). Take the calls out when #11349 is fixed.
