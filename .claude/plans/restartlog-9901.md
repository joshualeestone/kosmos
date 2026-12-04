# restartlog-9901: why a Mac app stays on an old version, and the bound on What's New's hold

Card: kosmos#9901. Asked by Splinter (m9642, m9644), 2026-12-04.

## Finished looks like

- A real Mac's system log says, one line per change, why the app's restart onto a new version is waiting or going
  ahead (`log show --predicate 'process == "Kosmos"'`), in fixed words and two a.b.c versions only (#5481).
- board.log says which kind of window recorded What's New as seen: the app window, a browser here, or remote access.
- An open What's New holds the restart only while someone is at the Mac (Kosmos in front, input in the last 5 minutes).
  Otherwise the app restarts with no question, and the new window shows What's New again.
- A test, red on main, shows the unattended case; its controls show every other hold is unchanged.

## Decided

- It works from the release AFTER the one that ships it: the old app is what decides, so a Mac on 0.8.44 or 0.8.45
  (this one) still asks the old question, hears 'hold', and waits until someone closes What's New. Its first restart
  onto a version with this code is by that old route; every later one is bounded. Rejected: having the new page answer
  'safe' to an old app, because the old app cannot carry What's New over, so it would be lost (the "no hold" option).

- The bound lives in the app, not the page: only the app can see whether Kosmos is in front and how long the whole Mac
  has been idle. The page adds one name (kosmosRestartHoldWhy) to say What's New is the only thing holding it, and the
  question maps that to a new answer, 'hold-whatsnew'. An old page has no such name, so it answers 'hold' as before.
- Rejected: no hold at all (Splinter: a person reading What's New must not be cut off). Rejected: a time limit on the
  hold alone (an attended Mac would then be interrupted mid-read).
- Accepted cost of "at the Mac" = Kosmos in front plus input in the last 5 minutes (Splinter's m9642 shape): someone
  reading What's New for over 5 minutes without touching the mouse or keys counts as away, and the window restarts
  under them. What's New then opens again in the new window, so they lose their place, not the words. If that proves
  annoying, the lever is relaunchWhatsNewAttended (300 s). The page's own 30 s rule is a second, stricter gate: the
  page says What's New is the only hold only after 30 s without use of the window, and says it again at the hand-over.
- Not changed: What's New open over words not sent yet still holds for as long as the words are there (a plain 'hold',
  as on main). Restarting would lose the words, and that is worse than staying on the old version; the system log says
  "the page says hold", so it can be told apart.
- Carry: seen-version.json is written when What's New opens, so the board will not offer it again. Just before the
  restart the old page hands { version, highlights } to the app, which keeps it in its own settings (UserDefaults,
  shared with the new process through cfprefsd at once). The new process reads and removes it at launch and puts it in
  window.kosmosWhatsNewCarried before the page loads; the page shows it once (sessionStorage), same version only, within
  two hours, and never in the process that wrote it (a failed restart also removes it). Accepted cost: if the new process
  never builds a web view, the setting stays, and a manual launch within two hours shows that version's What's New once. Review 1 rejected the first
  version, page localStorage: WebKit flushes it lazily and the new process starts while the old one is still running.
  Weakest premise now: that the new process's first web view is built after the old one wrote the setting. The old one
  writes it before it launches the new one, so that holds unless the write itself fails.
- board.log's "who recorded it seen": this computer means a loopback peer with no forwarder headers (Kosmos+ remote
  access is loopback too); the app window is matched positively (AppleWebKit and no browser name).
- What would change this: a design review that wants What's New to resume where it was, or Josh preferring a time cap.

## Checks run (local)

- Stale self-test: 107 of 107 (both arms of the bounded hold, the log lines, and the carry's checks).
- node: native-app.whatsnew-hold-9901 (red first on main: 'hold' where 'hold-whatsnew' was expected), stale-silences,
  applog-5481, quiet-relaunch-6158, reload-toast, whatsnew-3955, whatsnew-phone-7839, download-5167,
  engine/whatsnew-seenby-9901, server.test.js What's New tests, and the repo-wide lints.

## Still to run

- Full validation before the PR; the PR waits for room on the hosted Macs, and merges are held for the 0.8.46 cut.
- On a real Mac after it ships: the log lines, and What's New reappearing after an unattended restart.
