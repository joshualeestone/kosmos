#!/bin/bash
# kosmos#7609: the sample-board UI tests (no account, a Debug build) a CI runner can run, on one fresh simulator: the +
# tray (AttachMenuUITests), the room title check (RoomTitleUITests), the keyboard (KeyboardSlideUITests), a long
# room opening on its newest post (RoomOpensAtNewestUITests, #7654), the x on an add (StopAddingUITests, #7682) and the
# keyboard in that long room (RoomKeyboardUITests, #7690), and the launch screen's hand-over to the Connecting wait
# (LaunchHandoverUITests, #7945), a sent message settling without a step (SendMovesOnceUITests, #7348), text-message
# second-step setup on the phone, not the web page (TextSetupUITests, #8959), a web page opening on the phone while
# reaching nothing (WebFileUITests, #8953), and a task page's message, due date, edit, repeat, receipt, undo,
# subtask, parts, hold and checks, natively (TaskPageActionsUITests, #8958).
# Run by the ios workflow's three "ui tests (sample board) 1/3" to "3/3" jobs (--shard, kosmos#9582, #11896), with --uikit by its three "uikit list (sample board) 1/3" to "3/3" jobs (--shard, kosmos#8453, #11896),
# with --build-only by its "ui build (sample board)" job (kosmos#8993), and by
# hand. Prints PASS, or FAIL with the failing check's own words.
#
#
#   ios/tools/ui-sample.sh [--keep] [--uikit] [--shard 1/3|2/3|3/3] [--products <dir>] [--oldest] [--only <Class,Class>]
#   ios/tools/ui-sample.sh --build-only <dir>
#
# kosmos#8993: the app is built once per CI run and shared. --build-only <dir> builds for testing (xcodebuild
# build-for-testing, the same project, scheme and Debug configuration `xcodebuild test` uses) and leaves the products, their
# .xctestrun and the Xcode that built them (xcode-version) in <dir>, with no simulator. --products <dir> runs the tests from
# those products (test-without-building) instead of building; products from another Xcode, or none, are built here as
# before, said in one line, so a runner with another Xcode is slower, never red for it.
#
# --uikit (kosmos#8221): the classes written to switch lists, run on the UIKit chat list, the list every phone draws
# for an agent's chat since kosmos#9857 (build 84), and the only chat list since kosmos#9864 deleted the old one.
# Only classes written for it; the full list and each slice's reason are at "classes=" below.
# ChatOpensAtNewest and NewMessages stay by hand on a Mac, for the reason ChatOpensAtNewest does below; ChatSearch and
# ChatDrag, also 260-message classes, run on this arm since slice 10 (the UIKit list draws that chat without the blank).
# Two of its checks open a project room, which draws the same either way: 12 of the 14 reach the UIKit list.
#
# The newest iOS runtime the selected Xcode's simulator SDK can run, and the smallest iPhone it offers (the least room above the keyboard). The simulator is
# new for each run and deleted at the end, and so are its own build and the results (--keep keeps them; a --products folder
# is never deleted). SignInUITests and ReviewSignInUITests are left
# out: they need a real account (ios/tools/ui-signin.sh, ios/tools/ui-review-signin.sh). The keyboard checks need the on-screen keyboard, so a run stops if
# the Simulator's hardware keyboard preference is on (a setting others on a shared Mac use; it is never changed here).
# kosmos#9932 (way 2, Splinter 12-11): --oldest runs on the OLDEST iOS runtime the runner carries (at or below the selected
# Xcode's simulator SDK), on the smallest iPhone that runtime can make, instead of the newest: the app's minimum is iOS 16,
# and every other job draws it only on the newest. --only <Class,Class> keeps those classes of the arm, each with its own
# count (a name the arm does not run is refused, so a typo cannot pass on zero tests). The ios-oldest workflow runs both.
# UI_SAMPLE_PRINT_RUNTIME=1: make the simulator, print its runtime and phone type, and stop (ios.ui-sample-oldest-9932.test.js).
# UI_SAMPLE_FAILED_RESULT=<path>: on a failed run, copy the result bundle there before it is deleted (CI's job sets it);
# on a green run with a FLAKY check, beside it (kosmos#11890, below).
# kosmos#9811: if xcodebuild gives up with exit 70 before any test starts (and no build failed), the run gets a second
# simulator and one more try, and says so. With UI_SAMPLE_FAILED_RESULT set, the first try's result is copied to
# <path minus .xcresult>-try1.xcresult
# (CI uploads it only from a job that ends red).
# kosmos#11890: on a green run with a FLAKY check, each result bundle is also copied to
# <path minus .xcresult>-flaky-<bundle name>, so the failed first try's screenshot can be read (CI uploads those from a green job).
# UI_SAMPLE_SHOTS=<folder>: after the run, passed or failed, copy its design shots there (export-design-shots.sh: the
# screenshots kept under a name starting "design-shot-", DesignShotsUITests). Never changes the verdict. CI's UIKit
# jobs set it; only the part whose list holds DesignShotsUITests (1/3) exports anything.
# UI_SAMPLE_RETRY_BEFORE=<seconds>: no second try once the script has run this long (600).
# kosmos#10739: on --uikit with a shared build (--products) the app is opened once before the checks, and a simulator it
# does not open on is replaced, once. What that finds is printed and never counted.
# UI_SAMPLE_WARM_BEFORE=<seconds>: it is not replaced once the script has run this long (600).
set -u
here="$(cd "$(dirname "$0")" && pwd)"
keep=0
uikit=0
# kosmos#9864: there is one chat list (the old lazy one is deleted); both arms draw it, --uikit picks only its class list.
oldest=0
only_list=""
shard=""
build_only=""
products=""
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) keep=1; shift ;;
    --uikit) uikit=1; shift ;;
    --oldest) oldest=1; shift ;;
    --only) only_list="${2:-}"; case "$only_list" in ''|-*) echo "ui-sample: --only takes class names, comma-separated" >&2; exit 2 ;; esac; shift 2 ;;
    # kosmos#8453 (UIKit arm) and kosmos#9582 (plain arm): a third of the arm's classes, 1/3, 2/3 or 3/3 (in halves until
    # kosmos#11896); see "shard" below.
    --shard) shard="${2:-}"; case "$shard" in 1/3|2/3|3/3) ;; *) echo "ui-sample: --shard takes 1/3, 2/3 or 3/3" >&2; exit 2 ;; esac; shift 2 ;;
    # kosmos#8993: build once, test from the products (see the header).
    --build-only) build_only="${2:-}"; [ -n "$build_only" ] || { echo "ui-sample: --build-only takes a folder" >&2; exit 2; }; shift 2 ;;
    --products) products="${2:-}"; [ -n "$products" ] || { echo "ui-sample: --products takes a folder" >&2; exit 2; }; shift 2 ;;
    # The header comment, however long it grows: a fixed line range has to be raised each time the header grows, and
    # #7690's longer header would have cut its last line.
    -h|--help) awk 'NR > 1 && /^#/ { print; next } NR > 1 { exit }' "$0"; exit 0 ;;
    *) echo "ui-sample: unknown argument $1" >&2; exit 2 ;;
  esac
