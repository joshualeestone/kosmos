# kosmos#9827 slice 2: Mac notifications that reach the person, and no iPhone copy

**Asked by:** Josh, 12-05 12:39, 12:53, 12:54 (to Splinter); Splinter's rulings 12:41, 12:55 and 12:58.

**Finished looks like:** with the mini on the release that carries this, (1) the mini's board log says which notification state Josh's laptop's Kosmos app is in; (2) Settings > Computer > Notifications on this computer shows that state and its one button works; (3) with the laptop in use and allowed, an agent's reply shows on the Mac and no iPhone copy is mirrored onto it.

## Order (Splinter)
1. **A, the fault.** Find, from our side only, why Kosmos's own notification never showed on the laptop and macOS never asked. What can be read: the coordinator journal (his visible pushes at 12:39 were `replied`), the mini's board log (nothing about viewers). What cannot: the laptop (Remote Login off), its app version (not kept anywhere). Reasoned cause: a connect computer never restarts onto an installed update, so his laptop runs app code from before 0.8.45. Capture for next time: the poll carries `?macnotice=<state>`, and the board logs one line per change (capped at 6 per place per 10 minutes, and a change over the cap is written later).
2. **B, the box.** States: ask, denied, quiet, allowed, old (Dock badge bridge, no notice bridge), unknown (an app that does not report state: no buttons). Buttons: Ask macOS now (the same ask a first notice makes, now one shared function), Open System Settings (a fixed URL, the Notifications pane on Kosmos), Send me a test notification. Shots light and dark to Splinter before the PR.
3. **C, the hold-back.** `?macuse=1` while this Mac is in use (touched in 2 minutes, not locked) and can show (switch on, allowed, alerts on, a style other than None). A `replied` push, not the Guide's, waits 12 s; POST /api/mac-notice/shown from a Mac a person is at, for a notice that shows on screen, drops it. Only the page's own fetch (Sec-Fetch-Site same-origin, no agent token) may do either.

## Rejected
- Leaving both copies (Splinter overruled it at 12:41).
- Asking Josh to check his laptop (standing rule).
- Restarting a connect computer onto updates inside this slice: its own card, #10116.

## Weakest premise
The cause on Josh's laptop is reasoned, not measured. This branch's log is what measures it.

## Validation
Related test set (status route, notice bridge, phonenotify, mobile-shots, permission asks, Dock badge, Sec-Fetch-Site, Guide marker), Mac app notice self-test, perturbation of each guard, five blind review rounds.
