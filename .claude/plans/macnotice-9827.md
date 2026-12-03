# macnotice-9827: the Mac app posts its own notification for a message, and a click opens Kosmos on it (kosmos#9827)

Josh, 12-03 15:18: the ding on his Mac is the PHONE's push mirrored by macOS, so a click opens iPhone Mirroring.

## Done when
1. An agent's new direct message to the person makes the Mac app post its OWN notification, unless Kosmos is the
   active app with that agent's conversation open. Text = the phone's (relay push::notice_text): title
   "<Agent> replied", no body. Never the message's words.
2. A click brings Kosmos to the front on that agent's conversation (openDetail).
3. It works in connect mode (the window shows another computer's board through Kosmos+): the signal comes from the
   page's own fleet poll, which runs on whatever board the window shows.
4. macOS is asked for permission once, the first time a notice is due (not at launch). Settings has its own box,
   "Notifications on this computer" (before Sounds), on by default; off posts nothing.
5. Double ding: first version leaves both, and that Settings row says how to stop the phone's copy on this Mac
   (System Settings > Notifications > Allow notifications from iPhone > Kosmos).

## Design (calls made)
- SIGNAL: the page already polls the board every few seconds (the fleet poll that feeds the Dock badge, #3996) and
  gets each agent's dmUnread. A RISE in an agent's dmUnread since the last poll is a new message. The first poll after
  a load only records (no notice for what was already unread). The page posts kosmosNotify {session, agent} to the
  app. Rejected: the app polling /api/status itself (a connect computer has no board of its own; #4356); a board-side
  event (needs a server change and a new route for the same fact the page already has).
- SUPPRESS: the page sends every rise with `open`, true when that conversation is on screen (agent page showing,
  URL_TAB 'detail', Talk section laid out); the app posts nothing when it is the active app and the page said open.
  Each side knows one half: the page what is on screen, the app whether Kosmos is in front.
- Rooms and needs-you: NOT in this slice. The poll carries no per-room unread naming the person; that is a second
  slice (it needs a field). Card point 2's "project room" is that slice.
- Words: none. The poll does not carry them, and the phone's rule is "never the words"; matching it keeps one rule.

## Calls made in review
- Sound: one per message. The page's pop already rings for every agent except the one left open in the window
  (CURRENT); for that one the page sends ring and the notice rings. Both follow Kosmos's Sounds switch and Do Not
  Disturb. Residual: when the open agent and another rise in the same poll, the pop and the notice both ring.
- A person who answers Don't Allow keeps the Dock badge (badgesAllowed reads a denial as not refusing badges): they
  refused notices, and the badge showed before Kosmos ever asked.
- `open` is "on screen" (URL_TAB 'detail', #panel-detail shown, Talk section laid out), not "the last agent opened".
- An agent seen for the first time (just created, or just appeared on the board) only records its count, as the page's
  pop does, so its very first message is not a notice. Accepted for this slice.
- Turning the switch off stops notices at once; the hidden window's full-pace polling stops at the next start (said in
  the Settings row).

- A click that relaunches Kosmos is held: the app until the page that posted it finishes loading (other pages that load
  first, the own board or the Kosmos+ sign-in, keep it held), the page until its first poll lists the agent; each
  gives up a minute after the click (noticeClickAction, with selftest rows).
- Known limit, accepted: a notice is a RISE in an agent's unread count between two polls (5 s apart). If one message
  is read (on the phone, say) and another arrives within the same 5 s, the count does not rise and no notice is posted.
- Known limit, accepted: on macOS 13 (no inactiveSchedulingPolicy), and after switching notices on until the next
  start, WebKit slows a hidden window's polling, so notices can arrive late while the window is closed.
- A person who refused macOS's question sees a line under the switch saying macOS is not showing them, and where to
  allow them (the app reports authorizationStatus .denied with the switch's state).
- A held click is dropped by the person's own click or key press in the page, so it never pulls them away later. In the
  app, a held click survives other pages loading for its minute; a person who switches computers in that minute can
  still be taken to the clicked agent if the first computer loads again. Accepted.
- Known limit, accepted: the title's name comes from the board or Kosmos+ page (the person's own), cut at 80 characters
  and stripped of control characters, as for downloads (DownloadMessageProxy).
- Known limit, accepted: in connect mode the notice and the Settings switch come from the far computer's page, so
  they appear only once that computer runs a board with this change. A Mac app updated before its far computer shows
  neither, and says nothing about why.
- Follow-up (slice 2): reading a conversation in Kosmos does not remove its delivered notice from Notification
  Center; clear `kosmos-message-<session>` when the page clears that agent's count.
- Fixed in review 12: only the newest poll answer tells the app (an older one answering late reset a count, noticing
  one message twice), and an agent missing from one poll keeps its count (its return was a first sight, never noticed).
- Known limit, accepted: when the page clears the open agent's count, a poll that reads the server before its clear
  lands sees a rise and posts that message's notice again. It replaces the first (same identifier), so the person sees
  one notice, and with Kosmos in front on that conversation none is posted at all.
- Accepted until measured: with notices on (the default) every macOS 14+ app keeps a closed window polling at full
  pace, including people who never get a message and people who refused macOS's question. The staging measurement
  decides it: if the cost is real, the policy also waits for macOS's answer, or the switch ships off.
- Known limit, accepted: in connect mode two computers on one Kosmos+ origin look the same to the click check, so a
  click with the window now showing the other computer opens that computer's agent of the same name, if it has one.
  The notice identifier (kosmos-message-<session>) is likewise per name. Carrying the computer needs the computer's
  id in the page's message; slice 2.

## Must be measured on an installed app before the card closes
- A notice arrives with Kosmos behind other apps, minimised, and closed (window hidden), and its click opens the
  conversation. In connect mode too.
- The hidden window's polling cost (CPU, and Kosmos+ traffic in connect mode) with inactiveSchedulingPolicy .none.
- The page's pop plays while the window is hidden.
- Connect mode against a far computer on the previous release: no notice and no switch, as the plan says.
- The Dock badge after a Don't Allow: whether macOS still shows NSDockTile.badgeLabel for an app whose notifications
  were refused (badgesAllowed keeps it on our side; macOS may not).
- The permission question appears once when several agents rise together.
- A click on a notice with Kosmos quit reaches the delegate (set in applicationDidFinishLaunching) and opens the
  conversation; and what happens if the click launches a second copy, which exits as the duplicate (#2124): the click
  is then lost, the running copy only comes to the front.

## Weakest premise
That the page's poll keeps running while Kosmos's window is behind other windows or minimized. WKWebView may throttle
timers in an occluded window. Must be measured on an installed app; if it stops, the app has to keep the web view
awake for the poll, or poll itself (local mode only).

## Not here
Windows (note for the Windows lane). Rooms, needs-you, ready (slice 2). Holding the phone's push (slice 3, server).