done
# Each class and how many tests it holds: a filter that matches nothing also exits 0, so the count is what proves a run.
# kosmos#7420: KeyboardSlideUITests is 7 (its three rebuild checks and the composer-growth guard joined it; all 7 passed on
# CI's runner on PR #7692 before this count was raised, the job failing only on the count). kosmos#7817: 9 (the box
# growing and shrinking at the newest message, and a reader higher up while it grows). kosmos#9864: 6, the three rebuild
# checks went with the old (lazy) list, the only one that rebuilt.
# kosmos#7945 follow-up: LaunchHandoverUITests measures that the Connecting wait's ring sits at the screen's centre, where
# the launch screen draws it, on the Agents tab and on Projects, and at the largest text size (3 checks).
# kosmos#7348: SendMovesOnceUITests, a send paced as a real Mac answers does not step as it settles, nor as the agent picks it up (3 checks).
# kosmos#8072: EndPullUITests, pulling a chat past its newest message: the dots, ending, staying put, a second pull, a message landing in the bounce back and its control (8 checks, kosmos#11220).
# kosmos#8053: BlankRingUITests, the ring's real timing with the blank held back, and a normal open never showing it (5 checks).
# kosmos#9864: 3, all in a room: the two chat checks went with the old chat list, the only chat list that drew the ring.
# kosmos#8055: WarmReturnChatUITests, an open chat stays open across a return to the front: plainly; through a brief
#   reconnect with no agents; through Kosmos+ not answering; through a moment with no session to read; and one opened during
#   the first connect stays open; and (review 2) one whose agent turns to an issue and moves in the list (6 checks). The no-session one fails with the fix off by the chat closing (control
#   12-03). kosmos#9856: the plain, Kosmos+, brief-wait and first-connect ones read Debug marks for the page under the
#   chat, and not only the chat staying open, since that does not depend on the fix here.
# kosmos#8959: TextSetupUITests, "Use text messages instead" opening the number screen (no web page) and back, and the
#   texted-code and refused-number screens, (kosmos#9615) the way out for a new person on the email and code
#   steps, and (kosmos#9727) the sign-in drawn natively: buttons not links, Back not Close, the six code boxes, the
#   email with the setup steps (7 checks; the count was left at 3 when this branch added four, and CI's count caught it);
#   (kosmos#10937) the code row scrolled above the number pad at a large text size (8); (kosmos#10946) the code boxes
#   and the row in view on its side (9).
# kosmos#8959 slice B1a: AccountScreenUITests, Settings' account row opening the native account screen, its rows and the
#   Retire sheet (1 check; no chat list, so this plain-arm run only). Slice B1b: the second step offered, set up and on (1 more).
#   Slice B1c: passkeys (Remove asks first, Add) and a sign-in from a new place (Not me asks first) (1 more).
#   kosmos#11801: the account's email address changed through the sample (1 more).
# kosmos#9424: RoomAlsoAnswersUITests, a combined reply naming every post it answers, and its plain-room control (2).
# kosmos#11180: RoomCorrectsUITests, a corrected post's two marks (kosmos#11171), and its plain-room control (2).
# kosmos#9725: DeleteAccountUITests, Settings' last row "Delete Account" opening the Kosmos+ website in Safari, and the
#   app back on the same Settings with nothing pushed over it (2 checks; no chat list, so this plain-arm run only).
# kosmos#9815: a class in ios/KosmosUITests/ that is not on this list (or the --uikit one) must be on
#   ios/tools/ui-not-on-ci.txt with its reason, or ios.ui-classes-on-ci-9815.test.js fails.
classes="AttachMenuUITests:14 RoomTitleUITests:2 RoomAlsoAnswersUITests:2 RoomCorrectsUITests:2 KeyboardSlideUITests:6 RoomOpensAtNewestUITests:5 StopAddingUITests:2 RoomKeyboardUITests:4 LaunchHandoverUITests:3 BlankRingUITests:3 SendMovesOnceUITests:3 EndPullUITests:8 WarmReturnChatUITests:6 TextSetupUITests:9 WebFileUITests:2 AccountScreenUITests:5 DeleteAccountUITests:2"
# kosmos#7609: AttachMenuUITests.testTheRowFitsAtTheLargestText skips itself in this run (TEST_RUNNER_KOSMOS_UI_SAMPLE) and is named as skipped.
#   Alone on a Mac it runs: TEST_RUNNER_KOSMOS_UI_PLUS=1 xcodebuild test ... -only-testing:KosmosUITests/AttachMenuUITests/testTheRowFitsAtTheLargestText
# ChatOpensAtNewestUITests is left out of this run: its 260-message chat is too big for a CI runner to query (XCTest
# "Timed out while evaluating UI query" on both CI runs, iOS 26.5, while it passes here). Run it alone on a Mac:
#   TEST_RUNNER_KOSMOS_UI_PLUS=1 xcodebuild test ... -only-testing:KosmosUITests/ChatOpensAtNewestUITests
#   (kosmos#7817: the list a phone opens is the default since kosmos#9864; only on it is the box-growth gap asked.)
# kosmos#7420: the box growing then sending in that long chat is in ChatOpensAtNewestUITests for the same reason.
# KeyboardSlideUITests' third check (read higher up) used to wait on a clock and flake under load; Mona Lisa's #7627
# (kbrested-7609) replaced the wait with a marker, so the whole class runs here again. It records the chat's scroll events
# (KOSMOS_SAMPLE_TRACE=1): when it fails, the trace is printed below while the simulator still exists. RoomKeyboardUITests'
# checks (#7690, #7645) append to the SAME file, so the dump prints the whole file and names every keyboard check that ran,
# in order; each launch starts at its own "chat shown" or "room shown" line.
# kosmos#8958: on their own line, so a change here and one to the list above never conflict. UnsentDraftUITests, an unsent
#   draft drawn in the chat with Put in the message box and Dismiss, never the board (3 checks). TaskPageActionsUITests, a
#   task page's message box, due date and Edit title or detail (3), Repeats changed and saved (1), a done task's
#   receipt (1), minutes typed and saved (1), its file changes undone (1), Add subtask opening New Task for it (1), a part added, given and done (1), a hold's
#   wait and reason set (1), Done when and the wake line (1), and a built repeating task's build accepted (1, kosmos#10724).
classes="$classes UnsentDraftUITests:3 TaskPageActionsUITests:12"
# kosmos#8959 slice D1a: AutomationUITests, Settings' Automation row opening the native screen, a switch saved, and the
#   Recommender's guards under the page's heading (1 check; no chat list, so this plain-arm run only). Its own line, as above.
classes="$classes AutomationUITests:1"
# kosmos#10514: CommunityRestoreUITests, a board held after a restore says so at the foot of the Community box on
#   the native Automation screen, and the control (a board holding nothing) says neither line (2 checks; no chat list,
#   so this plain-arm run only). It moves in slow drags, so read its time on the first hosted run.
#   Its own line, as above.
classes="$classes CommunityRestoreUITests:2"
# kosmos#10964: TaskHoldEventUITests, a hold an agent set to wait for an outside event is cleared from the task page
#   (Nothing in particular, then Save) and the hold and its reason stay; the control leaves the form as it is and the
#   event stays (2 checks; no chat list, so this plain-arm run only). Its own line, as above.
classes="$classes TaskHoldEventUITests:2"
# kosmos#10857: WakeHelloUITests, Start's wake hello drawn in a chat as Kosmos's line in the board's words (placed, unconfirmed,
#   not reached), a typed "hello" still the person's, and a reply to the wake naming Kosmos, with its control (2 checks;
#   KOSMOS_SAMPLE_WAKE). Its own line, as above; plain arm. Read its time on the first hosted run.
classes="$classes WakeHelloUITests:2"
# kosmos#10699: ReplyOptionsUITests, the answers an agent offers on its reply drawn as buttons, a tap sent as the person's
#   own message and the buttons gone after it, with its control (2 checks; KOSMOS_SAMPLE_OPTIONS). Its own line, as above;
#   plain arm.
classes="$classes ReplyOptionsUITests:2"
# kosmos#10691: ReviewAskUITests, the App Store rating ask on the 5th open and not the 4th (2 checks; no chat list, so this lazy-arm run only). Its own line, as above.
classes="$classes ReviewAskUITests:2"
# kosmos#9955: SqueezedChatUITests, Dana's chat on its side with the keyboard up and a long message in the box, where the
#   list has no height: no "no message on screen" banner, and the Debug mark that the check skipped it; with its control (2
#   checks; the control finds the sample banner upright and after the same turn and typing). The first skips itself,
#   saying why, where the case is not reached or not readable. Its own line, as above; plain arm.
classes="$classes SqueezedChatUITests:2"
# kosmos#7918: a question held until the person is back reads Question held on the project pill, held on its Tasks row,
# and held in the project's needs notice (3 checks; the projects and Tasks tabs and one room, no chat list, so this
# plain-arm run only).
classes="$classes HeldQuestionUITests:3"
# kosmos#9923: the + tray's Paste puts a copied file in a chat and a room as an attachment, and copied words offer no Paste
# (3 checks; the tray opens from a chat and a room, so this lazy-arm run only).
classes="$classes PasteFileUITests:3"
# kosmos#8632: FilesSortUITests, an agent's and a project's Files in the four orders, Newest first by default, the choice
#   kept across a relaunch and per screen (2 checks; a chat is opened only for its "..." menu's Profile and AI settings, so this lazy-arm run only). Its own line, as above.
classes="$classes FilesSortUITests:2"
# kosmos#8959 slice D1b1: GlobalSkillsUITests, Settings' Global skills row opening the native list, Remove asking once,
#   and a skill added (1 check; plain arm only). Its own line, as above.
classes="$classes GlobalSkillsUITests:1"
# kosmos#8959 slice D1b2: AIPoliciesUITests, Settings' AI policies row opening the native list, the confirm before a policy
#   is handed out, and Remove asking once (1 check; plain arm only). Its own line, as above.
classes="$classes AIPoliciesUITests:1"
# kosmos#8959 slice D1c1: UpdatesUITests, Settings' Updates row opening the native card, Update asking first in the
#   page's words, and what it says once updated (plain arm only). Its own line, as above. kosmos#9577: 2, a held offer
#   (KOSMOS_SAMPLE_UPDATE=held) drawn on the native card: the version is out, the board's reason, no install question.
classes="$classes UpdatesUITests:2"
# kosmos#9670: AllowListUITests, the sign-in's Allow list of every computer asked one by one, Skip moving on, an offline
#   one never asked, light and dark, and the same list on a sign-in asked again (2 checks; no chat list, so this
#   plain-arm run only). Its own line, as above.
classes="$classes AllowListUITests:2"
# kosmos#9670 slice 3: SettingsComputersUITests, Settings' Kosmos+ list of each computer and whether it allowed this
#   iPhone, Ask on one not allowed, one at a time, light and dark (1 check; plain arm only). Its own line, as above.
classes="$classes SettingsComputersUITests:1"
# kosmos#9832: TextSizeUITests, Settings' Text size row as one stepper with its value, a step growing and shrinking
#   the preview's bubble, the Retire sheet following the app's size, a chat opened again after a change, and the row
#   settling at the nearest of top, middle and bottom and then holding (4 checks; plain arm only, the chat check picks the
#   new list itself). Its own line, as above.
classes="$classes TextSizeUITests:4"
# kosmos#8959 slice D1c2a: UsageUITests, Settings' Token usage row opening the native figures, the hero, the model
#   table, By agent and the history (1 check; plain arm only). Its own line, as above.
classes="$classes UsageUITests:1"
# kosmos#10800: TitleMenuUITests, the agent chat's bar as the name and one "..." menu (no star item before the stars are
# known), the room's bar as the same menu, and a stopped agent's state as a line in its chat; its screenshots are the design shots.
# kosmos#11485 slice 2a: +2, a muted agent's menu offering Unmute and its row saying it is muted.
classes="$classes TitleMenuUITests:7"
# kosmos#8959 slice D2a: ModelsUITests, Settings' AI Models row opening the native, read-only list: a section per
#   provider, each row's pill in the page's words, and the footer that sends changes to the computer (1 check; plain
#   arm only). Its own line, mid-list after its #8959 siblings, so end-of-list additions do not collide with it.
classes="$classes ModelsUITests:1"
# kosmos#8959 slice D2b1: ConnUITests, Settings' Connections row opening the native, read-only list: each service's
#   saved state in the phone's words and the footer that sends changes to the computer (1 check; plain arm only). Its own
#   line, mid-list after its #8959 siblings, so end-of-list additions do not collide with it.
classes="$classes ConnUITests:1"
# kosmos#10542: GuestMembersUITests, the project page's empty Members on a project joined from another account says
#   none of YOUR agents, and an own project keeps its line (2 checks, one the control; plain arm only). Its own line.
classes="$classes GuestMembersUITests:2"
# kosmos#9089: ChatTallOpenUITests, a short chat of tall replies (20 messages) opens on its newest, first time and on
#   coming back, with the one-liner chat as its control (2 checks; #9212's third is below). Plain arm only. It was added for the lazy list, the
#   one that opened above the newest (3 of 3 before the fix); since kosmos#9864 it runs on the UIKit list, which passed then. 20 messages, so not the 260-message
#   chat's query limit that keeps ChatOpensAtNewestUITests by hand. Its own line, as above.
# kosmos#9212: plus one check that re-opens that chat in one launch (the app froze on a re-open about one run in two),
#   8 times since kosmos#9919: 20 took 338 s of the 420 s a test is given (PR #10317's run, 12-07).
classes="$classes ChatTallOpenUITests:3"
# kosmos#9002: DuoFoldUITests, two panes, a fold with a project's room open, its page opened folded, then an unfold and a chat three pages deep, and an
#   upright phone keeping its tabs out of a project's room, page and task (2 checks). kosmos#11766: beside the list, the open
#   chat's replies are not counted on its row while another agent's are, and one column still counts them after Back (2 more).
classes="$classes DuoFoldUITests:4"
# kosmos#9202: BoardGroundUITests, the board page over the tabs (Agents + asks, then opens it) on the board's own ground,
#   never navy, read from the screenshot's pixels in the Close bar row and under the status bar; with a control that the
#   pixel judge sees navy and each exact ground (2 checks). A fresh simulator is light, so CI sees light; dark is by hand
#   (simctl appearance dark, which the sample board follows).
classes="$classes BoardGroundUITests:2"
# kosmos#9095: FailureScreensUITests, the four failure screens (offline, Kosmos+ not answering, a computer not answering, a
#   page that did not load; KOSMOS_SAMPLE_FAILURE) in light and dark (the board's theme set at launch, so a fresh simulator
#   runs both), each read from its pixels: the exact ground, no navy or old blue above the tab bar, Try again gold; with a
#   control that the judges see navy, blue and each ground (3 checks).
classes="$classes FailureScreensUITests:3"
# kosmos#9639 item 3: TableBubbleUITests, a Markdown table in a chat bubble (KOSMOS_SAMPLE_TABLE): a narrow table keeps its
#   bubble narrow, and a sideways drag scrolls a wide one and opens no actions sheet, each with a control (2 checks; both arms).
classes="$classes TableBubbleUITests:2"
# kosmos#9634: ChatDiagSendUITests, the blank chat's banner sends its report with one tap: Sending, then Sent with a check
#   mark (KOSMOS_SAMPLE_DIAG_ANSWER=kept), or the failure with Try again and Share instead (refused) (2 checks).
classes="$classes ChatDiagSendUITests:2"
# kosmos#8783 item 2 (kosmos#8954's test): FirstAgentUITests, the empty Agents tab's Make an agent both ways on the sample
#   board: a set-up computer opens the native New Agent and the board note never shows; one not set up shows the note and
#   goes to the board; each arm is the other's control (2 checks: two cold launches, a 4 s reading wait each, one retry
#   on failure; about 1 to 3 minutes, to be measured by its first CI run).
classes="$classes FirstAgentUITests:2"
# kosmos#9644: RoomDiagSendUITests, a project room's blank banner sends its report (Sent, or the failure with Try again and
#   Share instead) (2 checks). Plain arm only: a room draws with RoomView's own list, not the chat's.
classes="$classes RoomDiagSendUITests:2"
# kosmos#9833: DiagnosticSwitchUITests, a diagnostic note shows only while "Show diagnostic messages" is on: off shows
# nothing, the same launch with it on shows the note under the word Diagnostic (the control), and a phone that never set
# it shows none until the switch is turned on in Settings, keeps that through a restart, and shows none once it is turned
# off again (3 checks).
classes="$classes DiagnosticSwitchUITests:3"
# kosmos#8055 (Angel's read, 12-04): ChatCloseSeenUITests, the note a close soon after a return writes says whether the
# screen was touched just before it: a press on back names the touch, the screen's own close says no touch, and a refusal
# out of tries closes the chat with its own line (3 checks).
classes="$classes ChatCloseSeenUITests:3"
# kosmos#9644: RoomSlowArrivalUITests, a project room whose posts land after it is on screen (KOSMOS_SAMPLE_ROOM_SLOW), with
# the keyboard already up and without it, draws them and never says it did not load; and a room whose posts are there at
# the open is not rebuilt (3 checks). Each prints a UI-NOTE saying whether the list drew by itself or was rebuilt. The
# fourth method is a probe, not a check: the first staging with the look switched off (KOSMOS_SAMPLE_ROOM_NOLOOK=1), which
# only prints what the unrepaired room did and cannot fail on the product. Plain arm only: a room draws with RoomView's own list, not the chat's.
classes="$classes RoomSlowArrivalUITests:4"
# kosmos#9644 (Josh on build 84, 12-05: a room's box dead after the keyboard went down, the list jumping as he sent, an
# agent's post against the left edge): RoomQuickSendsUITests, four posts sent one after another in a short room with the
# keyboard up and an agent answering each (KOSMOS_SAMPLE_ROOM_SEND, KOSMOS_SAMPLE_ROOM_ANSWER), then a drag and a tap on the
# box. Three checks on the old room list as build 85 has it (build 84's room changes off, RoomView.build84; since
# kosmos#9983 the way back under Settings > Diagnostics, a person's room being the new list), one that a sideways shift
# of the room's list is put back (KOSMOS_SAMPLE_SIDEWAYS). Plain arm only. Its three probes of build 84's
# room were removed on 12-07 (kosmos#9644): with build 84's changes off they never reached their case.
classes="$classes RoomQuickSendsUITests:4"
# kosmos#8955: AgentActionsUITests, an agent page's AI Settings restarting and removing the agent on the phone, each
#   asking first in the board's words and closed by its harmless answer (the sample board has no computer, so nothing is
#   sent), and the footer naming only what still needs the board (1 check). It was opt-in and in no CI list, so no run had
#   ever run it. Its own line, as above.
classes="$classes AgentActionsUITests:1"
# kosmos#11146: DmPinFocusUITests, a direct conversation's current decision: after Unpin the app asks focus for Undo, and
#   after Undo for Unpin, read from the app's own report since VoiceOver does not run here (1 check), and its control with
#   the request switched off (1). Its own line, as above. Plain arm only: the strip is the same on both lists.
classes="$classes DmPinFocusUITests:2"
# kosmos#11662: NewPhoneUITests, the sign-in screen of a copy restored onto another phone saying why it is signed out,
#   with the plain sign-in screen as its control (1 test, two short launches). Plain arm only.
classes="$classes NewPhoneUITests:1"
# kosmos#10470: AttachedPreviewUITests, a waiting photo tapped open large and removed (kosmos#7944, 1), and a caption typed
#   on it kept with the file when its sheet is closed and opened again (1). Until now it was on ui-not-on-ci.txt as not
#   yet sized: its first CI run sizes it. Plain
#   arm only: the composer is the same on both lists.
classes="$classes AttachedPreviewUITests:2"
skip=""
arm="plain"
if [ "$uikit" = 1 ]; then
  arm="UIKit"
  # kosmos#8221: KeyboardSlideUITests (6; kosmos#9864 deleted the old list's three rebuild checks).
  # kosmos#8221 slice 7: EarlierPagesUITests, earlier messages at the top of the UIKit list (2 checks, this arm only).
  # kosmos#8221 slice 8: LongPressKeyboardUITests (7) and DeleteMessageUITests (3), long press to copy or delete on the UIKit
  #   list; each chat launch asserts the UIKit list drew it (UIKitListArm.assertDrawn). This arm only.
  # kosmos#8221 slice 9: EndPullUITests (8), the pull past the newest message, a message landing during it included
  #   (and, kosmos#11220, in its bounce back, with a control).
  # kosmos#8221 slice 10: ChatSearchUITests (1) and ChatDragUITests (1), search and the drag that takes the keyboard down,
  #   each launch now asserting the UIKit list drew it. Neither is in the plain arm's list (the 260-message chat's blank, above).
  # kosmos#8221 slice 11: A11yScrollUITests (14), a scroll up without a finger is not held at the end: animated and slow, a
  #   scroll that moves nothing, a jump to the newest during one, and three control arms with the fix off; kosmos#8442 adds
  #   five: a slow scroll and an animated one with the main thread stalled, the stall grace alone, its control (both off),
  #   and a record-only animated arm without the grace; kosmos#9726 adds two: a scroll held before its first move, and its
  #   control with the ask read by the clock.
  # kosmos#8283: ChatGapUITests (3), the room between the newest message and the box and the working line's place in it, at
  #   the default and the largest text size, and the line seen from higher up. This arm only.
  # kosmos#8221 slice 12: A11yFocusUITests (12), assistive focus on a message off screen, before the newest, brings it on screen and
  #   moves the reader by where the list lands, in either order with VoiceOver's own scroll; one on screen, or the newest, changes nothing; two controls.
  # kosmos#8221 slice 18: A11yFocusUITests (2 more, 14), controls for the on-screen and newest rules (KOSMOS_SAMPLE_FOCUSNOONSCREEN, _FOCUSNONEWEST).
  # kosmos#9811: A11yFocusUITests (2 more, 16), going back to the newest on a list still settling, and its control (KOSMOS_SAMPLE_NOSETTLENEWEST).
  # kosmos#8221 slice 13: A11yActionsUITests (3), VoiceOver's Message actions opens the sheet (Copy, and Delete on your own message)
  #   from a hosted cell; one control with the opener left out of the cell.
  # kosmos#8221 slice 14: EarlierDroppedUITests (2), a reader up in earlier pages that are dropped (a "moved" read) goes to
  #   the top of what remains; one control with the fix off. Slice 16: the same for a delete that drops them (2 more);
  #   EarlierDoubleAskUITests (2), a page landing is not asked for again before the list says where the top is; one control.
  # kosmos#8221 slice 17: EarlierDeleteShiftUITests (2), after a delete the next page is asked from the window as it is (no
  #   message drawn twice); one control.
  classes="KeyboardSlideUITests:6 StopAddingUITests:2 SendMovesOnceUITests:3 ComposerSendUITests:3 EarlierPagesUITests:2 LongPressKeyboardUITests:7 DeleteMessageUITests:3 EndPullUITests:8 ChatSearchUITests:1 ChatDragUITests:1 A11yScrollUITests:14 ChatGapUITests:3 A11yFocusUITests:16 A11yActionsUITests:3 EarlierDroppedUITests:4 EarlierDoubleAskUITests:2 EarlierDeleteShiftUITests:2 ChatDiagSendUITests:2"   # kosmos#9634: the banner on the new list too
  # kosmos#8958: UnsentDraftUITests (3), the unsent draft's row on the UIKit list too. On its own line, as above.
  classes="$classes UnsentDraftUITests:3"
  # kosmos#9639: TableBubbleUITests on the UIKit list too (2 checks).
  classes="$classes TableBubbleUITests:2"
  # kosmos#9644 step 2: GoToRowUITests (6), the list goes to one row and puts it in the middle of what shows (above the
  #   screen; at a large text size; from up the chat a row near the end takes it to the end; a row that is not there
  #   moves nothing); two controls, a go-to told to move nothing and one allowed a single move on estimated places.
  classes="$classes GoToRowUITests:6"
  # kosmos#7420 (build 79): TenSendsUITests (1), ten sends in a row in a long varied chat, each message on screen before and
  #   after its send settles (Josh 13:44 on build 78: every send went blank). This arm only.
  classes="$classes TenSendsUITests:1"
  # kosmos#9644 slices 1 and 2: RoomListUITests (10), a project room on the UIKit list: its newest post stays on screen while
  #   typing with the keyboard up, five posts each stay on screen, and a post made from higher up is shown (Josh 19:32).
  #   This arm only. (4) since Josh 12-05 07:09: a short room, five posts one after
  #   another, the post sent and the one before it must not jump, and a left-hand post keeps its inset. (5) Josh's 12-05
  #   sequence: posts answered by an agent, a picture's preview, the box taking typing while an agent works.
  #   Slice 2: earlier pages land above the reader without moving them, a reply jumps to the post it answers, back from the
  #   archive lands on the boundary row, and a search draws on the same list. kosmos#9964: a drag on the posts takes the
  #   keyboard down and keeps the words in the box; a drag on the @ list of members leaves the keyboard up.
  classes="$classes RoomListUITests:10"
  # kosmos#7348, kosmos#8058: DesignShotsUITests, screenshots for a person's eye (a sent direct message; a file loading;
  #   kosmos#9863: a project room whose reads fail, KOSMOS_SAMPLE_ROOM_READFAIL; kosmos#11129: a room's pins and its Unpin,
  #   a room post's long-press sheet with Pin to the top, a direct conversation's current decision and its message sheet
  #   with Pin), kept as design shots (UI_SAMPLE_SHOTS above). This arm only: only its jobs set UI_SAMPLE_SHOTS.
  #   kosmos#11129: Pin tapped in both places; kosmos#11028: Leave it on a scrolled row, refused and left, and a pull;
  #   kosmos#10691: the rating ask's whole screen; kosmos#11478: the /giphy preview above a chat's box;
  #   kosmos#10153: a project row that says Missed run; kosmos#11550: the invite step's and the lock screen's main buttons;
  #   kosmos#11662: the sign-in screen's new-phone note;
  #   kosmos#11485: a muted agent's menu and its Agents row.
  #   kosmos#10724: a built repeating task's Accept the build, before and after; kosmos#10514: Automation on a board
  #   held after a restore; kosmos#10937: the sign-in's code step with the pad up.
  #   kosmos#10470: a caption written on a waiting photo, and the same photo opened again with it kept.
  #   kosmos#11478: a GIF the person sent, drawn inline and moving.
  #   kosmos#9091: Hop under the offline screen, still before a tap and running after it.
  #   kosmos#10964: a hold that waits for an outside event, before and after it is cleared.
  #   kosmos#10857: a chat with Start's wake hellos, at the first wake.
  #   kosmos#10699: the answers on an agent's reply.
  #   kosmos#11889: the check that a picture is the screen can say no.
  #   kosmos#11466: a message the Mac holds to send by itself, with nothing under it. kosmos#11028's shots in dark too.
  #   kosmos#10858: a room post still held for an agent says nothing of it; an older one says who it never reached.
  #   kosmos#9832: Settings' Text size row and its preview at the default; kosmos#9577: the Updates screen's held offer.
  classes="$classes DesignShotsUITests:32"
  # kosmos#11471: MarketplaceUITests (its first test), New agent's marketplace from the sample (Teams, Single agents, a category, an
  #   agent's page with its caution above Add, Add opening Set up, the Teams page's foot), light and dark, kept as design shots. This arm only,
  #   in the part with DesignShotsUITests (1/3 since kosmos#11896), since only that part exports shots.
  #   kosmos#11584: a team chosen after an import shows the person's own provider, not the file's.
  #   kosmos#11585: a scan the board never finishes ends in a sentence and Try again, not in Loading.
  classes="$classes MarketplaceUITests:3"
