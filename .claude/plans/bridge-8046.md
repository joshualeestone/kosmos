# bridge-8046: the page bridge on the coordinator's origin (kosmos#10663, part of #8046)

Side branch off android-shell-8046 (dc8aaab729; rebased onto 43200968f7 once shellfix-8046 merged as #10669), side PR
into android-shell-8046, merged by Liu Kang (m9428).

## Finished when
- The Kosmos+ pages inside the app (board Settings > View account, sign-up) know they are inside a Kosmos app: no
  purchase offered and no checkout link leaving the app (device check on 5590 or 5600, test account only).
- Unit tests: another origin is refused, a subframe is refused, the alias is absent on any board origin.

## What
- shell/PageBridge.kt: a WebMessageListener (`kosmosAndroidSession`) and a document-start alias defining
  `window.webkit.messageHandlers.kosmosSession`, both registered for the coordinator's origin only. The alias checks the
  origin and the main frame itself too, never replaces an existing `window.webkit`, and forwards a flat string ("out", or
  "in:" + token) so no JSON from the page is read. Messages from another origin or a subframe, or unreadable ones, are
  dropped and logged by reason name only, never by content.
- MainActivity: installed once on the board WebView, before its first load. onMessage is a no-op here: signout-8046
  (#10662) acts on it.

## Decisions
- App-only alias, no page or relay change (Liu Kang m9428): the pages' app paths already exist and are tested.
- Rejected: a relay change adding an Android name (puts a relay deploy in front of the shell).
- Not in this branch: what a sign-in or sign-out does (signout-8046).
- Stacked on shellfix-8046 (round 8): the branches are merged in order shellfix, bridge, signout, so each one's Gradle
  run builds what merges. android.yml's must-run list names PageBridgeTest and BoardScriptsTest here.

## Weakest part
The page believes Android is the iPhone app by name: a future page branch naming only the iPhone reaches Android with
nobody choosing it. Measured today: all 10 uses on the page also name the Android check. Fix belongs to the relay:
kosmos-relay#975.

## What would change my mind
A device run where the account page still offers checkout inside the app (the alias not seen at the page's first read),
which would mean registering earlier or a page-side signal after all.
