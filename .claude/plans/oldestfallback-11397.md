# kosmos#11397: the oldest-iOS job says it could not test, instead of going red on iOS 18.6

## The cause, as measured

`.github/workflows/ios-oldest.yml` tried iOS 17.5, then iOS 18.6. When the hosted Mac could not download 17.5 (twice on 12-17), the job drew the app on 18.6. There, 7 checks failed on unchanged code (run 50083415786, read from its result bundle): three ComposerSendUITests and four RoomListUITests. LongPressKeyboardUITests passed on that run, so it was 7, not the card's 8.

The recording frame about 5 s after "L" was typed shows "L" in the box and the send button up, and the suggestion bar offers `"L"` in quotes. So the app typed correctly. The composer test's value comparison met a character that its trim and `debugDescription` do not show. I could not read the exact characters: the bundle's description and snapshot do not carry the value, and this Mac has no iOS 18 simulator.

## The call

Try only iOS 17.5. If Apple does not serve it:
- the step writes `tested=false`;
- it gives a warning and a "NOT TESTED: could not test the oldest iOS" summary line;
- it skips the UI step;
- the job stays green.

The excuses for below iOS 18 (`knownToFailBelowIOS18`, 1 check since #11440's rest slack) are unchanged. They switch on `#unavailable(iOS 18)` at run time, so they apply only when the job really ran on 17.5, as Angel asked.

## What I rejected

- **Keep the 18.6 fallback and excuse the 7 there.** That would excuse checks on a runtime the app supports, for a defect we have not shown is the test's. It also still answers "does it work on 18.6" in a job named for the oldest iOS. Testing 18.x is a fair job of its own, with its own list.
- **Red with a "could not test" error.** It is truthful, but it is the noise the card is about: red nightly for a cause outside the change and outside our control.
- **A neutral or cancelled status.** GitHub Actions has no neutral for a job, and a cancel reads as somebody stopping it.

## Weakest premise

A green job with a warning will be noticed. If 17.5 stops being served for good, every nightly is green and tests nothing, and only the warning and the summary line say so. Two things would change my mind: someone who reads these nightly by the colour alone, or Apple dropping 17.5 for this Xcode. Then the job should go red, or move to another runtime.

## Test

`ios.ui-sample-oldest-9932.test.js`: a new text test (it runs on Windows too) checks four things:
- only 17.5 is tried, with no loop and no 18.x;
- both outputs are written;
- the not-tested path warns and does not exit red;
- the UI step is gated on `tested == 'true'`.

Two mutants each fail only the new test:
- 18.6 put back as a fallback;
- the UI step's gate removed.

The workflow-reading tests pass: 69 of 69 across 9 files.

## Review 1 (Opus)

No blocker or major issue. All three findings are fixed:
- **MINOR:** a download that exits 0 without a usable 17.5 would let `--oldest` draw on a newer runtime and go green there. The UI step now fails unless ui-sample.sh's "drawn" line names `iOS-17-5`, and the test pins this.
- **NIT:** the test now requires exactly one `-downloadPlatform`, so a fallback with no version is caught.
- **NIT:** the header now says green certifies the runtime on the summary's "drawn:" line, not the "which runtime" list.

Two more mutants each fail the test: a versionless second download, and the runtime check removed. The check matches `iPhone-15 on iOS-17-5,` but not `iOS-18-6` or `iOS-17-5-1`.

## Review 2 (Sonnet)

Converged: no blocker or major issue. What I changed:
- **MINOR:** the "drawn:" summary line now runs before the iOS-17-5 check, so a run that fails the check still records what it drew on.
- **NIT:** the header now says `iOS-17-5`.
- **MINOR, accepted and noted in the header:** an image carrying an older runtime than 17.5 would fail the check too. The image carries none today.

## Rebased by hand onto main 35500b189d (committed 2026-12-18 00:51 )

#11440 (the iOS 17 drag fix, #11349) changed the same two files after this branch was cut:
- the header's "Below iOS 18" paragraph: 15 excused checks became 2;
- the test beside mine: `knownToFailBelowIOS18` excused exactly 2 at that time (1 after #11440's follow-up, below), and the note says kosmos#11440.

Neither contradicts this change. So I took main's versions of those lines, and kept this branch's header lines, workflow steps and new test as they were.
- One commit on current main replaces the old five, since resolving the same lines five times served nothing.
- The diff against main is the same 40 workflow lines as against the old base.
- The test passes 7 of 7, and all four mutants still fail it.
- The workflow-reading tests pass 69 of 69.

Baron (m16397) also noted that `windows` is a required check, so an excuse cannot let a red Windows run merge. This head gets a fresh run.

## Review 3 (Opus): the resolution

Converged. The added and removed lines are byte-identical to the old branch's diff (63 lines), and nothing of main's is lost. No stale comment. The test passes 7 of 7 and cannot pass vacuously. Its one NIT, a hand-written time in the heading above, is fixed.

## Rebased by hand again, onto main c268e368ef

#11440's follow-up commits (ios17pull-11440) changed the same header paragraph and the neighbouring test once more: 2 excused checks became 1, the room jump.
- As before, I took main's three lines and main's test, and kept this branch's lines unaltered. The diff against main is the same 40 workflow lines.
- Baron parked the PR at 03:08 for the conflict. Its oldest-iOS run on the previous head (50243731978) had already passed: 36 of 36 on iOS-17-5, with 2 excuses at that base.

## Review 4 (Sonnet): the second resolution

The added and removed lines are byte-identical to the old head's (63), and nothing of main's is lost. The test passes 7 of 7. Its one MINOR, a historical line in this plan that read as current, is fixed.
