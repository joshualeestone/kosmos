# ifnewerwin-9280: the update look's "never starts the install" check gets a Windows arm

Card: kosmos#9280 (follow-up to #8378). Claimed by Baron Draxum, 2026-11-28.

## Measured before building
- The test "#4382: the look never starts the board's own install" still skips on Windows on main (#9293 only cites
  the card in its skip reason).
- On Windows the look fails twice over: installedRoot() reads the portable zip's layout (win32board.bundleRoot), and
  refresh() reads the Windows pointer (latest-win.json), which must carry sha256 and `versioned` naming the arch's zip
  (readManifest). The fixture built neither, so a Windows host answered `source`.
- Tried the Windows path on this Mac through update.js's own seams (setPlatform('win32','x64'),
  setWindowsBundleRoot): with a full latest-win.json the look answers "newer 1.2.0 on ..." and no installer seam runs.

## Change (test only)
- cli.update-ifnewer-4382.test.js: the look runs through one helper, lookWithSpies, that spies on both of update.js's
  install seams. installRunner is checked first in beginInstall on every platform, so it catches any install the
  look starts, Windows included; windowsInstaller would catch a route that skipped beginInstall.
- tools/windows-tests.js: the file leaves ALL_SKIP_OK, since one of its tests now runs on Windows (a stale entry
  fails the Windows job).
- The Mac arm is unchanged in what it checks, and still skips on Windows (it checks the Mac layout).
- New: the Windows arm, on every host: platform pinned to win32, the bundle root named through setWindowsBundleRoot,
  a full latest-win.json published; it must report the newer build and start no installer.
- reset() also removes latest-win.json.
- The Windows arm removes latest.json, so only the Windows pointer can make the offer, and a control checks that a
  Windows pointer naming another arch's zip is no offer.
- Red checks: with decide()'s setAutoPref guard removed, both arms fail (the auto-install runs); with setPlatform made
  a no-op, the Windows arm fails (it no longer reads the Windows pointer). Restored, all 20 pass.

## Decided, not missed
- The seam, not a real Windows layout on disk: win32board.bundleRoot only answers on a win32 host, so a layout alone
  would test Windows on Windows only. The card allows the seam. The layout rule itself is win32board's own tests.
- Weakest premise: that pinning the platform with setPlatform exercises the same path a real Windows board takes.
  PR CI's Windows job runs this file, so the real-Windows run is the second witness.
