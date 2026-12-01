# homer-win-rootacl-8439: Kosmos's data folder is the person's own on Windows

**Posture:** production

Card: kosmos#8439. Design from Renet Tilley's read-only survey on the card (protect the folder, not each write).

## Problem (measured on the Windows box)

- 258 secret-looking files under `%APPDATA%\Kosmos` and `%LOCALAPPDATA%\Kosmos` on a real 0.8.15 install. Inside the person's profile they are effectively owner-only: the person, SYSTEM and Administrators, inherited from the profile. The connector's `remote\` keys are explicitly protected by kosmos-relay `winacl.rs` (#4597).
- A data folder moved outside the profile (`AGENT_WORKFORCE_DATA` under a folder like `C:\tmp`) inherits `BUILTIN\Users: ReadAndExecute`, and `Authenticated Users` can create in it. So the board token, member and sealing keys, provider keys and community keys there are readable by every local account. Nothing in Kosmos sets or checks this. Node's file `mode` (0o600) does nothing on Windows.
- The board writes secrets four ways (survey): `securewrite.writeSecret` (61 files), 8 hand-rolled writers (board token, fedseal key, community keys, win32-channel keys, ...), appends, and `copyFileSync`. An append or a copy takes the folder's inherited list, so no per-write helper can carry them all.

## Change (first version; the review sections below change it, read them as current)

- New `engine/win32rootacl.js`:
  - `decide(answer)` is the pure rule over `win32recordacl.readAcls`'s answer for one folder. It returns `private` when only the person, SYSTEM, Administrators or CREATOR OWNER are allowed in; `protect` when anyone else is; `fat` for a drive with no access lists; and `unreadable` otherwise.
  - `ensurePrivateRoot(root)` (Windows only, never throws):
    - It reads the folder. If it is already private it does nothing, which is the profile default, so a normal start costs one PowerShell read and changes nothing.
    - Otherwise it runs `icacls <root> /inheritance:r /grant:r *<user>:(OI)(CI)F *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F /Q` (by SID, so no localized names), then reads it again to be sure.
    - A FAT or exFAT drive is reported, not "fixed".
- `server.js` `onListening`: on Windows, `ensurePrivateRoot(store.ROOT)` runs in a `setImmediate`, off the boot path. It logs only when it protected the folder or could not.
- Windows carries a folder's new inheritable list down to what is already inside, so secrets written before the first protected start are covered too.

## Tests

- New `engine/win32rootacl-8439.test.js` (has `win32` in the name, so Windows CI runs it):
  - every platform: `decide` over each case, the exact icacls arguments, every `ensurePrivateRoot` outcome with stand-ins (a private folder is never rewritten), and that `server.js` runs it on listening, Windows-only, off the boot path;
  - Windows: a real folder under a parent with `Users: RX` inherited. Control: a 0o600 file in it is readable by Users. After `ensurePrivateRoot`, that file, a file written after, and an appended file are each private, and a second run does nothing.
- Live: the real board (sandboxed: own data, workers, projects, launch, fake tmux, DRY_RUN, port 16293) started on a data folder under a loosened parent. It logged `made the data folder private`. The folder is protected with only the three, and all 16 files the board wrote are private.

## Rejected

- A `secret` option on `writeSecret` alone: it misses the hand-rolled writers, appends and copies (the board token, sealing key, community keys and win32-channel keys among them).
- Rerouting every writer: 8 rewrites, and appends and copies still uncovered.
- Refusing to start on a loose folder (the #6692 style, `aclRefusal`): that folder is the person's own data. Fixing its list is what they would want, and it can be undone (icacls /reset).

## Weakest part

1. **The first seconds after a start on a loose folder.** The board provisions its token in the same `onListening`, and the protection runs a moment later (one PowerShell read, then icacls). In that window a newly written secret is readable by others; propagation then fixes it. Only on a folder that was loose, and only once.
2. **A very large data folder** takes a while for icacls to carry the list down. It runs off the boot path, so the board does not wait, but the window in 1 lasts as long as that.
3. **A temp made outside the folder and renamed in** keeps the list it was made with. Renet's survey found every writer makes its temp inside the folder; a future writer that does not would not be covered.
4. Undo copies (`copyFileSync` of a person's own files) are covered by inheritance, like everything else in the folder.

## Challenge review 1 (fixed in 9da33e5c09)

- BLOCKER: a data folder on a network drive could be locked against the board itself (the share's server does not know this computer's account). Now network drives and shares are never changed, only reported, and after any change the board writes and reads a probe, undoing the change (`/inheritance:e`) if it cannot.
- An explicit entry for another account on the folder survived `/grant:r`: each loose SID is now removed (`/remove:g`). A child with its own entry kept it: everything inside is now reset to inherit (`icacls <root>\* /reset /T /C`), with a `started`/`done` marker so an interrupted reset finishes on the next start. A folder owned by another account is taken back (`/setowner`). The worlds' base (it holds every named world) and the legacy leaf are covered (`dataRoots`).
- The hook moved beside #1760's owner-only step, inside `if (boardAuthState.on)` (a real board only), and a test process never touches the real folder.
- **Decided, not fixed:** secrets exposed before the change stay valid; the board says so in its log. There is no rotation API, and federation/member keys need their own design (a follow-up card).
- **Live check:** a fully sandboxed board never enforces auth (boardauth.enforced = !fullySandboxed), by design, so the moved hook cannot be driven by a sandboxed board. Evidence is the earlier live run (same function, hook at its first position: folder protected, all 16 board-written files private), the two real-Windows tests with controls, and the source test pinning the hook's place.

## Challenge review 2

- `icacls /C` exits 0 past files it could not change (measured by the reviewer: "Failed processing 1 files", exit 0), so the contents are now READ after the reset (`countLooseInside`, PowerShell): only when nothing inside lets another account in, or is owned by one, is the marker set to `done`. Otherwise `failed`, and the next start tries again.
- Files and folders inside that another account owns are taken back first (`icacls <root>\* /setowner *<user> /T /C`): an owner can always rewrite its own list.
- The probe file carries the process id (two boards starting at once).
- A board shut out after the change gets inheritance turned back on; the detail now says the other changes stay, and how to undo them (`icacls <root> /reset`). The log line after protecting names the undo too, for someone who shared the folder between their own accounts on purpose.
- Weakest part, added: a file inside that the person cannot take ownership of (another account removed their rights, without admin) stays reported as `failed` on every start until an administrator fixes it. Reported, never claimed private.

## Challenge review 3 (fixed: b06e142774 blocker, 0204fbaabf warnings)

- BLOCKER, reproduced by the reviewer: the contents step's `icacls ... /T` follows directory junctions and symlinks out of the data folder (`/L` does not stop it), so it would change files that are not Kosmos's. To fix: a PowerShell walk that never enters a reparse point replaces both /T calls, with per-item failures counted and named. A real-Windows test will use a junction to an outside folder with its own entry, and a control showing it survives.
- To fix: the undo hint does not last (an opt-out, or say so); a folder owned by another person's account is reported, not taken; unreadable items are counted, not fatal.
- Fixed: one PowerShell walk (`resetContents`) replaces both `icacls /T` calls and never enters a reparse point. A real-Windows test makes a junction to an outside folder; its file keeps its own entry. Per-item failures are counted and named, never fatal.
- Fixed: a folder owned by another person's account (S-1-5-21-...) that is also let in is reported (`shared` -> failed), never taken. The log says plainly that Kosmos keeps the folder private on every start (no undo that would not last).
- Weakest part, added: someone who shares a data folder outside the profile between two of their own accounts on purpose has no opt-out; it is protected on every start unless the other account owns it (then reported).

## Taken over by Renet Tilley (12-01 11:53 CST, Splinter); review 4 (Renet's own read, fixed in 6b77c9e759)

Splinter's three asks, each now a stand-in test with a mutant that reds it (six mutants, all red):
1. **A failure never locks the owner out.**
   - FOUND: icacls stopping after `/inheritance:r` and before its grants left the folder letting nobody in, with no undo (the catch only returned). The NEXT start then read the folder as `private` (no loose entry, owner the person), found the `started` marker, and the contents walk made every file inherit only from a folder that granted nothing: the board shut out of all its files. Fixed: the catch turns inheritance back on, as the shut-out path did.
   - FOUND: `decide` called a folder `private` when only SYSTEM and Administrators were let in. Added `userIn`; the walk runs only when the folder lets the person in and the board can write there (now on a resumed start too).
   - The walk (PowerShell) first proves the folder passes the person's own entry down (allow, inherited by folders and files, at least Modify); if not, it changes nothing inside and says so. **Windows-only: not run on a Mac.** Needs a real-Windows arm (a folder granting the person "this folder only", marker `started`: nothing inside changes).
2. **An existing tree is never left half changed (silently).** The `started` marker is now written BEFORE any change; if it cannot be, nothing is changed (before, a failed marker write was ignored, so a start that died after the folder change left the contents loose with nothing to finish them). After the change the folder is read again BEFORE the walk (was: after it), so a folder still loose or not letting the person in never has its contents touched. A walk stopped part way leaves `started`, and the next start finishes it.
3. **It never follows a junction.** The walk already skipped reparse points (review 3). NEW: the data folder itself, or any folder above it, being a link (realpath differs from the path, case-insensitive) is reported and never changed, since the list changed would be the target's. A folder whose link state cannot be read is left as it is. A private folder is never asked (no cost on the usual start).

Weakest parts, added:
- **Hard links.** A file inside that is a hard link to a file elsewhere shares that file's list; the walk would change it. Only possible on a file the person can already change the owner and list of, so no new access is gained, but it is a change outside the folder. Not fixed: needs a link count per file (GetFileInformationByHandle), which PowerShell 5 does not expose simply. Named for the reviewer.
- **Does icacls's own propagation (on the folder, no /T) follow a junction inside?** icacls on the folder alone carries the new inheritable entries down through Windows (SetNamedSecurityInfo). Whether that propagation enters a junction is not measured. Homer's live proof must check it: a junction inside a loose data folder to an outside folder, then the outside folder's list unchanged.
- realpath can differ for a subst or mapped drive spelling, which is refused as a link (reported, folder left loose). The safe direction.

## Review 5 (opus, whole branch, 12-01 12:0x CST): 2 WARNING, 4 NIT; fixed in the commit after this plan line

- WARNING (ask 2): the walk could report done without visiting everything: an unlistable folder was not counted bad, a lazy listing could stop outside the per-item try, and Node passed `failed` with `bad == 0`. Fixed: an unlistable folder counts bad; the listing is read whole (`GetFileSystemEntries`) inside its try; the walk prints `complete = $true` only after the loop and Node requires it; any `failed` path fails the start.
- WARNING (ask 1): after BOTH the change and its undo failed, the folder lets nobody in, the marker is unreadable, and the next start called it `private` silently, every start. Fixed: a folder that does not let the person in is `failed` on every start, with the one command that undoes it; the undo is said to have worked only when it did (both undo sites).
- NIT taken: a call that failed (a timeout on a large tree) after the folder was in fact made private is kept (fresh read: private and lets the person in), not undone and spread again; otherwise undone as before.
- NIT taken: the Windows "does not pass access down" arm could not fail on its safety assert; the file now sits in a subfolder with its own entry and the folder grants the person `(OI)(NP)`, so without the walk's guard the person is shut out of the subfolder and the read fails.
- NIT taken: links inside (junctions, symlinks, OneDrive placeholders) are counted and named in the `protected` detail, never claimed private.
- NIT declined: a symlink arm beside the junction one. Creating a symlink on Windows needs developer mode or admin (it would skip on most boxes, Windows CI included), and the walk's check is the ReparsePoint attribute, the same for both.
Stand-in tests: five mutants of the round-5 guards, each red. Not testable on a Mac: the PowerShell changes (`complete`, the unlistable-folder count, the link count); the Windows arms and Homer's rerun cover them.
Weakest premise, added: "the person is let in" means an allow entry for their own SID on the folder; a folder that lets them in only through a group (Users, a custom group) now reads as `failed` on every start. In the profile the person has their own entry (Homer's 258-file measurement), so the usual start is unchanged.

## Review 6 (sonnet, whole branch, 12-01 12:13 CST): 1 WARNING, 3 NIT
The reviewer walked every await and return and found no lockout, no silent half-change and nothing outside the folder; it confirmed the PowerShell on 5.1.
- WARNING, fixed: the walk's pass-down guard ignored PropagationFlags and Deny entries: an `(OI)(CI)(NP)` entry for the person passed it, and the walk would then shut them out two levels down. Now it needs PropagationFlags None, and any Deny for the person on the folder fails it. `decide`'s `userIn` is false when a Deny for the person sits beside an allow. New Windows arm: `(OI)(CI)(NP)` on the folder, a file two levels down, marker `started`: nothing inside changes and the file stays readable.
- NIT taken: the probe is removed even when its read-back fails.
- NIT taken: when the first icacls call and its undo both fail, the detail now says "if the first call changed it, it may let nobody in" (a call refused before any change left nothing to undo).
- NIT declined: walk scale on a very large tree. A tree over 10 minutes is reported failed and retried, never silent. Persisting progress, or skipping folders, is a second design; measure first on a real large data folder (Homer).
- NIT declined: `/inheritance:e` on a folder that had inheritance off with loose entries re-adds the parent's entries. It only follows a failed change, never locks anyone out, and the next start protects it again.
- NIT already covered: a person let in only through a group reads `failed` (weakest premise, review 5).
Mutants, each red: the Deny check in `decide`; the probe cleanup. Not testable on a Mac: the PowerShell guard's new flags (the Windows arm covers it).

## Review 7 (opus, whole branch, 12-01 12:20 CST): 1 WARNING, 3 NIT; all taken
- WARNING (ask 1), fixed: ONE failure, not two, could leave the folder letting nobody in: the board killed (restart, update, shutdown) while the single icacls call was spreading `/inheritance:r` down the tree, before its grants. The undo never ran, and on a large tree the undo itself spread under the same timeout. Fixed by order, not by undo: `icaclsSteps` grants the three first, with inheritance still on, then a second call turns inheritance off and removes the loose entries. Stopped anywhere, every item holds the old list or one with the person's own entry. No undo is run after either call fails (removed: the review 4 undo and the review 5 "kept" read are no longer needed). The undo after a board probe failure stays (that case is a list that shuts the board out).
- NIT, fixed: a Deny for any group the person is in (from WindowsIdentity.Groups, not the SID) fails the walk's guard.
- NIT, fixed: the "not let in" return: a board that can still use the folder (elevated, through Administrators) and no started marker is `private`, nothing to do; the undo command is offered only for a folder that lets nobody in at all; otherwise it names an entry for another account or a Deny.
- NIT, fixed: an unreadable folder list in the walk is said as unreadable, not as "does not pass your access down".
- Caught in my own read before commit: `$me.Groups` on the SID would always be empty; it reads the identity's Groups.
Mutants, each red (six): steps reversed; inheritance:r in the grant call; an undo after a failed grant; the elevated-board return removed; the wording switch inverted; `empty` always false.

## Review 8 (sonnet, whole branch, final round of the cap of 8, 12-01 12:24 CST): 1 WARNING, 3 NIT
The reviewer traced asks 1 and 2 through every call, including a kill mid-call, and found no lockout and no silent half-change; grant-first holds (the person never has less than before at any point).
- WARNING (ask 3): "nothing checks the folder is Kosmos's; AGENT_WORKFORCE_DATA pointed at D:\ or Documents would have that folder's contents rewritten". **Premise measured false:** `store.dataRootFor` (store.js:96) always joins the app name, so the root is `<AGENT_WORKFORCE_DATA>\Kosmos`; `worlds.baseRoot` goes through the same function. **Hardened anyway** (it would take one future caller): `ensurePrivateRoot` refuses any folder whose own name is not Kosmos's (`Kosmos`, or the old `AgentWorkforce`), before any change. Stand-ins: a drive root, Documents and C:\tmp are refused with no call; controls for both names; the names checked against store.js's source (this test file still never loads the store). Two mutants, both red.
- NIT declined: `/C` on the strip call. It acts on the folder alone (no /T), so there are no children for /C to continue past; a failure is reported every start.
- NIT declined: a board running as SYSTEM would name S-1-5-18 twice in the grant. Kosmos does not run as SYSTEM; if icacls refused it, the result is `failed`, reported, nothing taken.
- NIT already covered: an 8.3 short spelling of the root reads as a link and is refused (the safe direction; plan, review 4).

**Loop ends at the cap (8 rounds, Homer's 3 counted).** No BLOCKER is open. Round 8's one WARNING had a false premise and is hardened with a test. Rounds 4 to 8 each found and fixed something real in the area Splinter named (lockout, half-change, outside the folder), so the next check is the live one, not another reader: Homer's run of the Windows arms at this head, in throwaway folders only, then the live board proof.

## Merge conditions (Splinter, 12-01 12:25 CST): 0.8.42 at the earliest, only with all three
1. **Homer's rerun green** of engine/win32rootacl-8439.test.js at the head (6 Windows arms). Asked.
2. **Live proof, kill -9 between the two calls included.**
   - The kill: `.claude/plans/rootacl-8439-killproof.js` (Windows only, throwaway under %TEMP%, loads no store). For each call (grant, then strip), a child runs the real `ensurePrivateRoot` with real icacls.exe and TerminateProcesses itself the moment that call returns. Then: every file still readable by the person; a normal start finishes (protected, every file private and readable); a further start does nothing; the folder is removed. Prints PASS/FAIL per arm.
   - The board: the hook runs only inside `if (boardAuthState.on)`, and a FULLY sandboxed board never enforces auth (`boardauth.enforced = !fullySandboxed`, by design). So a live board proof needs a board with its own throwaway data folder under a loose parent and ONE surface left live under HALF_SANDBOX_OK, which keeps auth enforced. Which surface is safe to leave live on the Windows box is Homer's call; the data folder must be the throwaway one.
3. **An off switch without an update:** `KOSMOS_PRIVATE_DATA_FOLDER=0` (also `off`, `false`, `no`, any case). Set for the person's account (`setx KOSMOS_PRIVATE_DATA_FOLDER 0`) and restart Kosmos: every start then reads and changes nothing, and the log says "the data folders' permissions are not checked or changed: turned off by KOSMOS_PRIVATE_DATA_FOLDER". Unset or any other value leaves it on. Four mutants, each red (the check removed; only "0" accepted; always off; the log line removed).

## Splinter's ruling on the board half (12-01 12:27 CST), and what replaced the live board proof
**No half-sandboxed board on the PC, on any surface** (that is the shape of the previous night's incident). The board half is proven instead by:
(a) the kill proof (`.claude/plans/rootacl-8439-killproof.js`), which drives the real `ensurePrivateRoot` with real icacls;
(b) the hook's own test: the hook body moved from server.js into `win32rootacl.protectDataRoots` (server.js computes the folders and calls it once, from `setImmediate`, inside #1760's enforced-only block, without waiting). Tests: it calls the folder step once per Kosmos folder; never when not enforced, not Windows, or switched off (said once); never under the real Roaming folder in a test process (nor any when that folder is unknown); a failure is one log line and never rejects; the source pin holds the call's place, its `enforced: boardAuthState.on`, and `setImmediate`. Eight mutants, each red.
**No real board start has been observed running this change.** The first real one is Josh's own, at the update that carries it. Guard for that start: the FIRST change to a folder writes one line to the board log naming the folder and the undo: `setx KOSMOS_PRIVATE_DATA_FOLDER 0`, restart Kosmos, then `icacls "<folder>" /inheritance:e` (files' own earlier entries are not restored). `ensurePrivateRoot` marks that first change (`first: true`), not a resumed finish.
To reconsider (reversible): a live board run, only if Homer has a second Windows user or a VM (Splinter asks).

## Real board start on a GitHub-hosted runner (run 46716273204, 12-01 12:34 CST, head b83446c1fd)
Splinter's replacement for a board on the PC: `.github/workflows/windows-rootacl-8439.yml` runs `tools/windows/rootacl-liveboard-8439.js` (refuses unless RUNNER_ENVIRONMENT=github-hosted; the repo's own runners are self-hosted macOS, read from the runners API) and then the kill proof. Runner printed `GitHub Actions 1000055259 (github-hosted)`.
- **Real board, ALL PASS:** profile start twice (nothing changed or said, %APPDATA%\Kosmos private); a folder under a loose parent (start 1: one line naming the folder and the undo; the folder and all 14 files the board wrote private; start 2: nothing); the off switch (left loose, said).
- **Kill proof, 10 FAIL, a real product bug found:** the runner's %TEMP% is an 8.3 short path (`C:\Users\RUNNER~1\...`), and review 4's link check compared `realpath` with the path, so the short spelling read as a link: refused before any icacls call (so the child was never killed either). A person whose data path is spelt short would never have been protected. Fixed: each folder on the path, up to the drive, is asked whether it is itself a link (`lstat().isSymbolicLink()`, which Node reports for junctions and symlinks alike); an 8.3 alias is not. Stand-ins: a link at the folder, its parent, or the drive refuses; no link anywhere is protected and asks every folder; an unreadable one refuses. Two mutants, both red. The kill proof keeps `os.tmpdir()` (the short path) on purpose, so it covers this.
- The temporary branch push trigger reruns the workflow with this fix.

## #9641's Windows CI went red, and why (12-01, 15:15 to 15:35 CST)
- Windows CI run 46743650105 (shard 2) ran engine/win32rootacl-8439.test.js at e68c613523: 13 tests, 0 skipped, 2 failed,
  both lockout-guard arms (a folder that does not pass the person's access down, (OI)(NP) and (OI)(CI)(NP), with a
  'started' marker: the walk must refuse). Homer's box had them passing. Splinter stopped the merge.
- Diagnosis on the hosted runner itself, on a throwaway branch (`rootacl-8439-diag`, one job per push, never merged):
  the runner is the built-in Administrator (RID 500), elevated, and there `icacls /inheritance:r` KEEPS the inherited
  entries as explicit ones, so the person's own copied (OI)(CI) entry swallowed the narrow grant (runs 46747426298,
  46747871417, every step dumped as the guard reads it). The folder really did pass the person's access down, and the
  guard was right to allow the walk: the FIXTURE never built its scenario on that host. The product's own strip removes
  loose accounts by name (`/remove:g`), so it does not depend on `/inheritance:r` removing them (the real-board CI run
  on the same image made the folder private).
- Fixed in the fixture (`narrowGrant`): inheritance off, then the person's own entry and Administrators removed, then the
  narrow grant, then the person's entries read back exactly as the guard reads them; a fixture that cannot build its
  scenario now fails loudly instead of testing something else.
- Measured on the hosted runner with the fixed file (run 46748671881): **elevated (built-in Administrator) 13/13, and a
  standard local user made for the job (not in Administrators) 13/13, 0 skipped each.** So the guard refuses for an
  elevated board too (Splinter's point: some people run it so). The guard reads only the person's own entry, so where
  only Administrators passes access down it refuses: the safe direction.
