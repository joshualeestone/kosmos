# signinshots-10937: design shots of the iPhone sign-in code step (#10937, #10946, #10986)

## Why
The three cards are parked needs-device: each asks for a look on a phone at the code step, upright and on its side.
Splinter (12-26 17:21) asked for them the way Angel did #10724 and #10514: a DesignShotsUITests method on CI's hosted
simulator, light and dark, pictures on each card, needs-device kept for the person. Nothing runs a simulator on the
fleet Mac.

## Change
- `DesignShotsUITests.testTheSignInCodeStep`: the DEBUG "code" sample (ada@example.com, nothing is sent), number pad
  up, in three shapes (upright; upright at a large text size; on its side), light and dark: six pictures named
  `design-shot-10937-signin-code-<shape>-<light|dark>`. Each asserts it photographs the code step with the pad up,
  and that Send again and Sign in are in view between the Back bar and the pad's frame (upright, the pad is drawn
  about 17 pt above its frame, so there the check is the frame's). Upright, where the whole step fits, "No code yet?"
  and New to Kosmos+? are in view too; at the large size, that the step does not fit, so the size took. A failed
  check is recorded and the other pictures are still taken. Each prints where Sign in ends and where the pad's frame
  starts.
- `ContentView.swift` (Debug only): a launch that sets KOSMOS_SAMPLE_THEME now has it applied on the sign-in's sample
  screens too, not only on a sample board. Without it the dark set would come out light (the newphone shot's comment
  said so) and keep() would fail it.
- `ui-sample.sh`: DesignShotsUITests 20 to 21 (main had 20 after #11868).

## Decided and rejected
- Rejected `-kosmos.boardTheme dark` (how FailureScreensUITests sets dark): it is applied when the web view is built,
  and a sign-in sample may not build one before the shot, so the dark set could come out light.
- Rejected a new UI test class: DesignShotsUITests is the class whose half exports the pictures.
- The sign-in's other UI tests set no KOSMOS_SAMPLE_THEME, so the widened guard does not change them.

## Checks
- Node: ui-classes-on-ci, ui-sample tally, export-design-shots, ui-sample shard, main-buttons (20 tests).
- Hosted: the ios workflow with the ui-ready label; read the six pictures in the uikit 1/2 design-shots artifact and
  the UI-NOTE lines in that job's log.
