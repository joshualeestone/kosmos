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
- Board pages: a document-start style, `html { font-size: calc(100% * factor) !important }`, the board's own #9468
  rem rule. A board page is a Mac host (https://<mac>.<relay domain>/, where the coordinator's sign-in opens the board;
  ShellLoad.isMacHost) or the coordinator's origin (Raiden's review of #10041: before, only the coordinator's origin
  counted, so no real board page got the style). WebView textZoom 100 on a board page (the factor on any other), so
  the phone's scale is counted once.
- The Mac's own Text Size does not reach pages in the app, and the ways into the board's Text Size (its Settings
  button and the profile menu's copy) are hidden in the app; the section itself is left (see Not covered).
- Saved per phone: SharedPreferences io.kosmos.app.settings, key kosmos.textSizeStep, a position 0 to 4 (the iPhone's
  key and meaning).

## Built
- shell/TextSizeLogic.kt: pure (steps, factor, cap, dead-tap rule, cap note, shown label and spoken value, page CSS and
  script, the rem probe, zoom per page, origin check).
- shell/TextSizePanel.kt: AppTextSize (root, Compose's own Density at the factor; boardSp gives the preview the board's linear size), TextSizePanel (Mona Lisa's order), the bubble at 13 on 18.
- shell/BoardWeb.kt: BoardTextSizeScript, its own ScriptHandler (kept apart from BoardSessionScripts); the zoom per
  main-frame start; after each board-origin load a probe for the rem board (0.8.41+): a px page gets the style taken
  off and the factor as its zoom; a rem page with no document-start feature gets the style put on then.
- BoardWebViewClient gains onMainFrameStarted (default no-op).
- MainActivity.kt (shared with agents-8046 and attach-8046), only: AppTextSize around MaterialTheme in onCreate; in
  BoardHost the factor and script state, Scaffold topBar on the Settings tab, the script armed in the WebView factory,
  onMainFrameStarted and onMainFrameFinished calling it.
- Tests: TextSizeLogicTest (logic, the preview's size through the font table, the board guard), TextSizeStoreTest, TextSizeScopeGuardTest (every Dialog, Popup, menu or sheet is wrapped) and BoardTextSizeScriptTest
  (Robolectric: the saved step, and the zoom lifecycle, respectively).
- The probe's answer is dropped if another load has started since, and uses the newest factor (review 6).
- This branch's web/index.html already has the #9468 rem rule and the s-sec-text section (both came in c787078332);
  only #9831's --msg-text-size / --msg-text-leading are origin/main's, so here a message has the 18 line height only
  (the guard test accepts both).
- The document-start style is registered for every frame on the board's origin; the board has no iframes today
  (review 11), and the step and removal scripts touch the top document only.
- A px page (an older Mac's board, the sign-in step) is remembered by origin and path once the probe says so, at most
  16 on the phone, so its next load starts at the factor (Liu Kang's review of #10041, item 1; review 9 rejected the
  origin alone, which the px sign-in step shares). Its first visit, and the first load after an older board updates
  to rem, still change once (Known limits on the PR). The start script also drops its style at DOMContentLoaded on a
  page with no Text Size section.
- Dialogs, popups, menus and sheets: wrap their content in AppTextSizeScope; TextSizeScopeGuardTest fails on one
  without it (none exist yet; review 9).
- A late onPageFinished (after the next load started) is not probed then: progress < 100 (review 10). The check waits
  for that load's onProgressChanged(100) instead, through BoardChromeClient (Liu Kang's review of #10041, item 2).
- The saved step is read in the first composition (one small int from SharedPreferences): kept, as moving it to
  onCreate would add lines to the shared MainActivity (review 11 NIT).
- The value label is onSurface: Mona's Palette.primary on iOS is the primary text colour, Material's onSurface, not
  its accent primary (which the glyphs and Reset use, as Palette.link) (review 12 NIT).
- Not done (review 8 NIT): skipping the probe when onPageFinished's url differs from the WebView's. The board rewrites
  its own address within a section (AppTabs.follow), so the two often differ on the same page, and the skip would lose
  the px fallback there; the load counter already drops answers from an earlier load.
- A keyboard or D-pad user who presses a button to its last step loses focus there (the button turns off); only
  Reset moves focus.
- After Reset, keyboard focus moves to the plus (or the minus); TalkBack hears the value from the live region.

## Weakest part
The panel takes the top of the Settings tab above a page that scrolls by itself. If Mona's review of the shots says it
crowds, the fallback is one "Text size" row that opens the same panel.

## Not covered
- The document-start rule is `https://*.<relay domain>` plus the coordinator's origin (WebView rules cannot say "one
  label"). The script checks where it runs first: the top document, the coordinator's origin or one https label
  under the relay domain, else it does nothing. A label the shell's isMacHost refuses but that check lets through
  (punycode, a '-' at either end) loses the style after its load (TextSizeLogic.inScriptRule).
- One valid label under the relay domain that is not a Mac (community.<relay domain>) counts as a board page by the
  shell's own rule; the rem probe finds no Text Size section there and gives the zoom the factor instead.
- The script's host check is JavaScript and runs only in a WebView: the JVM tests read its text, not its behaviour.
- A board reached on a LAN address or another port is not a board page here (as ShellLoad.isMacHost): it gets the
  factor as its zoom, which also scales the board's px text, and the Mac's own Text Size still applies on top.
- The two A glyphs are drawn as text ("A−" with a minus sign, and "A+"), not Material's TextDecrease/TextIncrease: those are in
  material-icons-extended, a large library the app does not carry.
- Android 14's non-linear font scaling: drawn Compose text always goes through it. Review 1 put a linear density at
  the root; measured on an emulator at scale 2.0 it never reached drawn text (Compose 1.7's text node measures with its
  own scope, which keeps only the density and the font scale: 30 sp was 480 px drawn, 762 px through the linear
  density). So the root provides Compose's own density at the factor, native text follows the system curve, and the
  preview asks that density for the sp that draws at the board's linear size (boardSp), so it still matches a message.
- The glyphs are A− at 16 dp and A+ at 22 dp, fixed (Mona's icons are a small and a large A inside one 20 pt box).
  The heading and the value label grow with the setting up to 1.35 times (the iPhone caps its label at xxxLarge).
- WebView text zoom: 100 on a board page (the style carries the factor), the factor itself on any other page, set at
  each main-frame start, so the phone's scale is counted once everywhere.
- A ?sec=text address still opens the board's own Text Size (the Mac's setting); only the ways into it are hidden.
  There it is a dead control (the app's !important wins over its --text-scale). Deferred: reachable only by a typed
  address, and hiding the section instead gives an empty page (review 1).
- The preview matches a direct message's text size, not its colours (the app's theme) or always its line breaks (85% of
  the panel, not of a conversation).
- A board Settings page reached some other way (a notification) shows under Today, where the panel is not; the
  Settings tab, one tap away, always has it.
- The panel is at most 45% of the screen (plus the status bar's inset on top) and scrolls inside itself past that, so the page under it always has room.

## Deliberate, after review 4
- **The system's font curve for native text, at every step** (replaces review 4's LinearDensity, which never reached
  drawn text). Native text grows as other Android apps' does; web text is linear (the board's rem). Only the preview
  must match the board, and it asks for that size exactly. Would change my mind: a design call that native headlines
  must grow linearly with the step, which would need each text style sized through boardSp.
- **On a page that is not a board page the Mac's own Text Size still applies**, times the app's zoom (a LAN or
  other-port address, above). On a Mac host the app's !important root size wins over it.
- **The tick on each step is HapticFeedbackType.TextHandleMove**, the lightest tick Compose 1.7 offers; Mona asked for
  a light selection tick, which LongPress is not.
- A step the cap draws smaller than its name shows the size it draws (at a phone scale of 1.8, "111%", not "137.5%").
