# kosmos#12088: a touch deep in a long message reaches it

A touch far below a long message's top missed it. With TalkBack on, the 83-row table and plain messages of 176 and 200
lines, each the last of its run, could not be focused by touch near their foot; and without TalkBack, a plain tap on the
83-row table's last link did nothing.

**Cause.** The bubble was `clip(shape)`. When it draws its tail, its corners differ, and a touch more than about 8,000 px
below the bubble's top missed that clip, so the touch went to the list behind it (TalkBack's verbose log: "Don't focus,
failed all focusability tests" on the scrollable list). Measured on throwaway builds with TalkBack: the same clip with
four equal corners did not miss focus (the link tap was not tried on it), and neither did the bubble without a clip. Why uneven corners miss is not measured; the likely
reason is that Compose tests a rounded clip with uneven corners as a path. The depth is worked out from the line height,
so it is approximate.

**Fix.** The bubble draws its shape with `background(color, shape)` and is not clipped. Its content is laid out inside
its padding, clear of the corners; a glyph that paints beyond its line (a stacked accent) is no longer cut at the bubble's
edge. `ChatBubbleTouchTest` fails if one of the usual clip modifiers returns to `Bubble`. Screens before and after (conversation, tables, bigtable, replies, reactions,
tall; TalkBack off) are identical or differ in about 100 anti-aliased corner pixels. That comparison was a one-off by
hand, not part of run.sh.

## run.sh

`./run.sh <new or empty output folder>`, after `./gradlew :app:assembleDebug` (an APK older than any of the app's main or
debug sources or build files is refused, and so are uncommitted changes to them). It starts its own read-only emulator (`AVD`, default `kosmos-8046`: 1080x2400 at 420 dpi,
Android 15, TalkBack 15; Back's place and the last row's link are fixed for that screen, so another screen size fails) on `PORT`
(default 5594), and stops it at the end. It prints CHECKS_RUN and CHECKS_WRONG and exits 1 unless all 7 ran and
none was wrong. Started again at once, it can find the last run's emulator still on its port and refuse; wait a
few seconds.

- **Taps, TalkBack off:** `adb shell input tap` on the last row's link at the foot of a table; it passes if Chrome opens.
- **TalkBack:** it roots the emulator's adbd and switches TalkBack on. Each case launches the debug fixture fresh, touches
  Back (the control: focus must go there), then touches the message once, written to the emulator's touch device because
  `adb shell input tap` goes around TalkBack. Focus counts only if TalkBack's green box holds the touched point, is at
  least 1,000 px tall and is narrower than the screen (so focus on the whole list does not count). An install that fails,
  or an emulator that exits while booting, ends the run. One touch per launch: once a touch has focused the message,
  later touches only show focus staying.

| Case | Fixture | Before the fix | After |
|---|---|---|---|
| tap-link-table20 (control) | `--es show sizedtable --ei rows 20 --ez links true` | OPENS | OPENS |
| tap-link-table83 | `--ei rows 83` | STAYS | OPENS |
| plain60, y=1000 (control) | `--es show tallplain --ei lines 60` | FOCUS | FOCUS |
| plain176, y=1000 | `--ei lines 176` | MISS | FOCUS |
| plain200, y=1500 | `--ei lines 200` | MISS | FOCUS |
| table83, y=1000 | `--es show sizedtable --ei rows 83 --ez links true` | MISS | FOCUS |
| table83nolinks, y=500 | `--ez links false` | MISS | FOCUS |

`focusbox.py` reads TalkBack's green focus box from a screenshot.

Not covered: a real phone.