fi
# kosmos#8453: the UIKit arm in two halves, so each CI job (ios.yml "uikit list (sample board) 1/2" and "2/2") ends well
# inside its limit: the one job took 75 of its 80 minutes on PR #8447. Three parts since kosmos#11896 (below), named in
# `uikit1` and `uikit2`. Move a class across if a run shows a part near the job's limit. The notes on this page that
# put a class in "1/2", "2/2", `earlier` or `lazyfirst` describe the halves before #11896; the lists below decide now.
# kosmos#10692: over the 23 runs before 12-10 evening 1/2 jobs took 17 to 36 minutes (median 28) and passing 2/2 jobs 45
# to 66, with one cancelled at 75. So RoomListUITests moved to 1/2: median 11.6 minutes of tests over 18 passing runs,
# the largest class in 2/2. kosmos#7348: DesignShotsUITests is in 1/2 too.
# kosmos#11896: in THREE parts, as the halves were full: on three green runs on 12-27 (52081048141, 52089580551,
# 52094059113) 1/2 jobs took 65 to 74 minutes of their 75 (55 to 60 minutes of tests) while 2/2 jobs took 36 to 48.
# Split by the median test time of each class over those runs: 1/3 about 26 minutes, 2/3 about 32, 3/3 about 31 (a job
# adds about 10 minutes to its tests). 1/3 holds DesignShotsUITests and MarketplaceUITests, the only part that exports
# design shots (it is the matrix's first job, so the design-shots-<run>-<attempt>-0 artifact keeps its name), with a
# little else, as shots are added often. 1/3 is named in `uikit1`, 2/3 in `uikit2`, and a class named in neither is
# in 3/3, so together the parts are always the whole list (ios.ui-sample-shard-8453.test.js checks it).
# The first run in thirds (PR #11897, run 52135767903) measured 24.5, 35.5 and 38.9 minutes of tests, not the medians'
# figures above: a class's time moves with the classes run before it. So KeyboardSlideUITests (5.9 there) moved from 3/3
# and TenSendsUITests (1.7) from 2/3 into 1/3: about 32, 34 and 33 by that run.
uikit1=" DesignShotsUITests MarketplaceUITests ChatSearchUITests ChatDragUITests StopAddingUITests KeyboardSlideUITests TenSendsUITests "
uikit2=" RoomListUITests EarlierDroppedUITests EarlierPagesUITests EarlierDeleteShiftUITests EarlierDoubleAskUITests GoToRowUITests "
# kosmos#9582: the plain arm (the "ui tests (sample board)" jobs) in two halves the same way, as the one job ran 46 to 76
# minutes against its 75-minute limit (eight runs, 2026-11-29 to 12-01; one of main's was cancelled at the limit). Split
# by each class's measured time, not by count: about 30 and 30 minutes of checks at the median (per class on #9582;
# grown since, see kosmos#10345 below).
# Three parts since kosmos#11896, named in `lazy1` and `lazy2` below (ios.ui-sample-shard-9582.test.js checks them;
# -8453 the UIKit arm). Move a class across if a run shows one part near the limit.
# kosmos#9582 (PR #9591's first run, 12-01): a half's FIRST class meets the fresh simulator's cold start. On main
# AIPoliciesUITests sorts first and absorbs it (its one test took about 2 min there, and 1.7 min first in 2/2), and
# AttachMenuUITests runs after it and passes in 24 s; first in 1/2 it failed at 63 s and its retry hung until the job's
# limit. So the opener runs at the start of every part (one test, about 2 min more in each), and every other class in one.
lazyopener="AIPoliciesUITests"
# kosmos#10345: 2/2 jobs grew to 66 to 76 minutes (one, its checks still passing, was cancelled at 75.7) while 1/2 jobs
# stayed near 41. Test time per class, one run on 12-07 (47763414104): 2/2 held 65.6 minutes of tests, 1/2 held 32.1.
# KeyboardSlideUITests (7.5 min there) and TextSizeUITests (9.9 min) moved to 1/2: about 49.5 and 48.2 minutes each
# (KeyboardSlideUITests moved back below).
# kosmos#10582: then 1/2 jobs ran 37 to 66 minutes and 2/2 jobs 45 to 53 (five main runs, 12-08 and 12-09). By the
# median of each class's test time over those five (every attempt counted), 1/2 held about 46 minutes and 2/2 about
# 39. KeyboardSlideUITests (median about 5.6 min) moved back to 2/2: about 41 and 45.
# kosmos#11896: in THREE parts, as the halves were full: on the same three runs as the UIKit arm above, 1/2 jobs took
# 59 to 60 minutes (50 to 53 of tests) and 2/2 jobs 63 to 69 (56 to 63), and with four new classes 2/2 passed its 75
# minute limit on PR #11895. By the median test time of each class over those runs (the opener left out), each part
# holds about 34 minutes, plus the opener's 2 and about 8 for the job. 1/3 is named in `lazy1`, 2/3 in `lazy2`, and a
# class named in neither is in 3/3, so together the parts are always the whole list (ios.ui-sample-shard-9582.test.js
# checks it); the opener runs at the start of all three. #11895's four classes (TaskHoldEvent 1.6, ReplyOptions 1.1,
# SqueezedChat 1.2 minutes on its runs; WakeHello unmeasured, 2 checks) are spread: ReplyOptions in 1/3, SqueezedChat in
# 2/3, the other two in 3/3, so about 35, 35.5 and 37 minutes of tests.
lazy1=" AutomationUITests ChatDiagSendUITests ChatTallOpenUITests DeleteAccountUITests FailureScreensUITests FirstAgentUITests KeyboardSlideUITests LaunchHandoverUITests RoomCorrectsUITests RoomDiagSendUITests RoomOpensAtNewestUITests RoomSlowArrivalUITests RoomTitleUITests StopAddingUITests TaskPageActionsUITests TitleMenuUITests UnsentDraftUITests ReplyOptionsUITests "
lazy2=" AgentActionsUITests AllowListUITests AttachMenuUITests AttachedPreviewUITests BlankRingUITests BoardGroundUITests ConnUITests DuoFoldUITests FilesSortUITests GlobalSkillsUITests GuestMembersUITests HeldQuestionUITests ModelsUITests PasteFileUITests RoomQuickSendsUITests SendMovesOnceUITests TextSetupUITests SqueezedChatUITests "
if [ -n "$shard" ]; then
  if [ "$uikit" = 1 ]; then one="$uikit1"; two="$uikit2"; else one="$lazy1"; two="$lazy2"; fi
  kept=""
  for c in $classes; do
    case "$one" in *" ${c%%:*} "*) part=1/3 ;; *) case "$two" in *" ${c%%:*} "*) part=2/3 ;; *) part=3/3 ;; esac ;; esac
    if [ "$uikit" = 0 ] && [ "${c%%:*}" = "$lazyopener" ]; then part="$shard"; fi   # the lazy opener: in every part
    [ "$part" = "$shard" ] && kept="$kept $c"
  done
  classes="${kept# }"
  [ -n "$classes" ] || { echo "FAIL  ui-sample: shard $shard holds no class" >&2; exit 1; }
