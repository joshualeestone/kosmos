# lnkskip-11106: a hand-off with nothing to change writes nothing (kosmos#11106)

## Problem
On Windows, a Kosmos.exe started from another folder hands off to the installed copy, and the installed launcher
rewrote the Start menu shortcut (Kosmos.lnk) and the anchor's engine-path although nothing in them changed (same
target, folder, icon; same pointer text). Measured live on 0.8.60 on the Windows box, 2026-12-14 13:04 CST (#9985 run).

## Change
- engine/win32anchor.js: a new writeAtomicIfChanged reads the file and writes it (atomically, as before) only when
  its bytes differ. ensureAnchored uses it for engine-path and the boot shim, and writeRootsAt for the sandbox roots
  file. The interpreter copy already skipped when the size matched; nothing else changes.
- tools/windows/KosmosLauncher.cs: RefreshStartMenuShortcut first loads an existing shortcut
  (StartMenuShortcutAlreadySays) and returns without saving when it already names this exe, this working folder,
  this exe's icon 0, our description, no arguments, no hotkey and a normal window. Paths are
  compared after expanding environment variables (the shell may store %LOCALAPPDATA%-style paths) and without case.

## Decisions
- Compare the whole bytes for the anchor files (they are small), so any difference at all, a trailing newline
  included, is written as before. Rejected: comparing trimmed text, which would keep a file whose readers might
  differ.
- The shortcut compares what Refresh sets, through IShellLink, not the .lnk bytes: Windows writes other fields (times,
  ids) into the file, so bytes from a fresh Save would never match. Paths compare without case, as Windows reads them.
  Anything unreadable falls through to the write. It also requires no hotkey and a normal window (what a fresh
  shortcut has), so a shortcut someone changed (a hotkey, run minimised) is still put back, as every launch did
  before; only an unchanged one is skipped. What Refresh does not set (Run as administrator, compatibility data in the
  shortcut's extra blocks, and damaged or stale extra data whose fields still read back right) now survives a launch,
  where every launch used to reset it: accepted, since those are a person's own settings, and the W-20 probe shows a
  changed window being put back.
- Kept as a known limit, proved only on Windows CI: whether GetPath (SLGP_RAWPATH) and GetIconLocation give back
  exactly what was set. If not, the compare is false and the shortcut is written as today (safe, but no fix).
- The boot shim and roots file were included: same rule, same reason, same function. The refreshSandboxRoots shim
  replacement is left as it is (it only runs for a shim that predates the roots file).

## Test
- engine/win32anchor.unchanged-11106.test.js (Mac and CI): a second ensureAnchored with the same engine makes no write
  to the three files and leaves bytes and times; control: a moved engine rewrites the pointer and only the pointer;
  a pointer differing by a trailing newline is rewritten. Control run by hand: against main's win32anchor.js the
  first two fail.
- tools.win-installer-native.test.js W-20 probe (Windows only): the same shortcut again keeps its bytes and the old
  time it was set back to; a new folder is written and its time moves.
- The C# was compile-checked here with the local .NET SDK (net8.0-windows): no error in the new code, the same two
  pre-existing .NET Framework-only errors as main; control: a typo in the new method is reported.

## Weakest premise
That IShellLink's GetPath with SLGP_RAWPATH returns the target exactly as SetPath stored it for a plain absolute
path. If it does not, the compare is false and the shortcut is rewritten as today (no harm, no fix); the W-20 probe
on Windows CI is what shows which.

## Done when
On Windows, a hand-off with nothing to change leaves Kosmos.lnk and engine-path byte-identical with their old
times (Homer's box), the skipped shortcut still opens Kosmos from the Start menu (a skip keeps the shortcut's stored
ID list as it was), and the probe test is green on Windows CI. Refresh now sets the hotkey (none) and the window
(normal) explicitly, so the write and the compare agree by construction.
