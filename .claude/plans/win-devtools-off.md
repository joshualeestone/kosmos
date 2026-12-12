# win-devtools-off: no developer tools in the shipped Windows window, as the Mac app

Decision: Splinter, 2026-12-12 08:40 CST, on a private card (kosmos-relay#917). Owner: Windows (Homer). Josh can
overrule.

## Change

- `tools/windows/KosmosLauncher.cs`: the hand-declared `ICoreWebView2Settings` gains the next two slots of
  WebView2.h's order (`get_AreDevToolsEnabled`, `put_AreDevToolsEnabled`, after `put_IsStatusBarEnabled`).
  `ControllerReady` sets it off before the first navigation, unless `KOSMOS_WEBVIEW_DEVTOOLS` is exactly `1` in the
  environment Kosmos starts from. WebView2 ties F12, Ctrl+Shift+I and the right-click Inspect item to that setting.
- `tools/windows/Kosmos.exe`: rebuilt from that source and signed; `verify-launcher.ps1` OK.
- `tools.win-launcher-native.test.js`: the pinned slot list of `ICoreWebView2Settings` gains the two slots.

## Decisions

- One setting, not a context-menu handler: WebView2.idl says AreDevToolsEnabled "controls whether the user is able to
  use the context menu or keyboard shortcuts to open the DevTools window", so Inspect goes with it.
- The way back is an environment variable, not a setting a person can find (the decision names it). Only the exact
  value `1` turns it on.
- Weakest part: the right-click Inspect item was not seen in a real window (a posted right-click opens no menu, even on
  the old build, so that rig cannot tell); it rests on WebView2's documented behaviour.

## Done means

1. In a real window of this build, F12 and Ctrl+Shift+I open nothing.
2. With `KOSMOS_WEBVIEW_DEVTOOLS=1` they open DevTools again.

## Validation

- Real window on the Windows PC (`Kosmos.exe --window`, second window, throwaway board on its own port with its own
  home folder, own WebView2 profile): this build, no DevTools window after F12 and after Ctrl+Shift+I; this build with
  the variable, and the unchanged 0.8.59 Kosmos.exe, both open "DevTools - 127.0.0.1:<port>/". Keys were posted to
  the page window (Chrome_RenderWidgetHostHWND), so no focus was needed. Before/after control of the real home's Claude,
  Codex and agy files and the full Task Scheduler list: identical.
- Every test file naming KosmosLauncher or Kosmos.exe (49) plus windows-tests-1777, fixture-discipline and
  no-name-refs: 1,259 tests, 1,256 pass, 1 fail, 2 skipped. The one failure, #8406 "long lines stay fast", is a
  timing test in a file this branch does not change; it passes alone, twice.
- Review: 2 blind rounds, Claude Opus 5.5. Round 1: two blockers (the pinned slot list; Kosmos.exe not rebuilt), both fixed; round 2: nothing real, one nit (Inspect rests on the documentation, as stated above).
