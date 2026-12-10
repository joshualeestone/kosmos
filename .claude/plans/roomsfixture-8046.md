# roomsfixture-8046: a debug-only rooms fixture, so a room post settles on a device (kosmos#8046)

Side branch stacked on signout-8046 (which is on bridge-8046, on shellfix-8046), side PR into android-shell-8046 after
signout, merged by Liu Kang. Ruled by Liu Kang m9444: the shell-to-main PR waits for this one. Rebased onto
android-shell-8046 2c063da1fe once signout-8046 merged as #10675 (bridge #10674, shellfix #10669).

## Why
The shell-to-main loop found a BLOCKER that JVM tests passed twice: Rooms.flat used a regex flag Android's ICU engine
rejects, so a room post crashed the app when it settled. shellfix fixes it (Rooms.flat now calls Chat.sameWords) and a
guard test covers src/main, but only a device can show the fix. The test account has no computer, so it has no rooms.

## Finished when
- `:app:testDebugUnitTest :app:assembleDebug :app:assembleRelease -PkosmosNoPush` green on this head.
- The release APK does not contain the fixture: no manifest entry, and neither its log tag nor its fake address in
  the release dex; the debug APK, as the control, shows all of them.
- On the 5590 emulator: open the fixture, open "Fixture room", post, the post settles (the faded bubble becomes the
  person's own post; the fixture's log says 0 posts still settling), the app's pid is the same before and after, and
  logcat has no FATAL or PatternSyntax line. Logcat kept, with no account details (there are none in the fixture).

## What
- debug/.../rooms/RoomsFixtureActivity.kt: the real RoomsHost and RoomsPoller over a fake Mac held in the process. It
  answers the project list, the room's newest page, a post (placed, after a short delay), seen, and api/status. A post
  is added to the room as the person's own row with the words as sent, so the next read settles it by its words.
- debug/AndroidManifest.xml: the activity, exported like the other fixtures so `adb shell am start` can open it.

- Follow-ups from the post-cap blind review of shellfix 0e4a7ff401 (Liu Kang m9455: one fresh blind reviewer per
  commit after the cap), here because #10669 was already in its merge checks:
  - MainActivity: Try again sets the board to load on the next rebuild again; the renderer deaths kept are the last
    minute's only.
  - ChatMarkdown.trimmed(level): the low-memory decision moved out of MainActivity so it is tested; MainActivity calls
    it. ChatPollersTest: an account change (ChatPollers.clear) lets the kept readings go.
  - RoomsPollers.get(session, make) (found by the fixture's first device run): it takes the poller to build for a new
    session, the network one by default, so the app's path is unchanged; the fixture passes one over its fake Mac.
    RoomsHost posts in the scope RoomsPollers holds for its poller, so a poller it does not hold posted nothing. In a
    debug process, opening the fixture ends the app's held poller, as a change of session does.
  - Not changed: the renderer handler's wiring is still pinned by source text, not driven; the pure decision is
    unit-tested and the reload runs on the device.

## Decisions
- Debug source set only, like ChatFixtureActivity: the release build never compiles it. Proven on the APK, not
  assumed from the source set.
- The fixture logs counts only (posts received, posts still settling), never words.
- Rejected: a real test computer for the test account (Liu Kang m9444: a standing item with Splinter, not tonight).

## Weakest part
The fake Mac answers as the fixture author read the server's routes, not as a real Mac does: it proves the app's
settle path runs on the device engine, not that a real Mac's answer settles. A real room post on a test computer is
the better evidence and is still wanted if one appears.

## What would change my mind
A device run where the bubble does not settle against the fixture, or the release APK showing any trace of it.