fi
# kosmos#9932: --only keeps the named classes of this arm (after --shard), and refuses a name the arm does not run.
if [ -n "$only_list" ]; then
  kept=""
  for n in ${only_list//,/ }; do
    hit=""
    for c in $classes; do [ "${c%%:*}" = "$n" ] && hit="$c"; done
    [ -n "$hit" ] || { echo "FAIL  ui-sample: --only names $n, which the $arm arm${shard:+ (shard $shard)} does not run" >&2; exit 2; }
    case " $kept " in *" $hit "*) ;; *) kept="$kept $hit" ;; esac
  done
  classes="${kept# }"
  # Review 1: "--only ," names nothing; an empty list would run the whole UI target (sign-in classes too).
  [ -n "$classes" ] || { echo "FAIL  ui-sample: --only named no class" >&2; exit 2; }
fi
# UI_SAMPLE_PRINT_CLASSES=1: print the classes this run would take and stop (ios.ui-sample-shard-8453.test.js).
if [ "${UI_SAMPLE_PRINT_CLASSES:-}" = 1 ]; then printf '%s\n' $classes; exit 0; fi
# kosmos#8993: build for testing and stop. A generic simulator destination, so the products run on whichever simulator the
# test job makes. The products folder is replaced whole, so a half-written earlier one is never used.
if [ -n "$build_only" ]; then
  [ -z "$products$shard$only_list" ] && [ "$uikit" = 0 ] && [ "$keep" = 0 ] && [ "$oldest" = 0 ] || { echo "ui-sample: --build-only takes no other option" >&2; exit 2; }
  # It replaces the folder whole, so only an empty one or a products folder this script made (it holds the marker
  # .ui-sample-products, written only here).
  if [ -e "$build_only" ] && [ -n "$(ls -A "$build_only" 2>/dev/null)" ] && [ ! -f "$build_only/.ui-sample-products" ]; then
    echo "ui-sample: $build_only is not empty and is not a products folder, so nothing was built into it" >&2; exit 2
  fi
  bwork="$(mktemp -d)"
  trap 'rm -rf "${bwork:?}"' EXIT
  trap 'exit 143' TERM; trap 'exit 130' INT HUP
  blog="$bwork/build.log"
  # ARCHS: this Mac's own architecture only, as `xcodebuild test` on one simulator built; a generic destination alone
  # builds every simulator architecture (measured: x86_64 and arm64), twice the work for a slice no simulator here runs.
  if ( cd "$here/.." && xcodebuild build-for-testing -project Kosmos.xcodeproj -scheme Kosmos -configuration Debug \
         -destination 'generic/platform=iOS Simulator' ARCHS="$(uname -m)" ONLY_ACTIVE_ARCH=NO -derivedDataPath "$bwork/dd" > "$blog" 2>&1 ); then
    rm -rf "${build_only:?}"; mkdir -p "$build_only" || { echo "FAIL  ui-sample build: could not make $build_only" >&2; exit 1; }
    : > "$build_only/.ui-sample-products"   # first, so a copy cut short can be built into again
    cp -R "$bwork/dd/Build/Products/." "$build_only/" || { echo "FAIL  ui-sample build: the products could not be copied" >&2; exit 1; }
    # The stamp --products compares: this Xcode, this Mac's architecture, and the commit built (named if it differs).
    { xcodebuild -version && uname -m; } > "$build_only/xcode-version" || { echo "FAIL  ui-sample build: no Xcode version" >&2; exit 1; }
    git -C "$here/.." rev-parse HEAD > "$build_only/built-from" 2>/dev/null || :
    run_file="$(find "$build_only" -maxdepth 1 -name '*.xctestrun' | head -1)"
    if [ -z "$run_file" ]; then echo "FAIL  ui-sample build: no .xctestrun in the products" >&2; exit 1; fi
    echo "PASS  ui-sample build: $(basename "$run_file"), $(head -1 "$build_only/xcode-version")"
    exit 0
  fi
  echo "FAIL  ui-sample build: xcodebuild build-for-testing failed; its last lines:" >&2
  tail -40 "$blog" >&2
  exit 1
fi
# kosmos#8993: products from this same Xcode (and architecture) are tested without building; anything else is built here.
run_file=""
if [ -n "$products" ] && [ -d "$products" ]; then products="$(cd "$products" && pwd)"; fi   # xcodebuild runs from ios/
if [ -n "$products" ]; then
  # Exactly one: a scheme with several test plans would leave one per plan, and taking the first found would be a guess.
  cands="$(find "$products" -maxdepth 1 -name '*.xctestrun' 2>/dev/null)"
  cand=""; [ "$(printf '%s\n' "$cands" | grep -c .)" = 1 ] && cand="$cands"
  if [ -z "$cand" ]; then
    echo "ui-sample: not exactly one built test run in $products, so the app is built here"
  elif [ "$(cat "$products/xcode-version" 2>/dev/null)" != "$({ xcodebuild -version && uname -m; } 2>/dev/null)" ]; then
    echo "${GITHUB_ACTIONS:+::warning::}ui-sample: the products were built by another Xcode or for another architecture ($(head -1 "$products/xcode-version" 2>/dev/null || echo unknown)), so the app is built here"
  elif built="$(cat "$products/built-from" 2>/dev/null)"; head_now="$(git -C "$here/.." rev-parse HEAD 2>/dev/null)"; \
       [ -z "$built" ] || [ -z "$head_now" ] || [ "$built" != "$head_now" ] || [ -n "$(git -C "$here/.." status --porcelain -- ios 2>/dev/null)" ]; then
    # Another commit, an unknown one, or uncommitted changes under ios/: testing those products could pass a change
    # they do not contain, so the app is built here. (CI never takes this: uibuild and the UI jobs share one commit.)
    echo "${GITHUB_ACTIONS:+::warning::}ui-sample: the products were not built from this checkout as it is (${built:0:10}), so the app is built here"
  else
    run_file="$cand"
  fi
fi
if [ "$(defaults read com.apple.iphonesimulator ConnectHardwareKeyboard 2>/dev/null)" = 1 ]; then
  echo "FAIL  ui-sample: the Simulator's hardware keyboard is on (ConnectHardwareKeyboard), which hides the on-screen keyboard" >&2
  exit 1
fi
work="$(mktemp -d)"
udid=""
old_udid=""   # kosmos#9811: the first simulator, when a second was made; deleted again here in case that delete failed
follower=""
cleanup() {
  [ -n "$follower" ] && kill "$follower" 2>/dev/null
  [ -n "$old_udid" ] && { xcrun simctl shutdown "$old_udid" >/dev/null 2>&1; xcrun simctl delete "$old_udid" >/dev/null 2>&1; }
  [ -n "$udid" ] && { xcrun simctl shutdown "$udid" >/dev/null 2>&1; xcrun simctl delete "$udid" >/dev/null 2>&1; }
  if [ "$keep" = 1 ]; then echo "kept: $work"; else rm -rf "${work:?}"; fi
}
trap cleanup EXIT
trap 'exit 143' TERM; trap 'exit 130' INT HUP
# Review 1: the newest runtime the SELECTED Xcode can run (its simulator SDK), not merely the newest installed: a CI image
# carries several Xcodes, and a runtime newer than the selected one's SDK is refused as a destination.
sdk="$(xcrun --sdk iphonesimulator --show-sdk-version 2>/dev/null)"
[ -n "$sdk" ] || echo "ui-sample: no iOS simulator SDK found; the runtime is not capped" >&2
cap="$(printf '%s' "${sdk:-999}" | tr . -)"
# kosmos#9932 review 1: --oldest never goes below the app's own minimum (IPHONEOS_DEPLOYMENT_TARGET, the highest any target
# sets): xcodebuild refuses a simulator older than that before any test starts.
floor="$(sed -n 's/.*IPHONEOS_DEPLOYMENT_TARGET = \([0-9.]*\);.*/\1/p' "$here/../Kosmos.xcodeproj/project.pbxproj" 2>/dev/null | sort -V | tail -1 | tr . -)"
# Whole identifiers only, then only the general ones: a runtime made for one device (the xcode-27 image carries
# iOS-27-2-iPhone19-4, the Duo's) cannot make the phones below, and a pattern stopping at the digits read it as "iOS-27-2-".
runtime="$(xcrun simctl list runtimes available | sed -n 's/.*\(com\.apple\.CoreSimulator\.SimRuntime\.iOS-[0-9A-Za-z-]*\).*/\1/p' \
  | grep -E '[.]iOS-[0-9]+(-[0-9]+)*$' | sort -V | awk -v cap="$cap" -v oldest="$oldest" -v floor="${floor:-0}" '{ v = $0; sub(/.*iOS-/, "", v); if (cmp(v, cap) <= 0) { last = $0; if (first == "" && cmp(v, floor) >= 0) first = $0 } }
      function cmp(a, b,   x, y, i, n) { n = split(a, x, "-"); split(b, y, "-"); for (i = 1; i <= 3; i++) { if (x[i] + 0 < y[i] + 0) return -1; if (x[i] + 0 > y[i] + 0) return 1 } return 0 }
      END { print (oldest == 1 ? first : last) }')"
