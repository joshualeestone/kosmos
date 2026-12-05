# textsize-8046: the Android app's own text size control (kosmos#8046, the Android half of #9832)

Finished looks like: the Settings tab opens with a native "Text size" panel above the board's page (control row,
preview, "Reset to default" when not 100%, footer). Each step changes the native text and the board's pages at once,
by the same factor, and the choice survives quitting the app. The preview and a real message are the same size at every
step, by construction (a direct message, 13 on 18; a project room's message is 15 on 24).

Decision with what was rejected: the card, comment 7432007134 (2026-12-05).

## Calls (from #9832, Angel and Mona Lisa; Android-specific parts decided on #8046)
- Five positions with the board's labels (87.5% to 137.5%), relative to the phone's own font scale. Android's scale is a
  plain multiplier, so the labels are exact here.
- One factor = phone font scale x step, capped at 2.0 total (Angel's Android cap); a phone already above keeps its own.
- Native text: the Compose root gets LocalDensity with fontScale = factor (AppTextSize).
- Board pages: a document-start style on the board's origin, `html { font-size: calc(100% * factor) !important }`, the
  board's own #9468 rem rule. WebView textZoom pinned at 100, so the phone's scale is counted once, in the factor.
- The Mac's own Text Size does not reach pages in the app, and the board's Text Size section and its Settings button
  are hidden in the app (one control per phone).
- Saved per phone: SharedPreferences io.kosmos.app.settings, key kosmos.textSizeStep, a position 0 to 4 (the iPhone's
  key and meaning).

## Built
- shell/TextSizeLogic.kt: pure (steps, factor, cap, dead-tap rule, cap note, labels, spoken value, page CSS and script,
  origin check).
- shell/TextSizePanel.kt: AppTextSize (root), TextSizePanel (Mona Lisa's order), the bubble at 13 on 18 in sp.
- shell/BoardWeb.kt: BoardTextSizeScript, its own ScriptHandler, kept apart from BoardSessionScripts.
- MainActivity.kt (shared with agents-8046 and attach-8046), only: AppTextSize around MaterialTheme in onCreate; in
  BoardHost the factor and script state, Scaffold topBar on the Settings tab, textZoom = 100, the script armed in the
  WebView factory and re-applied on main-frame finish (for WebViews with no document-start feature).
- TextSizeLogicTest.kt: the logic, plus a guard that the board still has what the app copies and hides.

## Weakest part
The panel takes the top of the Settings tab above a page that scrolls by itself. If Mona's review of the shots says it
crowds, the fallback is one "Text size" row that opens the same panel.

## Not covered
- Mac-hosted board pages (another origin) do not get the size, as markScript does not mark them.
- The two A glyphs are drawn as text ("A-" and "A+"), not Material's TextDecrease/TextIncrease: those are in
  material-icons-extended, a large library the app does not carry.
- Android 14's non-linear font scaling: Compose's own Density routes sp through it (review 1 found this), so the root
  uses LinearDensity, where 1 sp is exactly the factor in dp, like the board's rem. Native and web text then follow one
  linear rule: consistent with each other, and larger than the system's own curve for big text at a large phone scale.
- The glyphs are A- at 16 dp and A+ at 22 dp, fixed (Mona's icons are a small and a large A inside one 20 pt box).
- A ?sec=text address still opens the board's own Text Size (the Mac's setting); only the ways into it are hidden.
  There it is a dead control (the app's !important wins over its --text-scale). Deferred: reachable only by a typed
  address, and hiding the section instead gives an empty page (review 1).
- The preview matches a direct message's text size, not its colours (the app's theme) or always its line breaks (85% of
  the panel, not of a conversation).
- A board Settings page reached some other way (a notification) shows under Today, where the panel is not; the
  Settings tab, one tap away, always has it.
- The control's own glyphs and value label stay a fixed size at every step (Mona's design), also at a large phone scale.
- The panel is at most 45% of the screen and scrolls inside itself past that, so the page under it always has room.
