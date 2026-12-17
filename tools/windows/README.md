# The Windows launcher

`Kosmos.exe` is the file a Windows user double-clicks. It is committed here as a
binary, next to the source it was built from and a script that proves the two
match.

## Why a binary is in the tree at all

The shipped entry point used to be `Kosmos.cmd`, and **a `.cmd` file cannot carry
an Authenticode signature** — measured, not assumed: `Get-AuthenticodeSignature`
on a `.cmd` returns `UnknownError`, because a batch file has nowhere to put one.

So the certificate we were buying would have signed nothing a user ever sees: the
only file they double-click was the one file in the package that is structurally
unsignable. A PE binary can be signed. The entry point had to become one before a
certificate bought anything. It now is, and the committed `Kosmos.exe` is signed
(see [Signing](#signing)).

`KosmosLauncher.cs` therefore starts the same two things `Kosmos.cmd` did, with
the same arguments — the browser-open helper, then the board — and propagates the
board's exit code. It does no thinking of its own about the board. A launcher that
does is a second place for Windows-only bugs to live, and the whole point of this
file is to remove a Windows-only problem.

What it adds is how a Windows program presents itself (win32-launcher-native):

- **No console window.** It is a GUI-subsystem exe (`/target:winexe`), so a
  double-click opens nothing but Kosmos. The board runs on a hidden console,
  as the logon task's board does. A board that could not move to its logon task
  keeps serving from there. From `HANDOFF_CHECK_FOR_SERVING_AFTER_MS` (in
  `engine/win32handoff.js`) on, the launcher waits for POSITIVE proof that the board
  is serving from here -- it is listening on a TCP port, or it wrote the serve-here
  signal the launcher named in `KOSMOS_SERVE_HERE_SIGNAL` (#2983) -- both of which
  the board reaches only once it has decided to serve here rather than hand off. When
  either is proven, a box titled "Kosmos" says so and stays up as the person's handle
  on it. The signal carries a locked-down box where Windows will not let the launcher
  read its TCP table at all; it replaced a time-derived fallback that boxed a
  slow-but-successful boot, because the board runs `ensureInstalled` and its roster
  syncs before the hand-off, past any fixed time. OK stops that board and everything
  still descended from it (`taskkill /T`), and the box closes by itself if the board
  ends first. With 'Start Kosmos when I sign in to Windows' on, the board watchdog
  (#2988) then tries to start the background board again, so the box says so (#7492).
- **A stuck board is replaced, not reopened (#4543).** Before it hands off, a launch by a
  person at the desktop checks the board's port. If something holds it and `/api/status`
  (asked on 127.0.0.1 only) gives no answer at all within 10 s, timing out or refusing the
  whole time (a board frozen long enough fills its backlog, and then Windows refuses), and
  what holds it after that wait is a Kosmos board of this user in this session (a `node.exe`
  in a build's `runtime` folder, with `app\server.js` and `manifest.json` in the build, or
  beside the logon task's `board-boot.js` and `engine-path`), the launcher holds that process
  open, ends the `Kosmos\board` task, ends the listener's process tree if it outlives that
  (measured: a frozen board survives `schtasks /End`, which ends only its `conhost`), and runs
  the task again. Any answer, a 401, 403 or 500 included, is a board that is alive and is left
  alone, as is anything that is not a Kosmos board of this user. A launch that sets `PORT`
  never touches the task, only a stuck Kosmos board on its own port. `--console` and a launch
  with nobody at the desktop do not check.
- **Problems are a message box titled "Kosmos"**, never console text a person
  cannot see. That includes the most common mistake: double-clicking `Kosmos.exe`
  inside the zip in Explorer, which runs it from a temp folder with no
  `runtime\node.exe` beside it. That case gets its own message, telling them to
  use Extract All.
- **`Kosmos.exe --console`** is the old console behaviour, for support: the same
  status lines, the board's own output, and a window held open on failure. From
  Command Prompt, run `start /wait Kosmos.exe --console`. A GUI exe does not
  otherwise hold the prompt.
- **A runtime that crashes on every run is found before anything runs it (#9144).** Each launch runs
  `node.exe -e 0` once from this folder's `runtime\` and once from the logon task's anchored copy
  (`%LOCALAPPDATA%\Kosmos\runtime`, which the board under its task and every agent run; it was the one that crashed
  on the box while a byte-identical copy ran clean). One that RAN and ended non-zero offers **Repair**: a fresh copy
  of this folder's runtime is checked against the manifest's `runtime_node_sha256`, must run `-e 0`, and takes the
  damaged file's place; the old file is kept as `node.exe.damaged-<time>` (one at a time). A runtime Windows will not
  start (security software, a policy), a check that does not finish in 30 s, and a No all go on with the launch. After
  a hand-off, a board not listening within 90 s gets the anchored copy checked, and only a failing check is said.
  From a console: `Kosmos.exe --repair-runtime`.
- **`Kosmos.exe --check-run-folder`** answers whether its own folder is one other people on this PC can change,
  as one JSON line on stdout, and does nothing else (no box, no console, no errand; Main answers it before anything).
  The board asks it at start (engine/win32runfolder.js) when it is serving from a folder outside the profile, and
  shows the person a notice: `{"safe":true}`, or `{"safe":false,"folder","reason","message"}` with the words for a
  Kosmos that is running, or `{"safe":false,"checked":false,...}` when something could not be read (the board asks
  once more after 30 s before it shows that one's softer words) (#1765).
- **Never a box nobody can see.** In a non-interactive context (a service, or a
  task that runs whether or not the user is signed in), it writes to stderr
  instead. Nothing calls it that way today: the board's logon task runs `node.exe`
  directly, not this exe.
- **An icon and version information.** The icon is `assets/kosmos.ico`, generated
  by `assets/make-kosmos-ico.ps1`. FileDescription and ProductName are "Kosmos".
  CompanyName is still left out. The certificate's subject is now known
  (Kosmos Agent Manager, Inc.), but setting `AssemblyCompany` is a source change,
  so it means a rebuild and a re-sign; it is a follow-up of its own. The version is the **launcher's** own (`LauncherVersion`, currently
  8.1.0.0), not the app's. This binary is copied unchanged into every release, so
  an app version stamped into it would be wrong from the next release on.

## Kosmos's own window (#1118)

A double-click opens the board in a window of its own: titled Kosmos, with the Kosmos icon, its
own taskbar entry, and no address bar or tabs. It is the Windows twin of the Mac app
(`native-app/main.swift`, a WKWebView): a plain window hosting the system's Microsoft Edge
WebView2 Runtime, pointed at the same local board.

- **It is its own process, `Kosmos.exe --window`.** The launcher starts it where it used to start
  the browser opener, then starts the board and exits after the hand-off, as before. Closing the
  window ends only the window. The board and the agents run under their own tasks, as on the Mac.
- **Signing in** is `open-board.js`'s job, as it is for the browser (#2007). With `--print-url`
  it hands the signed-in address (a single-use boot nonce) to the window over a private pipe
  instead of opening a browser. The board answers with a session cookie, which the window
  keeps in its own web profile, `%LOCALAPPDATA%\Kosmos\WebView2`. A board restart ends that session (#6358); until
  Kosmos.exe answers the page's sign-in request, double-clicking Kosmos.exe again signs the window back in.
- **The session stays on the board's own port (#6916).** A cookie belongs to a host, not a port, so
  any request the page starts to this computer on another port (a link to a site an agent runs here,
  a fetch, an image) would carry the person's board session there. The window sees every request
  to this computer before it leaves (WebView2's `WebResourceRequested`, filtered to addresses that
  name 127.0.0.1, localhost or [::1] anywhere in them, so other requests are not held) and answers
  one to 127.0.0.1, localhost or ::1 on any other port or scheme with a local 403, so it never
  leaves. This holds in every mode, since a connect window can switch to running this computer's
  board while it is open. If WebView2 will not take the check, the window does not open without
  it: the board opens in the browser instead. **Not covered yet (#8909):** a WebSocket the page
  itself opens, and a shared worker's own requests, neither of which WebView2 shows to the check.
  Only script already running in the board's page can start either, but the session token is
  HttpOnly, so that is how such script would get the token itself out to another process.
- **One window per board.** A second double-click brings the open window forward (restoring it if
  minimised) instead of opening another, and signs it in again with a fresh address from the same
  `--print-url` path, so opening Kosmos again also rescues a window that came up signed out. The
  zip's READ ME says to do that from the Start menu: its shortcut runs the Kosmos.exe that last
  refreshed it (the installed one, once Kosmos has installed itself), and the window lock is per
  board, not per copy of the program, so it is the same second launch.
  Like the Mac app's Reload, that returns the page to the board's front.
- **Boxes come after the window lets go.** Every box the window process shows, and the browser
  fallback, happen after its single-instance lock is released, so a double-click while one is up
  opens a new window rather than asking a closed one to come forward.
- **Links to other sites open in the person's browser**, whether they open a new window
  (`target="_blank"`, as the Mac app handles them, #1416) or navigate the whole window: this
  window has no Back button to return by. Only http and https are opened; anything else
  (`mailto:`, `ms-settings:`, `file:`), in a new window or this one, is refused with a box that
  says so.
- **A page that crashes is loaded again.** If WebView2 itself stops, the window closes and says
  your agents are still running.
- **The number of things waiting for you is on the taskbar button** (#3996), like the Mac app's
  red Dock badge: a small red circle with the count, 1 to 9 and then "9+", which a screen reader
  reads as "3 things waiting for you". The number is the board's own (`counts.waiting` on
  `/api/status`: agents that need you, unread direct messages and tasks held for you; unread project
  messages stay in the app, kosmos#9745); zero,
  or Settings > Computer > App icon switched off (#4025), shows no badge. While the page is
  polling the board it hands the window the count; when it goes quiet (the window minimised) the
  window reads `/api/status` itself every 10 seconds with the board token. A board that stops
  answering clears the badge after three misses. The badge is Windows' taskbar overlay icon, so it
  is there while the window is open, and not with it closed.
- **`--uninstall` closes the window first**, after the person said yes, because the removal
  deletes the web profile the window holds open.
- **When this PC cannot host the window** (no WebView2 Runtime, which Windows 10 may lack; a
  partly extracted folder; a Runtime that will not start), it does what a double-click did before:
  the board opens in the default browser, and a box says why. With nobody at the desktop the
  launcher starts the opener, as it always did.

**How it reaches WebView2.** Through WebView2's COM interfaces, declared at the bottom of
`KosmosLauncher.cs`, rather than Microsoft's managed wrapper DLLs. The wrappers would need
compile-time references, which would change the build flags this README, `verify-launcher.ps1`
and `tools.win-launcher-native.test.js` pin, and every probe the tests compile beside the source.
Declared here, the source still builds with nothing but the in-box compiler. The cost is that a
declaration out of order calls the wrong method without any compile error, so
`tools.win-launcher-native.test.js` pins every declared interface's id and slot order to
`WebView2.h`.

**What ships.** Only Microsoft's native loader, `runtime\WebView2Loader.dll`, with its licence
beside it. `tools/build-kosmos-windows.sh` takes it from the `Microsoft.Web.WebView2` NuGet
package, pinned by version and sha256. `runtime\` is a folder the updater and the move already
carry whole. The WebView2 Runtime itself is part of Windows 11 and is kept up to date by Windows;
Kosmos never ships it. An open window does not block an update: Windows lets the updater rename
a running exe and a folder holding a loaded DLL (measured on the box).

## Runs agents, or connects to them (#4381, the Windows half of #4356)

**Off on main.** `FirstRunChoice` in `KosmosLauncher.cs` is the release switch, the twin of the
Mac's `kosmosFirstRunChoice`. Off, the mode file is never read and every computer runs agents
exactly as before. The Mac's turned on with #4382, its connect computers' update look. This one
stays off until it is turned on on purpose: a connect Windows computer can now update and roll back by itself (below), which is what it waited on.

With it on, the choice is one word in `%LOCALAPPDATA%\Kosmos\mode` (`run`, `connect` or `both`),
read with the Mac's rules byte for byte: no file is `unset`, anything else (a `\r\n` ending, a byte
order mark, a read error) is `unreadable` and asks again. Only `Kosmos.exe` writes it.

- The window adds `?mode=unset`, `?mode=unreadable` or `?mode=both` to the board's address; the
  page (`frChoiceBridge`, `chrome.webview`) shows the first screen and posts `{ kosmosMode }` back,
  heard only from the board's own page and only while the window is asking.
- **Connect**: the badge stops, `Kosmos\board` is switched off (`/Change /DISABLE`; measured: a
  disabled task refuses `/Run` and starts nothing), the board is ended with its tree, then the
  window loads https://login.kosmosplus.com/. Every later launch starts only the window, never
  `server.js` or `open-board.js`, and repeats the stop. The window keeps to Kosmos Plus (the Mac's
  connect link rules) and says so when Kosmos Plus does not answer.
- **The way back** is the window's system menu (right-click the title bar, or Alt+Space): "Run
  agents on this computer", shown only on a connect computer. It writes `run`, switches the task
  back on and opens `Kosmos.exe` again.
- **Updates** (`engine/win32apply.js`): H7, H8, the resumers and the post-exit restart start no
  board unless the mode file is absent or reads `run` or `both`.
- **A connect computer updates and rolls back with no board** (#4382, the Windows half). The window
  runs `app\engine\win32connectupdate.js` with the bundle's node once its stop of the board is done,
  then once a day while it is open, and an hour after a look that could not reach the release host
  or was refused for now (another update under way, say).
  That file runs the board's own look and consent (`engine/update-ifnewer.js`, `latest-win.json`),
  and the board's own updater and rollback (`win32update.begin` / `rollbackToPrevious`), held to the
  connect computer's preconditions (the mode file reads `connect`, nothing answers on the port) in
  place of the board task's. Updates on (no `autoupdate.json`, or one that says on): it installs, and the window offers
  a Restart; it never restarts unasked. Updates off: a bar over the page and the system menu offer
  "Update Kosmos to X", and nothing installs until the person picks it. After an update the menu
  offers "Roll back Kosmos to X" (asked first). An update or rollback the person picked closes the
  window and opens the `Kosmos.exe` now in the folder. A newer download run on a connect computer
  (`--apply --from`, and `setup.ps1`) takes the same connect preconditions. Every run leaves the
  board stopped, and with no board to stop issues no `/End` at all. A rollback is offered only to a
  build that itself carries `win32connectupdate.js` (so launcher 8.1 or later): an older one would
  start agents here and could never update again. No look runs while an installed update waits for
  its Restart, and "Run agents" waits while the updater's files show an update on its way. What each
  answer does is decided by pure functions (`AfterConnectUpdate` and its neighbours), tested through
  a probe compiled beside the launcher (`tools.windows-connect-update-4382.test.js`).
- A launch that sets `PORT` never touches the logon task, which serves another port.

## What it does as an installer (win32-installer-native)

The zip has no installer, so the launcher does an installer's job. That is a
deliberate reversal of "it does nothing more than the `.cmd` did". The line it
still holds is **one copy of every fact**. The launcher does only what needs a
Windows shell API or a person. Anything already derived in the engine is asked
of the engine's own helpers, run with the bundle's node:

- **A Start menu entry.** Every launch of a real build refreshes
  `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Kosmos.lnk` through IShellLink
  (in-process COM, no PowerShell). It points at this exe, starts in the Kosmos
  folder, and uses the exe's icon. "A real build" means `manifest.json` names
  `"product": "kosmos"` and `"platform": "win32"`. A scratch or partial folder is
  never advertised.
- **An entry in Settings > Apps.** The same launch writes
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Kosmos`. It is per user,
  so there is no admin prompt. It carries DisplayName, DisplayIcon, DisplayVersion
  (from manifest.json), InstallLocation, UninstallString and QuietUninstallString
  (`"<exe>" --uninstall`), NoModify, NoRepair and EstimatedSize. **Publisher is
  the legal company name** (`PublisherLegalName` = "Kosmos Agent Manager, Inc."),
  the same name the code-signing certificate carries. (The exe committed with #3342
  was not rebuilt, so builds from then until the launcher was signed wrote no
  Publisher; the signed exe does.)
- **`Kosmos.exe --uninstall`.**
  - It asks "Remove Kosmos from this PC? Your agents will stop." and then "Also
    delete your agents' chats and settings? Your projects and your agents'
    working folders are kept either way.". Both default to No.
  - With no person to ask (`--console`, or a non-interactive run) it does nothing
    and exits 2.
  - The removing is `app\engine\win32uninstall.js --uninstall --yes`. It switches
    off and ends the board, removes every `\Kosmos\*` task through win32job and
    win32board, then reads the task list again: a folder goes only if no Kosmos
    task is left.
  - It deletes `%LOCALAPPDATA%\Kosmos` only when that is the plain folder and not
    also the data folder.
  - On a yes it empties `%APPDATA%\Kosmos` except every Kosmos's projects and
    agents' working folders, which it names. It leaves the data folder whole if
    the list of Kosmoses can't be read.
  - It never deletes the folder it runs from, and it names everything it left.
  - The launcher then removes the shortcut, its kept-here memory and the Apps
    entry, only once nothing was left behind.
  - It ends with "Kosmos is removed. You can now delete the folder ...". It never
    schedules deleting its own folder.
- **It installs itself, like Windows software does, and asks nothing (#3286).**
  Kosmos goes where Chrome, VS Code and Slack put a per-user install,
  `%LOCALAPPDATA%\Programs\Kosmos` (the Known Folder `UserProgramFiles`), with no
  administrator prompt.
  - **First run from a folder that gets cleaned up** (Downloads, the Desktop, OneDrive,
    a temporary or zip-extract folder; the Known Folder API catches a Desktop OneDrive
    redirected), with nothing installed: a small window titled Kosmos says "Installing
    Kosmos on this computer" while `app\engine\win32relocate.js --move --end-board
    --yes` copies exactly the updater's ENTRIES there, staged beside it and renamed into
    place, and points the engine pointer at it. The launcher then starts the installed
    exe and exits. The installed copy's own launch writes the Start menu entry and the
    Settings > Apps entry, and opens the board window. The downloaded folder is left
    exactly as it was.
  - **A board already serving from that folder** (anyone who ran Kosmos from Downloads
    before this build) is ended first (`--end-board`), but only one its logon task
    started, the hand-off's own rule. It comes back from the new folder when the
    installed exe starts, because the logon task boots through the pointer. Without this
    the board would keep reading its pages from the folder about to be abandoned: a
    board's identity is its build and world, never its folder, so the new copy's hand-off
    would find "this build" already answering and leave it there.
  - **A newer copy, from anywhere, with Kosmos installed**, updates the installed copy
    instead of becoming a second install: `app\engine\win32update.js --apply --from
    <this folder> --wait`, the in-app updater's own swap with a local folder in place of
    the download. The board stops, the installed build is kept as
    `.kosmos-update\previous-<version>`, the new one is swapped in, the board must answer
    as the new build, and anything that goes wrong puts the old build back. Then the
    installed exe starts.
  - **When the updater refuses** (it swaps only the copy the engine pointer names, whose
    board its logon task started), an installed copy that is *not* the one Kosmos starts
    from is an idle leftover, and `win32relocate.js --move --end-board --replace-older`
    installs over it, keeping it whole as `.kosmos-update\previous-<version>`, where the
    in-app roll back finds it. If that refuses too, the newer copy runs from where it is
    and a note says so. That is the behaviour before #3286, it is stable (the installed
    copy hands off only to a newer copy the pointer names), and the next launch of that
    download finds the installed copy idle and replaces it.
  - **Review of #3299.** A second launch while "Installing" or "Updating" is up waits
    for it (a per-session lock, `Local\Kosmos.InstallOrUpdate`) instead of racing it,
    then hands off to the fresh install. An update whose report came back late or
    refused, but whose swap happened, is read as done: the move then finds the build
    already there (SAME). Any path that ended the board ends with one running again: if
    the installed copy will not start (antivirus, say), this copy starts the board from
    where it is. A copy Kosmos could not be pointed at is not installed (`UNANCHORED`),
    so it is the plain note and a run from here. Only a provably newer version updates or
    replaces an install: the same version from another commit has no order, so it runs
    from where it is rather than risk a downgrade. A replaced install is set aside beside
    the target under a name the sweep of interrupted moves never touches, and only that
    one previous build is kept, as the updater keeps one.
  - **The same build or an older one** starts the installed Kosmos and re-points nothing.
    The installed copy itself does nothing new. A folder somebody chose on purpose (not a
    cleaned-up one), with nothing installed, runs where it is, unless it is outside the
    person's profile and other people on the PC can change it (#1765): then the launcher
    runs nothing from it (the uninstall included) and points nothing at it, and says to
    download Kosmos again into a folder inside the person's own user folder that exists
    (their Downloads folder, their Desktop when Downloads was moved to another drive, or
    else their user folder itself),
    which installs it. Only the person, SYSTEM, Administrators and TrustedInstaller may hold rights
    that change the folder, the code in it the launcher starts or loads (Kosmos.exe, runtime\,
    runtime\node.exe, runtime\WebView2Loader.dll, app\, app\server.js, open-board.js, and
    every other folder and file in it at any depth, bin\ included, which is first on every
    agent's PATH) or, on a folder above it, rename
    it away; one of them must own each; accounts are compared by SID, so a domain group such
    as Domain Admins is not one of them. A folder whose permissions cannot be read, or a
    drive with none (FAT, exFAT), is refused too, and so are a link (junction or symlink)
    inside it, a run folder that is a link or sits behind one, and a folder on a network
    share, whose accounts are the file server's. Reading all of a build takes under a tenth of a
    second. It is not a defence against a folder that
    was already changed: Kosmos.exe itself comes from that folder. A copy that already ran
    in place from such a folder before this check keeps its logon task and in-app updates
    there; its Start menu entry now opens to the refusal, and so does anything that starts
    Kosmos.exe from that folder again (the board reopening its window after an update shows
    the refusal box while the board itself keeps serving). The board does not yet notice
    for itself that it runs from such a folder; that is a follow-up on #1765. The fresh copy from Downloads
    installs itself and points Kosmos at the installed copy, so the board starts from there
    from the next sign-in (a board already serving from the old folder runs on until then),
    and the old folder can be deleted after that.
  - **When Kosmos cannot install itself** it says so in a plain note, never a question,
    and runs from where it is; it tries again the next time. The old Move Kosmos / Keep
    it here question and its per-folder memory are gone; the uninstall still deletes a
    `%LOCALAPPDATA%\Kosmos\launcher\kept-here.txt` an older launcher left.
  - **The download mark travels with the copy.** Windows marks files extracted from a
    downloaded zip (the `Zone.Identifier` stream), and the copy keeps it, as copying any
    file on Windows does. It is left in place: the person already passed SmartScreen for
    that download. Unblocking the zip before extracting (the READ ME's tip) leaves no mark
    at all.
Every helper is a dry run without `--yes`, which only the launcher passes: for the
uninstall, after the person confirmed; for the install and the update, because opening
Kosmos from a folder that gets cleaned up, or a newer download, is the request. The seams tests use are `internal static` fields that only a
probe compiled beside the source in a scratch folder replaces, never environment
variables the shipped exe reads. `tools.win-installer-native.test.js` covers them:
the Start menu goes to a temp folder, the key goes under
`HKCU\Software\KosmosTest\<guid>`, and the known folders are fakes.

It targets .NET Framework 4.x, which ships in-box on every Windows 10 and 11
machine: no runtime to install, and no bundled runtime to sign.

## The one-line install (setup.ps1)

`tools/windows/setup.ps1` is what the site serves at `https://installkosmos.com/setup.ps1`, for
`irm https://installkosmos.com/setup.ps1 | iex`. It reads `latest-win.json` (or
`latest-win-staging.json` under `KOSMOS_UPDATE_CHANNEL=staging`), downloads the versioned zip
publish-r2.ps1 published, refuses unless the zip matches both the pointer's sha256 and the
`.sha256` sidecar and the extracted Kosmos.exe is validly signed by Kosmos Agent Manager, Inc.,
then runs that Kosmos.exe from a fresh folder under `%TEMP%`. Everything after that is the
launcher's installer duties above: a temporary folder installs itself, a newer build updates the
installed copy, the same or an older one hands off. The script removes the extracted copy once
the launcher has handed over; any doubt (Kosmos running from it, the engine pointer naming it,
or either of those unreadable) keeps it. `tools.win-setup-ps1.test.js` runs it through
`irm | iex` against a fake host, including the launch step with a stand-in launcher.

What it trusts, stated plainly as `install/setup.sh` does for the Mac:

- **The origin.** The zip's SHA-256 is checked against the pointer and the sidecar, and all three
  come from the same origin: installkosmos.com over HTTPS, redirected to the Kosmos R2 bucket. That
  catches corruption, truncation and a half-updated CDN. It adds nothing against a compromised
  origin, which served the script too.
- **The signature is defence in depth, not a check of `app\`.** Kosmos.exe must be Authenticode
  Valid, with subject common name "Kosmos Agent Manager, Inc.", under Microsoft's ID Verified
  code-signing chain (an intermediate named "Microsoft ID Verified Code Signing PCA <year>", ending
  at Microsoft Identity Verification Root Certificate Authority 2020, matched by thumbprint). That
  proves the launcher came from Kosmos's verified signing identity. The rest of the zip is covered
  only by the checksums. That chain is Azure Artifact Signing's for every customer (node.exe is
  signed under it too), so the chain says "Microsoft verified this name", and the name says "Kosmos".
- **No signer thumbprint is pinned.** Azure Artifact Signing (Trusted Signing) certificates last
  about three days and rotate constantly, so a pinned leaf thumbprint would break the installer
  within days.

## Why it is committed rather than built during the release

The release lane runs on a Mac. Compiling this during a cut would make a Windows
machine a dependency of every release, and the Windows box is kept stopped. So the
binary is committed and `tools/build-kosmos-windows.sh` copies it in.

That trade is only acceptable because the binary's provenance is **checkable**. A
committed binary nobody can regenerate is an opaque blob; one anybody can
regenerate from the source beside it is not.

## Verifying it

On a Windows machine, from the repo root:

```
powershell -File tools/windows/verify-launcher.ps1
```

Exit 0 means the committed `Kosmos.exe` reproduces from the committed
`KosmosLauncher.cs`, and, because it is signed, that Windows accepts its
signature. The script prints the signature status, the signer and the timestamp
authority. `-Exe <file>` checks another copy against the source instead.

### How a signed binary is compared

Signing happens after the compile and changes exactly three things, all defined by
the PE/COFF format rather than by this compiler:

| what signing changes | how the check treats it |
|---|---|
| a certificate table appended at the end of the file, after up to 7 zero bytes of 8-byte alignment padding | cut off; it must be the whole tail of the file, start at the end of a fresh build's image, and the padding must be zeros |
| the optional header's Security data directory entry (index 4, 8 bytes: file offset and size of that table) | masked, located from the header, not hardcoded |
| the optional header `CheckSum` | already masked |

Every other byte is compared as before. Flipping one code byte in a signed copy
fails the check with one differing byte (and Windows reports the signature as
`HashMismatch`). The signature itself is Windows' to judge:
`Get-AuthenticodeSignature tools\windows\Kosmos.exe` must say `Valid`, and the
script fails if it does not.

### Why the comparison is masked

**This binary is not byte-reproducible, and that is a property of the compiler,
not a defect.** The only C# compiler on a stock Windows box is the pre-Roslyn one
shipped with .NET Framework, which has no deterministic switch. Two builds of
identical source, seconds apart, differ — measured, in three fields:

| field | why it varies |
|---|---|
| PE COFF `TimeDateStamp` | wall-clock time of the build |
| optional header `CheckSum` | derived, so it follows the timestamp |
| MVID (16 bytes) | a fresh GUID minted per compile |

Everything else — all the code — is identical. So the check builds twice, lets
those two builds say which bytes this compiler varies, and compares the committed
binary against a fresh one everywhere else.

**The mask is derived on the spot, never hardcoded.** A hardcoded offset list
would be a second copy of a fact about a compiler we do not control: a compiler
update that moved or widened those fields would leave the list masking the wrong
bytes, which is a check that hides the very difference it exists to find. The
script also refuses outright if more than 64 bytes vary between two builds, since
at that point masking would be concealing rather than normalising.

Two details in that script were bugs worth recording, because both produced a
confident wrong answer:

- **Both rebuilds must be named `Kosmos.exe`.** The output file name becomes the
  assembly's module name and is written into the metadata, so building to
  `one.exe` shifts every heap offset after it. That reported ~2300 differing
  bytes for a binary that was in fact correct, and briefly convinced me the
  committed exe did not match its source.
- **The mask is widened to whole 32-bit fields.** Two builds seconds apart
  usually differ only in the *low byte* of each timestamp. The committed binary
  was built at an arbitrary earlier time, so its copy of that field can differ in
  bytes the two reference builds agreed on. If any byte of a 32-bit field varies,
  the field varies.

The check is sensitive: changing `DefaultPort` by one in the source makes it fail
with 2 differing bytes.

## Rebuilding it

If you change `KosmosLauncher.cs`, rebuild the binary **in the same commit**:

```
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe ^
  /nologo /target:winexe /optimize+ /platform:anycpu ^
  /win32icon:assets\kosmos.ico ^
  /out:tools\windows\Kosmos.exe tools\windows\KosmosLauncher.cs
```

Those flags are the ones `verify-launcher.ps1` uses. If they change, they must
change in both places, and the binary must be rebuilt.
`tools.win-launcher-native.test.js` compares the two.

**A source or icon change without a rebuild now fails two checks (#6512):**
`tools.win-launcher-signin-6512.test.js` (every PR, from git history: the exe's
last commit must contain the last commit to the source or to `assets/kosmos.ico`) and
`tools/build-kosmos-windows.sh` (the cut refuses the same drift). Even a
comment-only edit to `KosmosLauncher.cs` counts: the git check cannot tell a
comment from code, so commit the exe again with it (a rebuild of unchanged code
still passes verify-launcher.ps1). A lane that cannot build on Windows hands the
branch to the Windows box to rebuild and re-sign before it merges; it does not
merge the source alone. Both checks read only the ORDER of commits, so a branch
that committed an exe built from other source (a rebase that kept the wrong side
of a binary conflict) passes them: verify-launcher.ps1 is what compares bytes.
The same test runs it on the Windows box but not in CI, whose compiler is not the
one the exe was built with; run it by hand before merging a rebuilt exe. The test needs full history, which the CI workflows
check out (`fetch-depth: 0`); in a shallow clone it skips, so keep that setting.

**A rebuild drops the signature, so it must be re-signed in the same commit**
(see [Signing](#signing)). An unsigned rebuild still passes the provenance check,
but since #6679 it cannot ship or merge green: the zip's read-me tells people
Kosmos.exe is signed, so tools/build-kosmos-windows.sh refuses an unsigned one, and
tools.build-windows-connector-4597.test.js fails CI when the committed exe carries
no signature.

If you change the icon master, regenerate the icon first
(`powershell -ExecutionPolicy Bypass -File assets/make-kosmos-ico.ps1`), then
rebuild the binary: the icon is compiled into it.

## The kosmos command for other launchers (#8770)

The agent's `kosmos` command ships as three files in `bin\`, one per kind of caller:

| file | who runs it |
|---|---|
| `kosmos.ps1` | Windows PowerShell 5.1 and pwsh 7 (a bare `kosmos` resolves here) |
| `kosmos` (no extension) | Git Bash |
| `kosmos.exe` | cmd.exe, a scheduled task, node's `spawn('kosmos', args)` without a shell |

This was measured on the Windows box with all three in one folder: adding the exe changed nothing for PowerShell or Git Bash.

Before the exe, everything in the last row failed with "'kosmos' is not recognized". A script that read that failure as an empty answer took "no agents" for the truth.

`kosmos.exe` is built from `cli\KosmosCli.cs`, a few dozen lines. It writes its argv as the JSON file `kosmos-cli.js` already reads (`--kosmos-argv-file`, as `kosmos.ps1` sends it), then runs `..\runtime\node.exe` with the same stdin, stdout and stderr. It returns the CLI's exit code unchanged. No second command line carries the words.

**Not a `.cmd`.** cmd re-parses `%*` inside a batch file, so a caller that escaped correctly for one parse, as in `kosmos msg x a^&calc`, has the caret eaten and the batch line runs `calc`. This was measured on the box with a one-line `.cmd` wrapper, and the exe kept the same line as text. Node also refuses to spawn a `.cmd` without a shell, for this reason.

It is committed, signed and verified exactly like `Kosmos.exe`, with its own flags (a console program, no icon). Rebuild from the repo root:

```
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe ^
  /nologo /target:exe /optimize+ /platform:anycpu ^
  /out:tools\windows\cli\kosmos.exe tools\windows\cli\KosmosCli.cs
```

Then sign it and check it:

```
powershell -File tools/windows/verify-launcher.ps1 -Cli
```

It lives in `cli\` because `kosmos.exe` and `Kosmos.exe` are the same name on a case-insensitive file system. The output name is compiled into the binary, so it must stay `kosmos.exe`.

`tools/build-kosmos-windows.sh` checks four things before the exe ships:
- it is signed;
- on Windows, Windows itself accepts the signature;
- its last commit contains the last commit to `KosmosCli.cs`;
- the zip contains `bin/kosmos.exe`.

It is not in win32update's `REQUIRED_ENTRIES`, because a build from before #8770 is still a whole build.

### A second copy for a person's own Path (#10184)

The same `kosmos.exe` also ships alone in `bin\terminal\`, and that is the folder `Kosmos.exe` puts on a person's own Path (#5358). In `bin\` a person's PowerShell would pick `kosmos.ps1`, and a stock Windows PowerShell (execution policy Restricted) refuses every script. In `bin\terminal\` the exe is the only `kosmos`, so cmd.exe and every PowerShell run it. Kosmos does not change anyone's execution policy.

When the exe's own folder is named `terminal`, it uses the `bin\` folder above it for `kosmos-cli.js` and the runtime. That one source change is why `KosmosCli.cs` and `kosmos.exe` were rebuilt for #10184. Agents keep `bin\` first on their Path, unchanged. A person's own Git Bash now runs this exe too, not the extensionless shim, which stays in `bin\` for agents. If a person typed `bin\` into their own Path themselves, Kosmos leaves it there, and it comes first, so their PowerShell still picks `kosmos.ps1`.

## The native owner check (#1765)

`bin\kosmos-pipe-owner.exe` is what each Windows message delivery runs, before it writes anything, to ask Windows who holds the agent's channel. It does exactly what the Windows PowerShell check in `engine/win32channel.js` (`OWNER_SCRIPT`) does, in about 45 ms against about 240 ms. Where it is missing, the PowerShell check runs as before.

It is committed, signed and verified exactly like `kosmos.exe` (a console program, no icon). Rebuild from the repo root:

```
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe ^
  /nologo /target:exe /optimize+ /platform:anycpu ^
  /out:tools\windows\owner\kosmos-pipe-owner.exe tools\windows\owner\KosmosPipeOwner.cs
```

Then sign it and check it:

```
powershell -File tools/windows/verify-launcher.ps1 -Owner
```

`tools/build-kosmos-windows.sh` checks the same four things as for `kosmos.exe`, against `KosmosPipeOwner.cs` and `bin/kosmos-pipe-owner.exe`.

## The port

`DefaultPort` in the source is a **third copy** of the board's default port — the
board owns it, the build script reads it out of `server.js`, and this is the copy
nobody can see because it is compiled in. `tools/build-kosmos-windows.sh` compares
the two and refuses the build on a mismatch, rather than shipping a binary that
opens a browser on a dead port while the board sits there working.

`PORT` in the environment still overrides it at runtime, and a malformed value is
ignored rather than fatal: the board reads `PORT` itself and applies its own
default, so refusing to start here would turn a stray environment variable into
"Kosmos is broken" on a machine where the board would have come up fine.

## Signing

The committed `Kosmos.exe` is **Authenticode-signed** by **Kosmos Agent Manager,
Inc.**, through Azure Artifact Signing, and RFC 3161 timestamped by the Microsoft
Public RSA Time Stamping Authority. Artifact Signing certificates last only a few
days; the timestamp is what keeps the signature valid after the certificate
expires. Check it with:

```
Get-AuthenticodeSignature tools\windows\Kosmos.exe
powershell -File tools/windows/verify-launcher.ps1
```

Because the binary is committed, the signature is applied here, to the committed
file, not during the release: the release lane on the Mac copies the signed exe
into the package unchanged.

**Whenever `KosmosLauncher.cs` changes:** rebuild (above), sign the new exe, run
`verify-launcher.ps1`, and commit the signed exe with the source change. The signing
tool and its credentials live only on the Windows box, so a launcher change has to
pass through it.

A new certificate earns SmartScreen reputation over time, so the first downloads
may still show "Windows protected your PC", now naming Kosmos Agent Manager, Inc. as
the publisher. The package's `! READ ME FIRST` file still walks a person past it.