[ -n "$runtime" ] || { echo "FAIL  ui-sample: no iOS simulator runtime at or below the iphonesimulator SDK ${sdk:-?}" >&2; exit 1; }
# The smallest current phone this Xcode knows: the "e" model if there is one, else the newest plain iPhone.
types="$(xcrun simctl list devicetypes | sed -n 's/.*(\(com\.apple\.CoreSimulator\.SimDeviceType\.iPhone-[0-9]*e\{0,1\}\))$/\1/p' | sort -V)"
dtype="$(printf '%s\n' "$types" | grep -E 'iPhone-[0-9]+e$' | tail -1)"
[ -n "$dtype" ] || dtype="$(printf '%s\n' "$types" | grep -E 'iPhone-[0-9]+$' | tail -1)"
[ -n "$dtype" ] || { echo "FAIL  ui-sample: no iPhone simulator type found" >&2; exit 1; }
# kosmos#9932: an old runtime cannot make the newest phones, so --oldest tries the "e" models, then the plain ones, newest
# first, and takes the first this runtime accepts (still the least room above the keyboard it can draw).
try_types="$dtype"
[ "$oldest" = 1 ] && try_types="$(printf '%s\n' "$types" | grep -E 'iPhone-[0-9]+e$' | sort -rV) $(printf '%s\n' "$types" | grep -E 'iPhone-[0-9]+$' | sort -rV)"
# A function, so the run can be given a new simulator once (kosmos#9811, below). $1 keeps the two names apart.
new_simulator() {   # sets udid; says why and returns 1 if it could not
  udid=""; why=""
  for t in ${try_types:-$dtype}; do
    # Review 1: simctl's own words are kept (the last refusal), so a red run still says why.
    udid="$(xcrun simctl create "kosmos-ui-sample-$$${1:-}" "$t" "$runtime" 2>"${work:-${TMPDIR:-/tmp}}/create.err")" && [ -n "$udid" ] && { dtype="$t"; break; }
    udid=""; why="$(tail -1 "${work:-${TMPDIR:-/tmp}}/create.err" 2>/dev/null)"
  done
  [ -n "$udid" ] || { echo "FAIL  ui-sample: no simulator could be made on $runtime (tried: $(printf '%s ' ${try_types:-$dtype} | sed 's/com\.apple\.CoreSimulator\.SimDeviceType\.//g'))${1:+ (for the second try)}${why:+: $why}" >&2; return 1; }
  xcrun simctl boot "$udid" && xcrun simctl bootstatus "$udid" -b >/dev/null || { echo "FAIL  ui-sample: the simulator did not boot${1:+ (for the second try)}" >&2; return 1; }
}
make_simulator() { new_simulator "$@" || exit 1; }
make_simulator
if [ "${UI_SAMPLE_PRINT_RUNTIME:-}" = 1 ]; then printf '%s %s\n' "$runtime" "$dtype"; exit 0; fi
echo "ui-sample: ${dtype##*.} on ${runtime##*.}, the $arm arm's classes on the UIKit chat list"
only=""; want=0
for c in $classes; do only="$only -only-testing:KosmosUITests/${c%%:*}"; want=$((want + ${c##*:})); done
log="$work/xcodebuild.log"
# kosmos#8221 slice 14 (kosmos#9864: every run that draws the UIKit list, both arms): on the UIKit run, a test that runs past 7 minutes is stopped (failed by xcodebuild; the tally never
# sees it, so it is named as TIMED OUT below, on a pass as well as a failure). With its retry
# (-retry-tests-on-failure) one hang costs up to 14 minutes, which still fits each part's 75 (kosmos#8453); two hangs may not.
allow="-test-timeouts-enabled YES -default-test-execution-time-allowance 420 -maximum-test-execution-time-allowance 420"
# kosmos#9346: xcodebuild writes to $log, so until it ends the job's own output says nothing, and a job cancelled at its time
# limit (a hang) never reaches the summary below that would name the test. So each test case's start and end is copied to
# the output as it happens, every few seconds: a hang's last "started" line is the stuck test. Whole lines only (wc -l
# counts finished lines), so a half-written line is never printed.
case_lines() { grep -E "^Test Case '-\[KosmosUITests\.[A-Za-z0-9_]+ [A-Za-z0-9_]+\]' (started|passed|failed|skipped)" | sed 's/^/ui-sample: /'; }
shown=0
show_new() {
  local now
  [ -f "$log" ] || return 0
  now="$(wc -l < "$log" | tr -d ' ')"
  [ "$now" -gt "$shown" ] || return 0
  sed -n "$((shown + 1)),${now}p" "$log" | case_lines
  shown=$now
  # The follower runs in its own process, so its progress is kept here; written whole (a temp file, then mv), so a kill
  # mid-write never leaves the drain an empty count (review 1).
  echo "$shown" > "$work/follow.at.new" && mv -f "$work/follow.at.new" "$work/follow.at"
}
# kosmos#9366: the follower is never killed mid-look. Stopping it with a flag lets it finish the look it is in (print,
# then its saved count), so the drain below starts from a count that matches what was printed: no line twice. It
# checks the flag every step (half a second), so stopping waits at most about one look plus a step.
follow() {
  local waited
  while [ ! -f "$work/follow.stop" ]; do
    show_new
    waited=0
    # A look every TICKS x STEP seconds (10 x 0.5 = 5 s here; the follower test runs it faster).
    while [ ! -f "$work/follow.stop" ] && [ "$waited" -lt "${UI_SAMPLE_FOLLOW_TICKS:-10}" ]; do
      sleep "${UI_SAMPLE_FOLLOW_STEP:-0.5}"; waited=$((waited + 1))
    done
  done
}
follow &
follower=$!
[ -n "$run_file" ] && echo "ui-sample: testing the shared build ($(basename "$run_file"))"
# kosmos#8993: the same test arguments either way; only how the app is had differs (built here, or the shared products).
# Appends to $log (the first run makes it): the follower counts the log's lines, so the log is never cut short under it.
# shellcheck disable=SC2086  # $only, $skip and $allow are lists of separate arguments
run_xcodebuild() {
  # kosmos#11471: MarketplaceUITests reads the repo's web/ (the layout and its art) from where THIS run's checkout is,
  # since the tests may be built on another runner, at another path (KOSMOS_MARKET_WEB in the test).
  # Exported, so the two xcodebuild lines stay alike (ios.uibuild-8993.test.js).
  TEST_RUNNER_KOSMOS_MARKET_WEB="$(cd "$here/../.." && pwd)/web"; export TEST_RUNNER_KOSMOS_MARKET_WEB
  if [ -n "$run_file" ]; then
    ( cd "$here/.." && TEST_RUNNER_KOSMOS_UI_PLUS=1 TEST_RUNNER_KOSMOS_UI_SAMPLE=1 xcodebuild test-without-building -xctestrun "$run_file" -destination "id=$udid" \
        -retry-tests-on-failure -test-iterations 2 $only $skip $allow -derivedDataPath "$work/dd" -resultBundlePath "$work/result.xcresult" >> "$log" 2>&1 )
  else
    ( cd "$here/.." && TEST_RUNNER_KOSMOS_UI_PLUS=1 TEST_RUNNER_KOSMOS_UI_SAMPLE=1 xcodebuild test -project Kosmos.xcodeproj -scheme Kosmos -destination "id=$udid" \
        -retry-tests-on-failure -test-iterations 2 $only $skip $allow -derivedDataPath "$work/dd" -resultBundlePath "$work/result.xcresult" >> "$log" 2>&1 )
  fi
}
# kosmos#10739 START: the app is opened once before the checks, so no check is the one that meets a cold simulator.
# A part's FIRST test meets a simulator booted a few minutes before, and on a hosted Mac the app sometimes does not start
# there: "Timed out while launching application", "Failed to get background assertion", or it starts so late that a check
# gives up. It reads as that test's failure (A11yActionsUITests, then first in --uikit 2/2, failed so on three branches on
# 12-09 and 12-10, and nearly every test after it passed). #9582's opener does this for the lazy list's halves, as a check that
# counts; #10478 answers one of the three, after the fact. So one short test runs first in a run of its own, with its own
# log and result, and its result is never counted: the checks below decide the job.
# It runs the lazy opener's test because that is one test, and the one seen taking the cold start there. A failed check in
# that test says nothing about the simulator (the lazy run has the same test as a check), so only a launch failure, a try
# stopped at its time limit, or a run that died makes the simulator "cold". Then: a new simulator, once, and one more
# warm-up on it. Still cold, or no new simulator to be had: the checks run all the same.
# Only on --uikit: the lazy parts have their opener.
# Only on a shared build (--products, as CI runs it): without one the warm-up would build the app too, and a build that
# failed would read as a cold simulator.
# The time: a new simulator only if the first warm-up ended within UI_SAMPLE_WARM_BEFORE seconds of the script's start (10
# minutes). 5 minutes of the job before this script, 10 here, 2 for the simulator and two tries of 3 is 23 of the job's 75,
# which leaves 52 for a part. #9811's limit below leaves out the time spent here (warm_spent), so a slow warm-up does not
# take its second try away; #10478's counts it, as that limit keeps the job inside its 75 minutes.
warm_before="${UI_SAMPLE_WARM_BEFORE:-600}"
case "$warm_before" in ''|*[!0-9]*) warm_before=0 ;; esac
# "cold" or "not cold", by the last try in the log. A log with no try in it is cold.
warm_state() {
  awk '/^Test Case .* started/ { s = "cold"; over = 0 }
       /error: -\[KosmosUITests\./ { s = (over || $0 ~ /Timed out while launching application|Failed to get background assertion for target app/) ? "cold" : "not cold" }
       /^Test Case .* passed/ { s = "not cold" }
       /^Test Case .* exceeded execution time allowance/ { s = "cold"; over = 1 }
       END { print (s == "" ? "cold" : s) }' "$1" 2>/dev/null
}
warm_up() {   # run_xcodebuild reads these four; they are this function's own, so the checks' run is as it was
  local log="$work/warm$1.log" only=" -only-testing:KosmosUITests/AIPoliciesUITests" skip="" at=$SECONDS
  local allow="-test-timeouts-enabled YES -default-test-execution-time-allowance 180 -maximum-test-execution-time-allowance 180"
  echo "ui-sample: warm-up$1: opening the app once before the checks (kosmos#10739)"   # before it, so a hang here is named (#9346)
  run_xcodebuild
  rm -rf "${work:?}/result.xcresult"   # xcodebuild refuses a result that is already there
  warm="$(warm_state "$log")"   # the script's own: read below
  echo "ui-sample: warm-up$1: the simulator is $warm, after $((SECONDS - at)) s"
  grep -h 'error: -\[KosmosUITests\.' "$log" 2>/dev/null | cut -c1-300 | sed 's/^/ui-sample:   /'
}
warm_spent=0
if [ "$uikit" = 1 ] && [ -n "$run_file" ]; then
  warm_at=$SECONDS
  warm_up ""
  if [ "$warm" = cold ] && [ "$SECONDS" -ge "$warm_before" ]; then
    echo "ui-sample: $((SECONDS / 60)) minutes in: too late for a new simulator, so the checks run on this one"
  elif [ "$warm" = cold ]; then
    # Stopped, not deleted, until the new one is up: if none can be made, the checks still have this one.
    xcrun simctl shutdown "$udid" >/dev/null 2>&1; old_udid="$udid"; udid=""
    if new_simulator "-warm" 2>"$work/newsim.txt"; then
      echo "ui-sample: the checks run on a new simulator"
      [ -n "${GITHUB_ACTIONS:-}" ] && echo "::warning title=ui-sample::the app did not open on the first simulator (kosmos#10739); the checks run on a new one"
      xcrun simctl delete "$old_udid" >/dev/null 2>&1
      warm_up "-again"
    else
      echo "ui-sample: no new simulator could be made, so the checks run on the first one:"
      sed -e 's/^FAIL  ui-sample: //' -e 's/ (for the second try)$//' -e 's/^/ui-sample:   /' "$work/newsim.txt" 2>/dev/null   # not as a FAIL: the job has not failed
      [ -n "$udid" ] && { xcrun simctl shutdown "$udid" >/dev/null 2>&1; xcrun simctl delete "$udid" >/dev/null 2>&1; }
      udid="$old_udid"; old_udid=""
      xcrun simctl boot "$udid" >/dev/null 2>&1; xcrun simctl bootstatus "$udid" -b >/dev/null 2>&1
    fi
  fi
  warm_spent=$((SECONDS - warm_at))
fi
# kosmos#10739 END
run_xcodebuild
rc=$?
# kosmos#9811: xcodebuild can give up before ANY test starts (exit 70 on a hosted Mac, 12-03: "0 of 44 ran", and the job
# was red for a PR whose tests never ran). That says nothing about the tests, so the run is given a new simulator and one
# more try, in this same job, and says so. Only on the sign that was measured, exit 70 with no test case started and no
# failed build: any other exit stands (65 is what a failed test gives; other causes of it were not looked into), and so
# does a run in which a test started, passed or failed, so a real red is never tried away. Widen it only for another
# sign that has been seen in a real log.
# What was measured on 12-03 is the job's output, not xcodebuild's own log (that went with the runner): it held no test
# case's start, and this script copies every start to the output, so "none started" was seen, not only "none finished".
# This trusts xcodebuild to have written its test lines before it died. If the second try passes, CI keeps nothing of
# the first but the lines printed here (its result is uploaded only from a red job; by hand, --keep keeps it).
# Once only: a second run that starts no test either is the failure it was.
# Not past UI_SAMPLE_RETRY_BEFORE seconds into the script (10 minutes; the measured one, on a shared build, gave up
# about 5 minutes into its job, run 47143471724; a run that builds the app itself, about 12 minutes on CI by ios.yml's own note, is usually past it and is not tried again): a second run
# cut off at the job's limit would lose the summary below (kosmos#9346). The sum: about 5 minutes of the job before this
# script, 10 here (and kosmos#10739's warm-up on --uikit, not counted: at most about 14, two tries of 3 minutes on each of two simulators, which then leaves 44 of the 75), then a whole part (about 34 minutes of tests at the median since kosmos#11896) is about 49 of the job's
# 75, which leaves room for a longer part and one hung test (up to 14 on the UIKit list, both arms since kosmos#9864).
# Not limited: the simulator calls themselves. A delete or a boot that hangs holds the job to its limit, as the first
# boot above already can.
retried=""
no_test_started() {   # $1 the log, $2 xcodebuild's exit code
  [ "$2" -eq 70 ] || return 1
  grep -q -E "^Test Case '-\[KosmosUITests\.[A-Za-z0-9_]+ [A-Za-z0-9_]+\]' (started|passed|failed|skipped)|^\*\* (TEST )?BUILD FAILED \*\*|Testing cancelled because the build failed" "$1"
  [ $? -eq 1 ]   # 1 is "no such line"; a grep that could not read the log (2) is not a reason to try again
}
if no_test_started "$log" "$rc"; then
  retry_before="${UI_SAMPLE_RETRY_BEFORE:-600}"
  case "$retry_before" in ''|*[!0-9]*) retry_before=0 ;; esac   # not a number: no second try, never an endless window
  if [ "$((SECONDS - ${warm_spent:-0}))" -ge "$retry_before" ]; then   # kosmos#10739: the warm-up's time is not counted
    echo "ui-sample: xcodebuild exited $rc before any test started, $((SECONDS / 60)) minutes in: too late for a second try in this job (kosmos#9811)"
  else
    echo "ui-sample: xcodebuild exited $rc before any test started; trying once more on a new simulator (kosmos#9811). Its last lines:"
    tail -n 12 "$log" 2>/dev/null | cut -c1-300 | sed 's/^/ui-sample:   /'
    [ -n "${GITHUB_ACTIONS:-}" ] && echo "::warning title=ui-sample::xcodebuild exited $rc before any test started; trying once more on a new simulator"
    # kosmos#10739: if the warm-up made a new simulator, the first one is deleted again now, as cleanup would have.
    [ -n "$old_udid" ] && { xcrun simctl shutdown "$old_udid" >/dev/null 2>&1; xcrun simctl delete "$old_udid" >/dev/null 2>&1; }
    xcrun simctl shutdown "$udid" >/dev/null 2>&1; xcrun simctl delete "$udid" >/dev/null 2>&1; old_udid="$udid"; udid=""
    # The first try's result is the only record of why xcodebuild gave up, and xcodebuild refuses a bundle that is
    # already there: so it is moved aside, and copied beside the failed result now (CI uploads it only if the job ends
    # red; if the second try passes the copy is not uploaded, and the lines printed above are the record).
    if [ -d "$work/result.xcresult" ]; then
      if [ -n "${UI_SAMPLE_FAILED_RESULT:-}" ]; then
        try1="${UI_SAMPLE_FAILED_RESULT%.xcresult}-try1.xcresult"
        rm -rf "${try1:?}"   # cp -R into a folder that is already there would nest the copy inside it
        cp -R "$work/result.xcresult" "$try1" && echo "ui-sample: the first try's result copied to $try1 (CI keeps it only if this job fails)"
      fi
      mv "$work/result.xcresult" "$work/result-try1.xcresult" || rm -rf "${work:?}/result.xcresult"
    fi
    retried=" (on a second try, a new simulator: xcodebuild exited $rc before any test started the first time)"
    make_simulator "-again"
    printf '\n' >> "$log"   # the first run may have died mid-line: the second run's first line starts on its own
    run_xcodebuild
    rc=$?
    no_test_started "$log" "$rc" && echo "ui-sample: the second try started no test either (xcodebuild exited $rc)"
  fi
fi
# kosmos#10478 START: a test whose app never launched gets a new simulator and one more run.
# On a hosted Mac the simulator sometimes does not get the app running ("Failed to launch ... Timed out while launching
# application via Xcode", then on xcodebuild's own retry, same simulator, "Failed to get background assertion for target
# app"). Measured 11-24 to 12-08: 8 jobs, and in 6 (3 on main) it was the whole red verdict; in all four logs that print
# test starts it was the first test, on a cold simulator, and the same simulator's retry failed again in 7 of 8. That says
# nothing about the test, which never ran a step. So when EVERY still-red test failed only with those words, the simulator
# is replaced and only those tests run once more, in this job, and the output says so. A test with any other failure line
# (an assertion, a UI query that timed out) is a real red and is never run again here, and nor is anything beside it:
# with a real red in the job the job is red anyway. At most UI_SAMPLE_RELAUNCH_MAX tests (1: every sighting had one,
# and the sum below is for one), and not past
# UI_SAMPLE_RELAUNCH_BEFORE seconds into the script (45 minutes): about 5 minutes of the job come before this script, a
# new simulator is about 2, and one test with its retry is at most 14 on the UIKit list (two 7-minute allowances), which
# is 66 of the job's 75; a run with no per-test allowance (none since kosmos#9864: both arms have it) is given the UIKit
# list's 7 minutes for the relaunch (review 1:
# the longest UI test measured is under 2). Once only, like #9811's.
# Review 2: the words themselves, never the bare "Failed to launch" prefix, which an app crashing at launch also prints.
launch_words='Timed out while launching application|Failed to get background assertion for target app'
# The line written to the log before the relaunch run. Set here, above the functions, because tries_carried_lines reads it.
relaunch_mark="ui-sample: kosmos#10478 relaunch run starts here"
# kosmos#10478 (launchhang): the cold simulator's retry can also hang INSIDE the launch until the per-test allowance
# stops it (run 49083655211, 12-13: the first try "Timed out while launching", the retry "Test exceeded execution time
# allowance of 7 minutes" as the direct child of "Launch io.kosmos.app", no step run). The log's words cannot tell that
# from a test that hung after launching (a real red, review 2), so for a test with a try stopped at its allowance the
# result bundles decide: result-launch1.xcresult (the first run, kept when this block relaunched) and result.xcresult
# (the latest run; #9811's result-try1 never held a test, since that retry runs only when none ran). launch_hung is
# true only when, in every such bundle that holds the test (every copy of it there, its tries found at any depth below
# it, kosmos#11514), each failed try's messages are all the
# launch words or the allowance; and, across those bundles, at least one try was stopped at the allowance and at
# least one timed out launching ("Timed out while launching application"); and in the activities, every try that shows
# an allowance stop shows it only as a DIRECT child of "Launch <app>" inside its first step after its setup, and at
# least as many tries show one as there are allowance messages. Those are counted, not paired try by try; the messages
# themselves already had to be launch failures or the allowance. Not direct means the launch had got further (an
# "idle" wait, where the app's own start can be what hangs; launchhang review 2), and a later launch means a step had
# run (review 1). A bundle
# that does not hold the test is skipped; one that cannot be read, or anything else, is false, and false is always the
# safe answer (a real red). So these read as real reds on purpose: a launch from inside "Set Up" (only the first step
# after it is the launch), a try with two allowance messages, and an unreadable first bundle even if the other could
# decide. Accepted risk, bounded: an app that truly deadlocks inside its own launch, after a first try that timed out
# launching, also matches; it gets one new simulator and stays red if it hangs again, but is then named APP DID NOT
# LAUNCH (a launch timeout, not a failed check), which points at the simulator rather than the app.
# Uncached on purpose: it runs only for a red test with an allowance stop, once in the relaunch decision and once in
# the summary, and reads the whole run's tests answer each time (a second or so for a large one).
# kosmos#11514: xcresulttool gets UI_SAMPLE_XCRESULT_LIMIT seconds (60; it takes a second or so on a large bundle), and
# running out is the safe answer. Not pin_report's `perl -e 'alarm 20; exec @ARGV'`: that exec runs the program on PATH,
# never a shell function, so the tests' fake xcrun would be bypassed. The command runs in the background and a watchdog
# ends it. The watchdog's output goes to /dev/null, so a sleep of its that outlives it (one second at most) holds no pipe. On a real Mac the
# process ended is xcrun's; anything it started may outlive it, writing to a file this script removes anyway. Once a
# read has ended with status 128 or more (the watchdog's signal, a crash, or such an exit code), xcresult_gave_up is 1 and launch_hung answers
# false at once for the rest of the run (review 5: otherwise every red test with an allowance stop would wait out the
# limit again).
xcresult_gave_up=0
xcresult_give_up() {   # said once, so a reader can tell bundles skipped from bundles read (review 7)
  [ "$xcresult_gave_up" = 1 ] && return
  xcresult_gave_up=1
  echo "ui-sample: xcresulttool ended with status 128 or more (its time limit, a crash or such an exit code): the result bundles are not read again in this run, so a test stopped at its allowance stays a real red (kosmos#11514)"
}
with_limit() {   # $1 seconds, then the command: its status, or not 0 when the time ran out
  local s="$1" p w r; shift
  "$@" & p=$!
  # kosmos#11855: the watcher sleeps a second at a time and has no trap. A trapped TERM that came just before its `wait`
  # began was run only when the sleep ended, so a quick command waited out the whole limit (4 in 1500 under /bin/bash
  # 3.2). Untrapped, the kill ends it at once; the one-second sleep it was in ends by itself.
  # 10#: a limit written 08 is eight seconds, not an octal error that would leave no limit at all.
  ( n=$((10#$s)); while [ "$n" -gt 0 ]; do sleep 1; n=$((n - 1)); done; kill "$p" 2>/dev/null ) >/dev/null 2>&1 </dev/null & w=$!
  wait "$p"; r=$?
  kill "$w" 2>/dev/null; wait "$w" 2>/dev/null
  return "$r"
}
launch_hung() {   # $1 a test (Class.test)
  local b rc stop=0 words=0 tj aj id="${1%%.*}/${1##*.}()" lim="${UI_SAMPLE_XCRESULT_LIMIT:-60}"   # rc is local: the script's own $rc is xcodebuild's
  case "$lim" in ''|*[!0-9]*) lim=60 ;; esac
  [ "$lim" -gt 0 ] || lim=60   # 0, 00 and the like would end every read at once
  [ "$xcresult_gave_up" = 1 ] && return 1
  tj="$work/launchhang-tests.json"; aj="$work/launchhang-activities.json"
  for b in "$work/result-launch1.xcresult" "$work/result.xcresult"; do
    [ "$xcresult_gave_up" = 1 ] && { rm -f "${tj:?}" "${aj:?}"; return 1; }   # review 8: also between bundles
    [ -d "$b" ] || continue
    # </dev/null: the callers read their test names from a here-document on stdin.
    # A status of 128 or more: a signal, or an exit code that high; either way the bundles are not read again.
    with_limit "$lim" xcrun xcresulttool get test-results tests --path "$b" > "$tj" 2>/dev/null </dev/null \
      || { [ $? -ge 128 ] && xcresult_give_up; rm -f "${tj:?}" "${aj:?}"; return 1; }
    with_limit "$lim" xcrun xcresulttool get test-results activities --path "$b" --test-id "$id" > "$aj" 2>/dev/null </dev/null \
      || { [ $? -ge 128 ] && xcresult_give_up; : > "$aj"; }
    rc=0
    # Exit 0: a stop and a launch timeout in this bundle; 6: a stop only; 5: a launch timeout only; 7: launch failures
    # only, none of them the timeout; 4: the bundle does not hold the test (skipped); anything else: not a launch.
    # The program is in single quotes: no apostrophe anywhere in it, comments included.
    perl -MJSON::PP -e '
      # Any unexpected error is the safe answer, never an exit code that means something. $^S is true inside an eval:
      # a die a module catches there itself is not an error of ours (kosmos#11514).
      $SIG{__DIE__} = sub { exit 3 unless $^S };
      my ($id, $tf, $af, $lw) = @ARGV;
      my $rd = sub { open(my $h, "<", $_[0]) or return undef; local $/; return decode_json(<$h>) };   # bad JSON dies: exit 3
      my $t = $rd->($tf) or exit 3;
      my @cases; my $find; $find = sub { my $n = shift;   # every copy of the test (another configuration is another)
        if (($n->{nodeType} // "") eq "Test Case" && ($n->{nodeIdentifier} // "") eq $id) { push @cases, $n; return }
        $find->($_) for @{ $n->{children} // [] } };
      $find->($_) for @{ $t->{testNodes} // [] };
      exit 4 unless @cases;
      my @reps;
      for my $case (@cases) {
        # The tries at any depth below the test (not inside another try), not only its direct children (kosmos#11514: an
        # Xcode that puts them under "Test Case Run" nodes would otherwise read as one try with no message). A message
        # outside every try, on the test or on a node between it and its tries, must be a launch failure or the
        # allowance too. Where tries were found, a node between that failed and has no try below it is a real red,
        # whatever messages it holds: there is no try to read them against. (A test with no tries is read as one try, as
        # before.)
        my (@r, @loose); my $lost = 0; my $walk; $walk = sub { my $n = 0; for my $c (@{ $_[0]{children} // [] }) {
          my $ty = $c->{nodeType} // "";
          if ($ty eq "Repetition") { push @r, $c; $n++ }
          elsif ($ty eq "Failure Message") { push @loose, $c->{name} // "" }
          else { my $k = $walk->($c); $lost++ if !$k && ($c->{result} // "") eq "Failed"; $n += $k } } return $n };
        $walk->($case);
        if (@r) {
          exit 1 if $lost;
          for (@loose) { exit 1 unless /exceeded execution time allowance/ || /$lw/ }
          push @reps, @r;
        } else { push @reps, $case }   # one try: its messages hang off the test itself
      }
      my ($failed, $stopped, $timedout) = (0, 0, 0);
      for my $r (@reps) {
        next unless ($r->{result} // "") eq "Failed";
        $failed++;
        my @m = map { $_->{name} // "" } grep { ($_->{nodeType} // "") eq "Failure Message" } @{ $r->{children} // [] };
        exit 1 unless @m;   # a try that failed with no message (a crash) is not a launch
        for (@m) {
          if (/exceeded execution time allowance/) { $stopped++ }
          elsif (/$lw/) { $timedout++ if /Timed out while launching application/ }
          else { exit 1 }
        }
      }
      exit 1 unless $failed;
      exit($timedout ? 5 : 7) unless $stopped;
      my $acts = $rd->($af) or exit 3;
      my $hang = sub { ($_[0]{title} // "") =~ /exceeded execution time allowance/ };
      my $count; $count = sub { my $n = shift; my $c = $hang->($n) ? 1 : 0; $c += $count->($_) for @{ $n->{childActivities} // [] }; $c };
      my $inside = 0;
      for my $run (@{ $acts->{testRuns} // [] }) {
        my @top = @{ $run->{activities} // [] };
        my $all = 0; $all += $count->($_) for @top;
        next unless $all;
        my $i = 0; $i++ while $i < @top && (($top[$i]{title} // "") =~ /^(Start Test at |Set Up$)/);
        my $first = $i < @top ? $top[$i] : {};
        my @launch = ($first->{title} // "") =~ /^Launch \S+$/ ? ($first)
          : ($first->{title} // "") =~ /^Open \S+$/ ? grep { ($_->{title} // "") =~ /^Launch \S+$/ } @{ $first->{childActivities} // [] } : ();
        my $direct = 0; for my $l (@launch) { $direct += grep { $hang->($_) } @{ $l->{childActivities} // [] } }
        exit 1 unless $direct && $direct == $all;   # every stop in this try is a direct child of its first launch
        $inside++;
      }
      exit 1 unless $inside >= $stopped;   # each stopped try showed its stop there
      exit($timedout ? 0 : 6);
    ' "$id" "$tj" "$aj" "$launch_words" || rc=$?
    case "$rc" in
      0) stop=1; words=1 ;;
      6) stop=1 ;;
      5) words=1 ;;
      4|7) ;;
      *) rm -f "${tj:?}" "${aj:?}"; return 1 ;;
    esac
  done
  rm -f "${tj:?}" "${aj:?}"
  [ "$stop" = 1 ] && [ "$words" = 1 ]
}
tries_carried_lines() {   # $1 a test (Class.test): false when a try of it failed with no error line and no allowance line
  local tc="Test Case '-[KosmosUITests.${1%%.*} ${1##*.}]'" from=1   # 1: from the top (#9811's earlier try runs only when no test started)
  grep -q -x -F "$relaunch_mark" "$log" 2>/dev/null && from=0
  awk -v on="$from" -v m="$relaunch_mark" -v s="$tc started" -v fl="$tc failed" -v x="$tc exceeded execution time allowance" \
    -v e="error: -[KosmosUITests.${1%%.*} ${1##*.}] : " '
    function done_try() { if (failed && !said) bad = 1; failed = 0; said = 0 }
    !on { if ($0 == m) on = 1; next }
    index($0, s) { done_try(); next }
    index($0, x) { if (failed && said) done_try(); said = 1; next }
    index($0, fl) { if (failed) done_try(); failed = 1; next }
    index($0, e) { if (failed && said) done_try(); said = 1 }
    END { done_try(); exit bad }' "$log"
}
launch_only() {   # $1 a test (Class.test): true when it has failure lines in $log, every one is a launch failure,
  # and at least one is the launch TIMEOUT (review 1: a "Failed to launch" without it can be the app crashing at launch,
  # which is the app's fault, not the simulator's, and is never run again here).
  local lines
  lines="$(grep -F "error: -[KosmosUITests.${1%%.*} ${1##*.}] : " "$log" 2>/dev/null)"
  # kosmos#11514, kosmos#11523: the log is read try by try, from the relaunch mark when there is one and from the top when
  # there is not. A try ends at the next "started", at a second "failed", or at an error or allowance line after the try
  # already failed and carried one. A try with a "failed" line and neither an error line nor the allowance line (a crash)
  # makes the test a real red.
  tries_carried_lines "$1" || return 1
  # launchhang: a try stopped at its time allowance is judged from the result bundle, never from the words alone.
  if grep -q -F "Test Case '-[KosmosUITests.${1%%.*} ${1##*.}]' exceeded execution time allowance" "$log" 2>/dev/null \
    || printf '%s\n' "$lines" | grep -q -F 'exceeded execution time allowance'; then
    # The log's own error lines still count (launchhang review 4): one that is neither a launch failure nor the
    # allowance is a real red, whatever the bundles say (a relaunch run can leave no bundle of its own).
    printf '%s\n' "$lines" | grep -v -E "$launch_words|exceeded execution time allowance" | grep -q . && return 1
    launch_hung "$1"; return
  fi
  [ -n "$lines" ] || return 1
  printf '%s\n' "$lines" | grep -v -q -E "$launch_words" && return 1
  printf '%s\n' "$lines" | grep -q -F 'Timed out while launching application'
}
still_red() { "$here/ui-sample-tally.sh" "$log" | sed -n 's/ failed$//p'; }
relaunched=""; relaunched_tests=""
if [ "$rc" -ne 0 ]; then
  red="$(still_red)"
  nred="$(printf '%s' "$red" | grep -c .)"
  allgone=1
  if [ "$nred" -gt 0 ]; then
    while IFS= read -r t; do
      # kosmos#11523: a refusal on this rule (exit 1) is said, so it shows in the log rather than only as a missing relaunch.
      tries_carried_lines "$t"; tcl_rc=$?
      if [ "$tcl_rc" -ne 0 ]; then
        [ "$tcl_rc" -eq 1 ] && echo "ui-sample: $t: a try failed with no error line, so it is a real red and is not run again (kosmos#11523)"
        allgone=0; continue
      fi
      launch_only "$t" || allgone=0
    done <<EOF
$red
EOF
  else
    allgone=0
  fi
  relaunch_max="${UI_SAMPLE_RELAUNCH_MAX:-1}"; relaunch_before="${UI_SAMPLE_RELAUNCH_BEFORE:-2700}"
  case "$relaunch_max" in ''|*[!0-9]*) relaunch_max=0 ;; esac
  case "$relaunch_before" in ''|*[!0-9]*) relaunch_before=0 ;; esac
  if [ "$allgone" = 1 ] && [ "$nred" -gt "$relaunch_max" ]; then
    echo "ui-sample: $nred tests never launched, more than $relaunch_max: no new simulator for them (kosmos#10478)"
  elif [ "$allgone" = 1 ] && [ "$SECONDS" -ge "$relaunch_before" ]; then
    echo "ui-sample: the app never launched for $nred test(s), $((SECONDS / 60)) minutes in: too late for a new simulator in this job (kosmos#10478)"
  elif [ "$allgone" = 1 ]; then
    echo "ui-sample: the app never launched for $nred test(s) (a launch timeout, not a failed check); running only them once more on a new simulator (kosmos#10478):"
    printf '%s\n' "$red" | sed 's/^/ui-sample:   /'
    [ -n "${GITHUB_ACTIONS:-}" ] && echo "::warning title=ui-sample::the app did not launch for $(printf '%s' "$red" | paste -sd ' ' -); running them once more on a new simulator"
    # Review 1: if #9811's second try also ran, its first simulator is deleted again now, as cleanup would have.
    [ -n "$old_udid" ] && { xcrun simctl shutdown "$old_udid" >/dev/null 2>&1; xcrun simctl delete "$old_udid" >/dev/null 2>&1; }
    xcrun simctl shutdown "$udid" >/dev/null 2>&1; xcrun simctl delete "$udid" >/dev/null 2>&1; old_udid="$udid"; udid=""
    if [ -d "$work/result.xcresult" ]; then
      if [ -n "${UI_SAMPLE_FAILED_RESULT:-}" ]; then
        launch1="${UI_SAMPLE_FAILED_RESULT%.xcresult}-launch1.xcresult"
        rm -rf "${launch1:?}"
        cp -R "$work/result.xcresult" "$launch1" && echo "ui-sample: the run's result copied to $launch1 (CI keeps it only if this job fails)"
      fi
      mv "$work/result.xcresult" "$work/result-launch1.xcresult" || rm -rf "${work:?}/result.xcresult"
    fi
    relaunched=" (the app never launched for $nred test(s); they ran once more on a new simulator)"
    make_simulator "-relaunch"
    # A line of its own before the relaunch run (the tally and the follower read only Test Case lines), so the report can
    # tell what happened on the new simulator from what happened before it.
    printf '\n%s\n' "$relaunch_mark" >> "$log"
    only_all="$only"; only=""; allow_all="$allow"
    [ -n "$allow" ] || allow="-test-timeouts-enabled YES -default-test-execution-time-allowance 420 -maximum-test-execution-time-allowance 420"
    while IFS= read -r t; do only="$only -only-testing:KosmosUITests/${t%%.*}/${t##*.}"; done <<EOF
$red
EOF
    run_xcodebuild
    rc=$?
    only="$only_all"; allow="$allow_all"
    relaunched_tests="$red"
  fi
fi
# kosmos#10478 END
# kosmos#9346: the run ended, so stop following and print what came after its last look (the follower's count is its own).
# kosmos#9366: a flag, not a kill: the follower ends its current look before it stops, so its count is true.
# Review 1: if the flag cannot be written (a full disk), a kill, rather than waiting for the job's limit.
touch "$work/follow.stop" 2>/dev/null || kill "$follower" 2>/dev/null
wait "$follower" 2>/dev/null; follower=""
shown="$(cat "$work/follow.at" 2>/dev/null)"
shown="${shown:-0}"
show_new
# kosmos#8993: where the tested app is, for the failure notes below (they read its bundle id): the shared products, or
# the folder this run built into.
if [ -n "$run_file" ]; then appdir="$(dirname "$run_file")"; else appdir="$work/dd/Build/Products"; fi
# kosmos#7609: a failed test gets one more try, because this job runs on GitHub's slower runners and waits run out there. So a test
# counts once, by its last result, and one that failed then passed is FLAKY: named below, a warning on the run, and countable across runs.
tally="$("$here/ui-sample-tally.sh" "$log")"
ran="$(printf '%s\n' "$tally" | grep -c -E ' (passed|failed|skipped)$')"
skipped="$(printf '%s\n' "$tally" | grep -c ' skipped$')"   # #7654: a check that says it could not test here
failed="$(printf '%s\n' "$tally" | grep -c ' failed$')"
flaky="$(printf '%s\n' "$tally" | grep ' flaky$' | sed 's/ flaky$//')"
# kosmos#10478 review 1: a test that passed only after a new simulator was a launch timeout, not a flaky check, so it is
# kept out of the FLAKY lines (which ui-flaky-count.sh counts per test) and named RELAUNCHED instead.
relaunch_passed=""
# Review 3: only when it failed no try on the new simulator. One that failed a real check there and then passed on
# xcodebuild's retry is a real flake, and stays FLAKY.
if [ -n "$relaunched_tests" ] && [ -n "$flaky" ]; then
  after="$(sed -n "/^$relaunch_mark\$/,\$p" "$log")"
  clean=""
  while IFS= read -r t; do
    printf '%s\n' "$after" | grep -q -F "Test Case '-[KosmosUITests.${t%%.*} ${t##*.}]' failed" || clean="$clean$t
"
  done <<EOF
$relaunched_tests
EOF
  clean="${clean%
}"
  if [ -n "$clean" ]; then
    relaunch_passed="$(printf '%s\n' "$flaky" | grep -F -x -f <(printf '%s\n' "$clean"))"
    flaky="$(printf '%s\n' "$flaky" | grep -v -F -x -f <(printf '%s\n' "$clean"))"
  fi
fi
# kosmos#7609: on a red run too: each flake's first-try words, a warning on the run, and a test's own UI-NOTE lines (the log is deleted with the run).
# kosmos#9726: a flake's words are cut only at 2000: on a green run this line is all that is left of them, and A11yScroll's end with its events.
flaky_report() {
  grep -h 'UI-NOTE' "$log" | sort -u | cut -c1-200
  [ -n "$relaunch_passed" ] && printf '%s\n' "$relaunch_passed" | sed 's/^/RELAUNCHED /; s/$/: the app did not launch, then it passed on a new simulator (kosmos#10478)/'
  [ -n "$flaky" ] || return 0
  [ -n "${GITHUB_ACTIONS:-}" ] && echo "::warning title=ui-sample::FLAKY, failed once: $(printf '%s' "$flaky" | paste -sd ' ' -)"
  printf '%s\n' "$flaky" | while IFS= read -r t; do
    echo "FLAKY $t: $(grep -m1 -F "error: -[KosmosUITests.${t%%.*} ${t##*.}]" "$log" | sed 's/.*\] : //' | cut -c1-2000)"
  done
}
# kosmos#11890: a FLAKY check passed on its retry, so the job is green and its bundle would go with the run. Keep it beside
# a failed run's, so the first try's failure screenshot can be read. A copy that fails is said and never turns a pass red.
flaky_keep() {
  [ -n "${UI_SAMPLE_FAILED_RESULT:-}" ] && [ -n "$flaky" ] || return 0
  local b k
  for b in "$work/result-launch1.xcresult" "$work/result.xcresult"; do
    [ -d "$b" ] || continue
    k="${UI_SAMPLE_FAILED_RESULT%.xcresult}-flaky-$(basename "$b")"
    rm -rf "${k:?}"   # cp -R into a folder that is already there copies inside it, as the try1 and launch1 copies say
    if cp -R "$b" "$k"; then echo "  a FLAKY check's result kept for CI: $k"; else echo "  could not keep $b for CI"; fi
  done
  return 0
}
# kosmos#8221 slice 14: a test stopped at its time limit (the UIKit list, both arms) prints "exceeded execution time allowance", never "failed"
# (measured 11-10 06:59), so the tally does not count it, and one that then passed on its retry would read as a clean pass.
timedout="$(sed -n "s/^Test Case '-\[KosmosUITests\.\([A-Za-z0-9_]*\) \([A-Za-z0-9_]*\)\]' exceeded execution time allowance.*/\1.\2/p" "$log" | sort -u)"
timedout_report() {
  [ -n "$timedout" ] || return 0
  [ -n "${GITHUB_ACTIONS:-}" ] && echo "::warning title=ui-sample::TIMED OUT (stopped at the per-test limit): $(printf '%s' "$timedout" | paste -sd ' ' -)"
  printf '%s\n' "$timedout" | while IFS= read -r t; do
    last="$(printf '%s\n' "$tally" | grep -m1 -E "^${t//./\\.} (passed|failed|skipped|flaky)$" | awk '{print $2}')"
    echo "TIMED OUT $t (last result: ${last:-none})"
  done
}
# kosmos#11064 START
# A test whose last start has no result line after it (no passed, failed, skipped or time-allowance line) was killed
# mid-test: xcodebuild records it as "Test crashed with signal term" in the result bundle only, and the summary read
# "0 failed" with one missing (run 49174149491: the simulator broke and restarted under the test, so every process in it
# got signal 15). Named here, so a crashed test cannot read as one never scheduled. Judged by its LAST try (review 2): a
# kill followed by a passing retry is a pass, and a kill after an earlier failed try, in xcodebuild's retry or in the
# #10478 relaunch run, is a crash, and is not called APP DID NOT LAUNCH. A kill after a failed try also counts in "failed";
# a kill on the first try does not (it has no result line). Review 3: a kill followed by a passing retry is named too, as
# KILLED ONCE, on a green run as well, the way a failed-then-passed test is FLAKY: otherwise that kill is silent.
crash_lists="$(awk '
  match($0, /^Test Case .-\[KosmosUITests\.[A-Za-z0-9_]+ [A-Za-z0-9_]+\]. /) {
    t = substr($0, 1, RLENGTH); sub(/^Test Case .-\[KosmosUITests\./, "", t); sub(/\]. $/, "", t); sub(/ /, ".", t)
    rest = substr($0, RLENGTH + 1)
    if (rest ~ /^started/) {
      if (!(t in seen)) order[++n] = t
      else if (!(t in done)) killed[t] = 1   # the try before this one ended with no result line
      seen[t] = 1; delete done[t]
    }
    else if (rest ~ /^(passed|failed|skipped|exceeded execution time allowance)/) done[t] = 1
  }
  END { for (i = 1; i <= n; i++) { t = order[i]; if (!(t in done)) print "C " t; else if (t in killed) print "K " t } }' "$log")"
crashed="$(printf '%s\n' "$crash_lists" | sed -n 's/^C //p')"
killed_once="$(printf '%s\n' "$crash_lists" | sed -n 's/^K //p')"
ncrashed="$(printf '%s' "$crashed" | grep -c .)"
crashed_report() {
  [ -n "$crashed" ] || return 0
  [ -n "${GITHUB_ACTIONS:-}" ] && echo "::error title=ui-sample::CRASHED (started, then no result line; the result bundle has the reason): $(printf '%s' "$crashed" | paste -sd ' ' -)"
  printf '%s\n' "$crashed" | sed 's/^/CRASHED /; s/$/: started, then no result line (killed mid-test; the result bundle says why, kosmos#11064)/'
}
killed_once_report() {
  [ -n "$killed_once" ] || return 0
  [ -n "${GITHUB_ACTIONS:-}" ] && echo "::warning title=ui-sample::KILLED ONCE, then passed on its retry: $(printf '%s' "$killed_once" | paste -sd ' ' -)"
  printf '%s\n' "$killed_once" | sed 's/^/KILLED ONCE /; s/$/: a try ended with no result line (killed mid-test), then a retry had a result (kosmos#11064)/'
}
# kosmos#11064 END
# kosmos#7872: the room's read-higher-up check went red now and then, so its pass alone says little. On a pass too, its part of the
# app's scroll trace: which row the list is pinned to, each jump, and the rows on the screen when the keyboard starts. The trace
# names no tests; that check's launches are the ones where the debug scroll pins p181. A jump's stack is left out. It only
# prints: never a verdict, and the one call that could hang is ended after 20 s.
room_check="RoomKeyboardUITests testRoomReadHigherUpStaysWhereItWas"
pin_lines() {
  awk 'function out() { if (seg ~ /room anchor p181\n/) printf "%s", seg; seg = "" }
       / room shown$/ { out() }
       / room anchor | keyboard hold: / { sub(/ by [$].*/, ""); seg = seg "    " $0 "\n" }
       END { out() }' "$1"
}
pin_report() {
  local app bid data said=""
  grep -q -F "Test Case '-[KosmosUITests.$room_check]' passed" "$log" || return 0
  app="$(find "$appdir" -maxdepth 2 -name Kosmos.app -type d 2>/dev/null | head -1)"
  bid="$([ -n "$app" ] && /usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist" 2>/dev/null)"
  data="$([ -n "$bid" ] && perl -e 'alarm 20; exec @ARGV' xcrun simctl get_app_container "$udid" "$bid" data 2>/dev/null)"
  [ -n "$data" ] && [ -s "$data/Documents/trace.txt" ] && said="$(pin_lines "$data/Documents/trace.txt")"
  echo "  $room_check: the pinned row, jumps and rows on the screen (kosmos#7872):"
  printf '%s\n' "${said:-    (none in the trace, or no trace)}"
  return 0
}
# kosmos#7348: the design shots, whatever the verdict below (a shot of a failed run is still worth a look).
# Only in a run that holds the design-shot class: the other parts would export every kept attachment to find none.
# Both bundles: after a relaunch (kosmos#10478) the first run's bundle is result-launch1.xcresult and holds the shots
# taken before it.
if [ -n "${UI_SAMPLE_SHOTS:-}" ] && case " $classes " in *" DesignShotsUITests:"*) true ;; *) false ;; esac; then
  for b in "$work/result-launch1.xcresult" "$work/result.xcresult"; do
    [ -d "$b" ] && { "$here/export-design-shots.sh" "$b" "$UI_SAMPLE_SHOTS" | sed 's/^/  /' || true; }
  done
  # None copied is said where a person sees it (a warning on CI's run page): the upload ignores an empty folder.
  if ! ls "$UI_SAMPLE_SHOTS"/design-shot-*.png >/dev/null 2>&1; then
    echo "${GITHUB_ACTIONS:+::warning title=ui-sample::}no design shot was copied to $UI_SAMPLE_SHOTS, though DesignShotsUITests is on this run's list"
  fi
fi
# Review 1: each class must have run exactly its own number, so one class gaining a test cannot hide another skipping one.
short=""
for c in $classes; do
  n="$(printf '%s\n' "$tally" | grep -c -E "^${c%%:*}\.[A-Za-z0-9_]+ (passed|failed|skipped)$")"
  [ "$n" -eq "${c##*:}" ] || short="$short ${c%%:*}=$n/${c##*:}"
done
if [ "$rc" -eq 0 ] && [ "$ran" -eq "$want" ] && [ "$failed" -eq 0 ] && [ -z "$short" ]; then
  note=""; [ "$skipped" -gt 0 ] && note=" ($skipped of them SKIPPED: a skip tested nothing, named below)"
  # #7654: on GitHub Actions a skip is also an annotation on the run, so a green job that tested less is visible.
  [ "$skipped" -gt 0 ] && [ -n "${GITHUB_ACTIONS:-}" ] && echo "::warning title=ui-sample::$skipped UI check(s) SKIPPED (they tested nothing); named in this step's output"
  [ -n "$flaky" ] && note="$note ($(printf '%s\n' "$flaky" | wc -l | tr -d ' ') FLAKY: failed once, then did not, named below)"
  echo "PASS  ui-sample: $ran of $want UI checks passed on a fresh simulator$note$retried$relaunched"
  flaky_report
  flaky_keep
  timedout_report
  killed_once_report
  pin_report
  # kosmos#7348: name them and why, since the log is deleted with the run.
  sed -n 's/.*-\[KosmosUITests\.\([A-Za-z0-9_]* [A-Za-z0-9_]*\)\] : Test skipped - /SKIPPED \1: /p' "$log" | cut -c1-300
  exit 0
fi
# Only the words of tests that are still failing, once each: a test that passed on its retry is reported by flaky_report.
stillred="$(printf '%s\n' "$tally" | sed -n 's/ failed$//p')"
why=""
[ -n "$stillred" ] && why="$(sed -n 's/.*error: -\[KosmosUITests\.\([A-Za-z0-9_]*\) \([A-Za-z0-9_]*\)\] : /\1.\2: /p' "$log" | grep -F -f <(printf '%s\n' "$stillred" | sed 's/$/:/') | awk -F: -v last="${relaunched_tests:+1}" 'last { if (!($1 in w)) k[++n] = $1; w[$1] = $0; next } !seen[$1]++ { print } END { for (i = 1; i <= n; i++) print w[k[i]] }' | head -3)"
# kosmos#10478: a test still red only because the app never launched ran no step, so it is named as that, apart from a
# failed check, and the count says how many of the failed it is.
nolaunch=""
if [ -n "$stillred" ]; then
  # kosmos#11064 review 1: a test killed in the relaunch run is CRASHED, not a launch timeout.
  while IFS= read -r t; do printf '%s\n' "${crashed:-}" | grep -q -x -F "$t" && continue; launch_only "$t" && nolaunch="$nolaunch$t
"; done <<EOF
$stillred
EOF
fi
nolaunch="${nolaunch%
}"
nnolaunch="$(printf '%s' "$nolaunch" | grep -c .)"
echo "FAIL  ui-sample: $ran of $want ran, $failed failed${crashed:+, $ncrashed crashed (named below)} (xcodebuild exited $rc)$retried$relaunched${short:+; per class:$short}${nolaunch:+; $nnolaunch of them never launched (APP DID NOT LAUNCH, below)}"
[ -n "$why" ] && printf '%s\n' "$why"
[ -n "$stillred" ] && printf '%s\n' "$stillred" | sed 's/^/STILLRED /'
if [ -n "$nolaunch" ]; then
  printf '%s\n' "$nolaunch" | sed 's/^/APP DID NOT LAUNCH /'
  [ -n "${GITHUB_ACTIONS:-}" ] && echo "::error title=ui-sample::the app did not launch on the simulator for $(printf '%s' "$nolaunch" | paste -sd ' ' -): a launch timeout, not a failed check (kosmos#10478)"
fi
crashed_report
killed_once_report
timedout_report
flaky_report
# kosmos#7609: as ui-keyboard.sh does, the read-higher-up check's scroll trace, read from the app's own data container
# before cleanup deletes the simulator (--keep keeps the log, not the simulator). The bundle id is the built app's.
# #7690: and the long room's own read-higher-up check, which appends to the same file.
dm_check="KeyboardSlideUITests testReadHigherUpStaysWhereItWas"
# kosmos#7645: and the room's newest-above-the-box check, which traces too since 11-04.
room_newest="RoomKeyboardUITests testRoomNewestStaysAboveTheBox"
room_drag="RoomKeyboardUITests testRoomReadHigherUpAfterADragStaysWhereItWas"
# kosmos#9964: and the drag that takes the room's keyboard down, which traces too.
room_down="RoomKeyboardUITests testADragOnThePostsTakesTheKeyboardDown"
# kosmos#8221 slice 4: and the long chat's grow check, red on the UIKit list only (both arms since kosmos#9864).
dm_grow="KeyboardSlideUITests testNewestStaysJustAboveTheBoxAsItGrowsAndShrinks"
# kosmos#9932: and any end-pull check, whose trace says why a pull did not count (red on the oldest iOS).
end_pull="EndPullUITests [A-Za-z0-9_]+"
if grep -q -E "^Test Case '-\[KosmosUITests\.($dm_check|$room_check|$room_newest|$room_drag|$room_down|$dm_grow|$end_pull)\]' failed" "$log"; then
  app="$(find "$appdir" -maxdepth 2 -name Kosmos.app -type d 2>/dev/null | head -1)"
  bid="$([ -n "$app" ] && /usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist" 2>/dev/null)"
  data="$([ -n "$bid" ] && xcrun simctl get_app_container "$udid" "$bid" data 2>/dev/null)"
  if [ -n "$data" ] && [ -s "$data/Documents/trace.txt" ]; then
    # Every check of the two keyboard classes, in the order the log has them, with its result (not all of them trace).
    order="$(grep -o -E "^Test Case '-\[KosmosUITests\.(KeyboardSlideUITests|RoomKeyboardUITests|EndPullUITests) [A-Za-z0-9_]+\]' (passed|failed|skipped)" "$log" \
      | sed -E "s/^.*\.([A-Za-z0-9_]+) ([A-Za-z0-9_]+)\]' (passed|failed|skipped)$/\1.\2 \3/" | paste -sd ',' - | sed 's/,/, /g')"
    lines="$(wc -l < "$data/Documents/trace.txt" | tr -d ' ')"
    # One file, appended by every traced launch (XCTest runs the classes in name order and each class's checks in name
    # order), so a tail can hold only the checks after the one that failed (#7645 review 1): always the whole file.
    echo "  the app's whole scroll trace, $lines lines, one file for every traced launch; keyboard and end-pull checks in the order they ran: $order"
    sed 's/^/    /' "$data/Documents/trace.txt"
  else
    echo "  (no scroll trace from the app)"
  fi
fi
# kosmos#8221 slice 15: an earlier-pages check's failure says how each page ask ended (EarlierDroppedUITests' control
# went red 3 times in 10 on 11-10 with its first page "never landed", then passed 28 times in a row: never caught traced).
# A page that landed and was asked for again by itself (the top still reported showing) and a page that never came read
# the same on screen, so the lines that tell them apart: each ask, each way out of it, each restart, and the top edge.
if grep -q -E "^Test Case '-\[KosmosUITests\.(EarlierDroppedUITests|EarlierPagesUITests|EarlierDoubleAskUITests|EarlierDeleteShiftUITests) [A-Za-z0-9_]+\]' failed" "$log"; then
  app="$(find "$appdir" -maxdepth 2 -name Kosmos.app -type d 2>/dev/null | head -1)"
  bid="$([ -n "$app" ] && /usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist" 2>/dev/null)"
  data="$([ -n "$bid" ] && xcrun simctl get_app_container "$udid" "$bid" data 2>/dev/null)"
  if [ -n "$data" ] && [ -s "$data/Documents/trace.txt" ]; then
    said="$(grep -E 'earlier (ask|out|answered|restart)|uikit list: atTop|uikit list: (rows landed above|earlier pages dropped)|debug delete on ask|debug scroll-up|earlier hold|chat (shown|back)' "$data/Documents/trace.txt" || true)"
    echo "  the earlier pages' lines (every traced launch, oldest first; a chat's first showing in a launch writes \"chat shown\", a later one \"chat back\"):"
    if [ -n "$said" ]; then printf '%s\n' "$said" | sed 's/^/    /'; else echo "    (none in the trace)"; fi
  else
    echo "  (no trace from the app for the earlier-pages check)"
  fi
fi
# kosmos#7609: CI's job sets this, so a red that does not repeat still leaves its result bundle to read.
if [ -n "${UI_SAMPLE_FAILED_RESULT:-}" ] && [ -d "$work/result.xcresult" ]; then
  cp -R "$work/result.xcresult" "$UI_SAMPLE_FAILED_RESULT" && echo "  result kept for CI: $UI_SAMPLE_FAILED_RESULT"
fi
[ "$keep" = 1 ] || echo "  (run again with --keep to keep the log and result)"
exit 1
