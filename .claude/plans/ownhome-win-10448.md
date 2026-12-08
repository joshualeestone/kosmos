# ownhome-win-10448: the Windows window tells another computer's page which computer the person sits at

**Posture:** production

Card: kosmos#10448, the Windows slice (Pete's card comment 7507022486; claimed by Homer 2026-12-07 23:44). The Mac side
(ownhome-10448, native-app/main.swift homeComputerScript) and the page rule (#10450, web/index.html computersHomeHost)
are on main.

## Done when
- On Windows, when the Kosmos window shows another of the person's Kosmos Plus computers, the page's sessionStorage
  holds this computer's own Kosmos Plus host under kosmos-home-computer, so the far board's menu names the person's own
  row "This computer". Only on an https page of a Kosmos Plus computer that is not this one, and only an address of a
  Kosmos Plus computer's shape.
- The committed Kosmos.exe is rebuilt from this source and signed; tools/windows/verify-launcher.ps1 ends OK.

## What changes (tools/windows/KosmosLauncher.cs)
1. `HomeComputerScript(page, ownHost)` (pure): the script, or null. Told only when the page is a Kosmos Plus computer
   (IsKosmosPlusComputer: no service label, see review 1), and not this computer; the own address
   must be a Kosmos Plus computer's host (so it cannot end the script's quotes). No kosmos-home-stays mark: the page
   reads it only in the Mac app, and on Windows an offline home is already a plain row.
2. `OwnKosmosPlusHost(env, profile)`: this computer's host from the board's tunnel state folder (`address`):
   AGENT_WORKFORCE_TUNNEL_STATE, else <board data root>\remote (engine/tunnelstate.js pick on Windows). Read fresh at
   each use; never throws; none when the file is missing or empty.
3. `BoardWindowForm.TellHomeComputer()`: at each commit (OnContentLoading, not on an error page) and again at each
   successful finish (OnNavigationCompleted), as the Mac's tellHomeComputer: the page keeps a link's #kfrom= from a
   script far down its document, so the window says it again after. Connect, run and both at the commit (a window
   with no mode chosen returns first there) and every window at the finish (in run and both a switch's kfrom
   already names this computer; the window's word is the same).
4. ICoreWebView2's ExecuteScript slot made real, with WebView2.h's ICoreWebView2ExecuteScriptCompletedHandler
   (49511172-cc67-4bca-9923-137112f4c4cc, read from the SDK header on this box) and a handler class that notes a
   refusal for a debugger only.

## Tests
- New tools.win-launcher-ownhome-10448.test.js: source pins (the key the page reads, both hooks, the real slot and
  its id); a probe compiled beside the launcher for the told and untold pages and own addresses (quote-ending,
  service names, deeper hosts, punycode, non-ASCII), the address file's location and override, and the written script
  run in a stand-in sessionStorage against the page's own host shape.
- tools.win-launcher-native.test.js's WebView2 registry gains the completion handler.

## Not done, and why
- Not seen in the app: this account has one Kosmos Plus computer (this box), so no far board can be shown here. The
  card's "seen in the app" needs a second computer on the same account, in connect mode on Windows.
- The exe: rebuilt, signed and verified as the LAST commit, after review converges (verify-launcher.ps1 and
  tools.win-launcher-native.test.js #7492 fail until then, by design).

## Review 1 (fixed)
- WARNING: Kosmos Plus service sites (community, docs, api, checkout...) were told this computer's host, which the Mac
  refuses. Now IsKosmosPlusComputer refuses every label in KosmosPlusReservedLabels, a copy of the Mac's list (one
  spaced string: an array initializer would break verify-launcher), pinned name for name against native-app/main.swift.
  Controls: the old site-only check fails 2 tests; one name dropped from the list fails 1.
- NITs taken: the "every mode" comment made exact; ExecuteScript's own HRESULT noted; get_Source explained; the
  test's TOLD written as a literal.

## Review 2 (converged: no finding above NIT)
- NITs taken: the HomeComputerScript comment named the pre-review-1 rule; this plan's "every mode" line.
- NIT accepted, not taken: the address file is read on the UI thread at the commit and the finish. On a connect
  computer whose Roaming AppData is redirected to a share that is down, each in-window navigation would wait on that
  read. Left as the Mac does it (its review 2 noted the same read); a cache would make a changed address stale.

## Weakest premise
That a Windows computer in connect mode has a Kosmos Plus address on disk at all: it does only if this install once
ran a board with Kosmos Plus set up. One that only ever connected has none, is not in the list, and nothing is told.
