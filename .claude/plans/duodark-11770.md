# duodark-11770: dark pictures for the Duo cards #11770 and #11766

Splinter (12-27 06:14): work the needs-device Duo cards the hosted-simulator way, light and dark pictures on the card,
needs-device kept. Light pictures for both already exist from ios-duo's phone job (DuoPanesUITests, posted on both cards
from run 52098492749); dark did not.

## What this changes
- ios/KosmosUITests/DuoPanesUITests.swift: testInDarkTheOpenChatIsUncountedBesideTheListAndAFoldKeepsTheDraft. Dark
  theme (KOSMOS_SAMPLE_THEME=dark), Dana's chat beside the list: Cleo's row shows its 3 (the control) while Dana's own row
  shows no count (#11766), the chat's navigation bar is checked dark at each picture, then the typed draft survives a fold and an
  unfold (#11770). Three pictures: dark unfolded, folded, unfolded again.
- .github/workflows/ios-duo.yml: DuoPanesUITests want=13 to 14 (ios.ui-classes-on-ci-9815 checks it equals the
  test count), and the header's count.

## Decided
- In DuoPanesUITests, not DuoFoldUITests: the #11766 test lives in DuoFoldUITests, but that runs in ui-sample's
  "ui tests 2/2" half, which exports no design shots; ios-duo's phone job keeps DuoPanesUITests' shots on green.
- Each dark picture is the full-screen shot, kept before any check so a red still leaves it; the theme is then read on the
  chat's navigation bar (an element shot, above the keyboard, whose look is the
  system's), at all three pictures, since a fold re-lays the windows.
- The light test (testTheListIsBesideTheChatAndAFoldKeepsTheChatAndTheDraft) reads the same bar the same way at its
  three pictures (its theme pinned light) and must find it light, judged at the end of that test so a bad read
  stops none of its other checks: the control that this sideways element reading can come out light at all. Whether
  a sideways element shot reads true is measured by that control on CI, not assumed.
- listRow moves from DuoFoldUITests into DuoPanesCase, shared by both classes.
- The step's 25-minute limit stays: on run 52098492749 the 13-test step took 14 minutes (11:38:06 to 11:52:04); this test
  waits at most about 3.5 minutes more.

## Not done
- A real Duo. needs-device stays on both cards.
