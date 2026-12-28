'use strict';
/**
 * #1777 -- run the Windows tests ON WINDOWS.
 *
 * This fleet develops and tests on macOS. The engine carries dozens of test files about its
 * Windows behaviour, and on a Mac they either simulate win32 or skip the arms that need the
 * real thing, so a green suite here says nothing about Windows (#1777's "false green"). The
 * `windows` job in .github/workflows/windows.yml runs this script on a real Windows runner.
 *
 * WHAT IT RUNS: every test file with "win32" in its name, in engine/ and at the repo
 * root; the root's tools.win-* / tools.windows-* files; the files named in ALSO
 * (engine) and ALSO_ROOT; and (kosmos#9286) every other test file whose text branches on a
 * Windows host or uses a Windows fixture (speaksWindows below), unless HOST_BRANCH_EXCLUDED
 * says why it cannot run there. In shards when WINDOWS_TESTS_SHARD is set (parseShard below);
 * the workflow runs one job per shard. kosmos#9411: it takes no arguments (one is refused with the usage), and
 * off Windows it runs only with WINDOWS_TESTS_HERE=1, since it takes no turn in a shared Mac's test queue (refusal
 * below). One file at a time, stdin closed (a child that reads
 * stdin would otherwise wait for ever), with a per-test timeout so a hang is named as the test
 * that hangs, and an overall budget so the job ends with a verdict rather than being killed.
 * Left out: the files in HOST_BRANCH_EXCLUDED (none since #9286; an entry needs a card). github.test.js (a fake `gh`
 * script, measured red on Windows in #1777) and tools.build-windows (Mac-side release tooling)
 * are out only because neither their names nor their text match the rule; one that gains a
 * Windows signal is selected and needs an exclusion to leave again. tools.publish-windows-2008
 * is selected since #9286 by its skipOnWin32 arms: its channel vocabulary arm runs there.
 *
 * FLAKY: a few tests' results depend on the runner's own network or timing; FLAKY names them,
 * and they are not judged either way. A kill or crash is never excused as flaky.
 *
 * SKIPS: a selected file whose EVERY test skips is a failure unless ALL_SKIP_OK names it, since
 * this job is the only place its arms run. A file that skips SOME of its tests is counted in the
 * log, not judged. An ALL_SKIP_OK file whose tests now run is stale on CI; off CI (your own Windows
 * computer, which may have the runners the CI runner lacks) it reads "ran here" instead (#8368).
 *
 * MEASURED: a line a test prints starting "MEASURED: " is copied to this log even when the file passes.
 *
 * HOW IT JUDGES: a failing file is a failure unless KNOWN_RED lists it, with its card AND the
 * exact tests expected to fail. Any other failing test in a listed file, or a listed file that
 * was killed (a hang), is a failure. A listed test that now PASSES is also a failure, "take it
 * off the list", so the list cannot turn into a permanent excuse or hide what else goes red in
 * the same file. A stale entry fails every run on main, and a PR's run only when the PR touches
 * that file or this script (staleBlocks). Measured on windows-latest before this was written: see
 * #1777.
 *
 * WHAT A GREEN HERE IS NOT: a GitHub Windows runner is a Windows Server image, run as an
 * admin, with no Kosmos user setup. It is evidence about Windows, not about a user's laptop.
 *
 * ON YOUR OWN WINDOWS COMPUTER (#7247): `node tools/windows-tests.js` (and `npm test`, through
 * tools/run-tests.sh) loads tools/no-schtasks-preload.cjs into every node process the run starts,
 * so their schtasks calls do not reach the computer's real Task Scheduler, where Kosmos keeps its
 * board and agents. It guards node only: test:shell's bash scripts never load it, and a process
 * started with an environment that replaces NODE_OPTIONS or leaves it out runs unguarded. Most
 * tests stub their scheduler calls; one that does not could end a live task, such as the board's.
 * A test that needs the real scheduler sees schtasks.exe as missing (ENOENT). On
 * CI the preload is not loaded. To run against the real scheduler on purpose, on a computer whose
 * tasks you can lose, set KOSMOS_TESTS_REAL_SCHTASKS=1. To see every refused call, set
 * KOSMOS_SCHTASKS_BLOCK_LOG to a file path.
 */

const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

// Files without "win32" in their name that still speak about Windows behaviour. The engine ones
// are named bare; root ones carry no prefix. Since kosmos#9286 a file whose text speaks about Windows
// (speaksWindows) is selected without a line here, so many entries below are now redundant and kept
// for their notes. A line is NEEDED for a file with no Windows signal in its text: 23 such files on
// 2026-11-28 (24 with kosmos#9422's, 28 with kosmos#8378's last four, 29 with kosmos#9427's, 30 with kosmos#9753's, 31 with kosmos#9976's, 32 with kosmos#10422's, 34 with kosmos#11658's), pinned by engine/windows-tests-1777.test.js so none is dropped as redundant.
const ALSO = ['projects.test.js',   // kosmos#9267: the temp-folder refusal, on a real Windows runner (its chmod arms skip by skipOnWin32)
  'undo.ino-9435.test.js',   // kosmos#9753: its exact-id and hard-link arms, on NTFS (its injected collision left no Windows signal in its text)
  'trust-lock-3088.test.js',   // kosmos#9427: 12 processes on one lock met the mkdir EPERM there (no Windows signal in its text)
  // kosmos#8378: the last files the Windows job did not select that were red there, fixed (no Windows signal in their text)
  'autobalance-scoped-8862.test.js', 'automove-default-8846.test.js', 'backupstate-7746.test.js',
  'kosmos-report-hook.lost-9422.test.js',   // kosmos#9422: the Windows hook tells a lost turn end at the next prompt (no Windows signal in its text)
  'kosmos-report-hook.exit-8014.test.js',   // kosmos#9976: the Windows hook's real-process exit, where #8014's crash was; it now reads the keep answer (no Windows signal in its text)
  'kosmos-report-hook.backon-10422.test.js',   // kosmos#10422: the Windows hook tells a session reporting is on again (no Windows signal in its text)
  'communityread-repliesnew-11932.test.js',   // kosmos#11932: a replies marks file that cannot be read, on NTFS
  'communityread-answered-11610.test.js', 'community-11170.test.js',   // kosmos#11658: the store write of a reply-to answer and the replies read straight after it, in one process, on NTFS (no Windows signal in their text)
  // kosmos#8378 cluster 3: fixed to hold on Windows and measured green on its runner, so the job keeps them green there
  'reporthook.test.js', 'trust.canonical-spelling-2129c.test.js', 'pdfpreview-9218.test.js', 'receipt-5153.test.js', 'usageagy-5158.test.js', 'remove.redisable-7409.test.js',
  'loginexpiry-file-9097.test.js',   // kosmos#9097: the off-macOS login file reader and the Windows warning, on a real Windows runner
  'accountcarry-8048.test.js',   // kosmos#9273: a hook written with ~ is one hook with $CLAUDE_CONFIG_DIR on Windows too (its mkfifo arm skips there)
  'orgchartfile.test.js',   // kosmos#9272: the org chart reader's real runner, with a node stand-in for claude; its #!/bin/sh arms skip
  'messages.notafile-9279.test.js',   // kosmos#9279: a folder in the message log's place reads as unreadable on Windows too
  'heavyjobs-9217.test.js',   // kosmos#9217: a heavy job's process is judged by signal 0 there, with no ps to read its start
  'loginexpiry-why-9107.test.js',   // kosmos#9107: the off-macOS refusal lines, on a real Windows runner
  'macrestart-8988.test.js',   // kosmos#8988: the Mac card's restart reader is plain file reading; only the arm that runs a bash function skips
  'storecheck-8863.test.js',   // kosmos#8863: the start check and last good copies, after a Windows crash report
  'instructionreread-noticeid-8912.test.js',   // kosmos#8912: the numbered changes-file entries; only the FIFO arm skips (Windows has no mkfifo)
  'attachments-stream-6734.test.js',   // #6734: the store's stream lifecycle (rename/remove after close)
  'tunnelcommand-8378.test.js',   // #8378: a .js connector stand-in really starts through node on Windows
  'connect.install-997.test.js',   // kosmos#8378: the Claude install contract on Windows (claude.exe download, .exe runnability)
  // kosmos#8378: the token-only guard's test files. Their sandbox is made outside the home (test-support/tmpscope-outside-home.js),
  // so the arms that hold on Windows run there (#5664 step A among them); each arm about the macOS or Linux guard, POSIX
  // startup files, POSIX path lines, the PATH scan Windows does not build yet or /bin/bash skips with its reason.
  'hookscripts-5774.test.js', 'startupfiles-5774.test.js', 'startplugins-5774.test.js', 'launchpath-5516.test.js',
  'configstart-5516.test.js', 'launchprune-5663.test.js', 'boardkeychain-4491.test.js', 'startimports-5774.test.js',
  'feedbackday-7875.test.js',   // #7875: kosmos feedback day, run through the Windows CLI's own handler
  'feedbackday-rooms-9943.test.js',   // #9943: its room and agent-message counts (readers injected)
  'feedbackday-rooms-record-9943.test.js',   // #9943: the same through the real message-log reader, in a sandbox
  'howhint.test.js', 'howhint-cli-8935.test.js',   // kosmos#8935: the first-use pointer through the Windows CLI (a launch-token agent); its bash half skips there with a reason
  'communityguide.test.js', 'taskguide.test.js', 'claimguide.test.js', 'postguide.test.js', 'agentguide.test.js', 'imagesguide.test.js', 'imagesrun.test.js',   // kosmos#8735, #10695: kosmos community --how, kosmos task --how, kosmos claim --how, kosmos post --how, kosmos agent --how and kosmos images --how through the Windows CLI; their bash halves skip there with a reason
  'agentpermission-5406.test.js', 'backupdevicekey-5535.test.js', 'platform.test.js', 'store.test.js', 'windows-coupling-audit-1732.test.js', 'runners.win-runnable-2270.test.js',
  'create.test.js', 'create.apostrophe-8784.test.js', 'outbox.test.js', 'remove.test.js', 'world-guard-lift-1704.test.js', 'personalinstr.test.js',
  'setup-assistant.winrules-4752.test.js',   // #4752: the guide's real rules, read on a Windows host
  'securewrite.fsync-5434.test.js',   // #5434: its Windows-only skips (EPERM, EISDIR) run only there
  'projects.linuxopen-5881.test.js',   // #5881: its Linux arms and its Mac and Windows controls run there (the Windows one through a spy); the stand-in arm skips
  'accounts.fsync-5434.test.js',   // #5434 slice 2: the account stores' saves must work on Windows too
  'create.switchmem-7410.test.js',   // #7410: a switch off Claude copies its notes; its runner stand-ins carry .cmd on Windows
  'create.switchwords-7445.test.js',   // #7445: a switch between two non-Claude runners says the conversation does not come across; stand-ins carry .cmd
  'store.fsync-5434.test.js',   // #5434 slice 4: store.js's profile, settings and picture saves, on Windows too
  'orgkeypin-5686.test.js',   // #5686 b1-mac: the company-key pin is written and checked on Windows too (its 0600 check skips there)
  'manifest-verify.recovery-6609.test.js',   // #6609, #6692: the release key list record on Windows too (hard link, rename, folder fsync, and its access list in place of 0600/0700); its read-only arm skips there
  'allowance.fsync-5434.test.js',   // #5434 slice 5: the account folder's weekly files, on Windows too
  'create.codexfsync-5434.test.js',   // #5434 slice 7: the codex config.toml rewrite, on Windows too
  'create.codexlock-5434.test.js',    // #5434 slice 8: one lock for the codex config.toml writers; the trust append flushed
  'trust.fsync-5434.test.js',   // #5434 slice 6: trust.js's Claude Code config and settings saves, on Windows too
  'personfsync-5434.test.js',   // #5434 slice 9: ~/.claude.json and agy settings saves, on Windows too
  'agyhooks.fsync-5434.test.js',   // #5434 slice 10: agy's .agents/hooks.json save, on Windows too
  'setupsettings.fsync-5434.test.js',   // #5434 slice 11: the guard's Claude Code settings saves, on Windows too
  'instructions.fsync-5434.test.js',   // #5434 slice 12: an agent's brief and its kept previous version, on Windows too
  'undo.fsync-5434.test.js',   // #5434 slice 13: Undo's restore, saved-aside copy and kept copies, on Windows too
  'backupstate-5535.test.js',   // #5535 E0.6: the backup state file; a rename refused while a scanner holds it must read as retry on Windows
  'boardauth.fsync-5434.test.js',   // #5434 slice 14: board.token flushed, a zero-filled one healed, on Windows too
  'secrets.fsync-5434.test.js',   // #5434 slice 15: world id, applied policy and phone-notify state saves, on Windows too
  'create.supfsync-5434.test.js',   // #5434 slice 16: the supervisor and report bridges install, on Windows too
  'state.fsync-5434.test.js',   // #5434 slice 17: worlds, projects, removed list, you.json, policy.json saves, on Windows too
  'chat.fsync-5434.test.js',   // #5434 slice 18: conversation threads and the DM seen-cursor, on Windows too
  'switches.fsync-5434.test.js',   // #5434 slice 19: fourteen small setting and marker saves, on Windows too
  'records.fsync-5434.test.js',   // #5434 slice 20: twelve Kosmos records, on Windows too
  'state21.fsync-5434.test.js',   // #5434 slice 21: sign-in state, agent browser config, feedback, Windows records, launch record
  'undoindex.fsync-5434.test.js',   // #5434 slice 22: Undo's switch and index, and the sweep's unreadable-index guard
  'caches.fsync-5434.test.js',   // #5434 slice 23: caches, markers and nudge records, on Windows too
  'settingswrite.fsync-5434.test.js',   // #5434 slice 3: the provider settings writers, on Windows too
  'store.real-root-5418.test.js',   // #5418: the test-process root rule is live in this job, so its own test runs here too
  'sendertoken.revokeifunchanged-5418.test.js',   // #5418 ask 2: the cleanup's last guard, on Windows too
  'sendertoken.prune-ended-5208.test.js',   // kosmos#5208: sealing, compacting and deleting files a reader may hold open, on Windows too
  'restoresink.test.js',   // #5536: the restore sink's Windows duties (Unicode names, link on NTFS, junction refusal) are measured here
  'restoreresume-5536.test.js',   // #5536 slice 3: resume on NTFS (case-folded names, the record and lock identity checks where O_NOFOLLOW is 0)
  'restoreworld-5536.test.js',   // #5536 slice 4b: the restored workers and projects moved into the new Kosmos by rename on NTFS, and the sink opened on the folder made for it
  'accounts.wiredefaulthooks-5612.test.js',   // #5612: the default account's reporting hooks, wired on the real win32 platform
  'computerprint-5532.test.js',   // #5532: the computer print's real-registry arm reads this runner's registry
  'orgenroll-5531.test.js',   // #6113: its owner-only checks skip and its unreadable-id arm swaps the file for a folder on Windows
  'cert-watch.test.js',   // kosmos#6602: its owner-only mode check skips on Windows; the rest (the reader, the switch file) runs there
  'sheetpreview.test.js',   // kosmos#8122: the spreadsheet preview's link refusal must hold on Windows, which has no O_NOFOLLOW (only the FIFO arm skips)
  // kosmos#8378: shared Windows fixtures (a stand-in Task Scheduler in test-support/jobfixture.js, runner stubs Windows
  // counts as runnable in test-support/runnerstub.js, USERPROFILE beside HOME). Each arm about launchd, tmux, POSIX
  // modes or the macOS LaunchAgents survey skips with its reason; the rest runs here.
  'discover.adopt.test.js', 'qwen-review2-5977.test.js', 'machine.test.js', 'register.test.js', 'delete-leftover.test.js',
  'connect-keep-8293.test.js', 'create.compat-7206.test.js',
  'status.codex-model-switch-4416.test.js',   // kosmos#8466: a Codex model switch, read against the Scheduled Task's own file
  'status.cardmodel-8601.test.js',   // kosmos#8601: a Claude model change, read against the Scheduled Task's own file
  'status.cardmodel-realjob-8601.test.js',   // kosmos#8601 review 2: the same through the real job reader (the stand-in Task Scheduler)
  // kosmos#8378: runner resolution and the codex install through the real Windows pipeline (tar.exe, codex.exe in the
  // tree, the verified marker); its chmod-folder and ~/.local/bin/agy arms skip with their reasons.
  'runners.test.js',
  // kosmos#8378: the Grok expand refusal, the installing-while-proving read and the gone-node Gemini launcher, through
  // the real Windows pipeline (tar.exe, grok.exe.br, gemini.cmd, the verified marker); its macOS and Linux pipeline
  // arms skip with their reasons.
  'runners.gemini-grok-3713.test.js',
  // #8617: making an agent's Files folder (the one leaf, a file in the way, a connected agent, the sweep) on a real
  // Windows disk; the link arm skips there (symlinks need elevation).
  'dmfiles.folder-8617.test.js',
  'geminidirs-5812.test.js',   // kosmos#8378: the Gemini workspace folders and trust file, Windows turnFolders included; only its one file-mode check skips there (POSIX modes)
  'guardstate-5668.test.js',   // kosmos#8378: the token-only guard's per-agent record; only its file-mode check skips there (POSIX modes), and the deny rule is spelled with the guard's own Windows form
  'feedbackpull-fast-9180.test.js',   // kosmos#8378: kosmos feedback pull's index; only its file-mode test skips there (POSIX modes)
  'instructionreread-changes-7149.test.js',   // kosmos#8378: the instruction changes file; its file-mode checks (POSIX modes), its double-quote folder arm (a Windows file name cannot hold one) and its planted-link arm (symlinks need elevation) skip there
  'instructionadds.test.js',   // kosmos#8378: the instruction additions store, its unreadable-store arms included (EACCES forced through the read there, kosmos#9269); only its file-mode test skips (POSIX modes)
  'geminisettings.wrote-8362.test.js',   // kosmos#8378: the Gemini settings write record and its undo, the unreachable-file arm included (EACCES forced through realpath there, kosmos#9269); only its file-mode checks skip (POSIX modes)
  'instructions.test.js',   // kosmos#8378: the instruction file's read and save, its home the sandbox through USERPROFILE and its unreadable-file arms included (EACCES forced there, kosmos#9269); its file-mode tests (POSIX modes), its three fifo arms (Windows has no fifos) and its symlink arms (symlinks need elevation) skip there
  'enrolsign-7116.test.js',   // kosmos#8378: the enrolment join codes, review and coordinator arms on Windows; the arms that need kosmos-se (the Mac's Secure Enclave signer), its file-mode check, and the unreadable or linked join-codes arm (chmod 0o000, a symlink) skip there
  'handoversign-8819.test.js',   // kosmos#8378: the hand-over bytes and their refusals on Windows; the arms that run a stand-in kosmos-se (the Mac's Secure Enclave signer) by its shebang line skip there
  'museinstall.test.js',   // kosmos#8378: the Muse Code install button's seams with a launcher Windows counts as runnable (writeRunnerStub). No win32 branch, so this listing is optional
  'muserun.test.js',   // kosmos#8378: Muse turn parsing and onModel with a fake runMuse, its linked workspace a junction (no elevation needed); its process arms already skip off a Mac
  'musestatus.test.js',   // kosmos#8378: Muse sign-in state; its Mac-only arms already skip off a Mac, and the chmod 0o000 unread-file half skips there (POSIX modes)
  'create.spoken-name-1367.test.js',   // kosmos#8378: a refusal speaks the display name, with runner stubs Windows counts as runnable and the stand-in Task Scheduler
  'create.switch-account-1373.test.js',   // kosmos#8378: switching an agent between accounts, with runner stubs Windows counts as runnable
  'create.setprovider-google-xai-3296.test.js',   // kosmos#8378: switching to and from Gemini, Grok and Antigravity, with runner stubs Windows counts as runnable
  'create.setprovider-writes-2811.test.js',   // kosmos#8378: the exact set of paths setProvider writes, the Windows startup task sentence included, and its two failed-write arms (the folder's EACCES forced through rename and the temp open there, kosmos#9269)
  'create.switch-claude-5091.test.js',   // kosmos#8378: switching to Claude onto the main or a named account, with runner stubs Windows counts as runnable and a junction for the shared history (no elevation needed)
  'create.runner-dir-1616.test.js',   // kosmos#8378: the runnable-binary gate (a folder, a stripped file, a real stub); the two tmux-path arms skip there (Windows runs agents without tmux)
  'create.qwen-5977.test.js',   // kosmos#8378: the Qwen account checks; the arms that switch an agent onto Qwen skip there (Kosmos refuses a Qwen agent on Windows, #5977 r3)
  'create.blockdrop-1673.test.js',   // kosmos#8378: a block dropped by the byte cap is reported, with runner stubs and the stand-in Task Scheduler
  'create.claude-probe-1916.test.js',   // kosmos#8378: the probe verdict table, and the real probe with a node stand-in claude started through tunnelCommand (kosmos#9269)
  'create.installjob-gemini-grok-3296.test.js',   // kosmos#8378: Gemini, Grok and Antigravity backfills and repairs against the stand-in Task Scheduler
  'connect.willinstall-dryrun-1556.test.js',   // kosmos#8378: the will-install dry run and its control, with a runner stub Windows counts as runnable
  'firstrun.willinstall-wiring-1556.test.js',   // kosmos#8378: the first-run will-install wiring, with a runner stub Windows counts as runnable
  'delete-leftover.offthread-7835.test.js',   // kosmos#8378: the off-thread runner for deleting a leftover folder, with node standing in for /bin/cat and /bin/sleep
  'delete-leftover.running-8640.test.js',   // kosmos#8378: the session-name and claim arms run on Windows; the arms that hand it tmux pane folders (absolute POSIX paths), run a fake tmux by its shebang, or make a folder name with a newline skip there, since Kosmos runs no tmux on Windows
  'devicedoor-bounded-4326.test.js',   // kosmos#8378: runBounded's output cap, spawn failure, a finishing probe's exit and output, and stream order, with node stand-in probes; the timeout arm (a SIGTERM-ignoring child) and the process-group arm skip there (Windows has no signals or POSIX process groups)
  'discover.location-2414.test.js',   // kosmos#8378: the bare home scan with a fixture home (HOME and USERPROFILE); its top-level symlink arm skips there (symlinks need elevation)
  'discover.register-1531.test.js',   // kosmos#8378: adopt and register with the main-path arms against the stand-in Task Scheduler
  'dmfiles.test.js',   // kosmos#8378: the Files folder and its refusals with native paths
  'feedback.triagedir-6265.test.js',   // kosmos#8378: triage's folder notes, with the --dir path as shellArg quotes it; its linked-report arm skips there (symlinks need elevation)
  'filenotices-scale-8464.test.js',   // kosmos#8378: the file-owner notice's change scale on Windows; its FIFO arm (Windows has no mkfifo) and its six symlink arms (symlinks need elevation) skip there
  'filewho-7989.test.js',   // kosmos#8378: kosmos project who on Windows, its UNC share arm included (kosmos#9269); the mkfifo arm, the macOS mount-path arm and the two symlink arms (symlinks need elevation) skip there
  'handoff.test.js',   // kosmos#8378: kosmos handoff's facts on Windows, the git-erroring answer (a bad config the real git cannot parse) and the unreadable-state arm (EACCES forced through the open there) included (kosmos#9269); only the stub-git arm (a #!/bin/sh script on PATH) skips
  'homescan-5870.test.js',   // kosmos#8378: the per-pass read cache on Windows; the arms that read hook scripts through the macOS guard skip there (the Windows guard is tokenguard.win32-5664.test.js)
  'machine.agentautostart-3182.test.js',   // kosmos#8378: the autostart row's aggregation and the Windows omission; only the arm that reads launchctl through the macOS seam (by process.getuid) skips there
  'messages.test.js',   // kosmos#8378: direct messages on Windows, the read-only-Inbox hard-link arm included (its EACCES forced through unlinkSync there, kosmos#9269); only the planted-symlink arm skips (symlinks need elevation)
  'openaiaccounts.test.js',   // kosmos#8378: the account list, names, live check and add-by-key run on Windows, with a node stand-in codex started through tunnelCommand (kosmos#9269)
  'openaiaccounts.chatgpt-driver-2338.test.js',   // kosmos#8378: the ChatGPT sign-in driver on Windows with a node stand-in codex (kosmos#9269), device mode there and no real browser; only the SIGTERM-ignoring arm skips (Windows has no signals)
  'grokaccounts.reauth-3391.test.js',   // kosmos#8378: signing in to Grok again on Windows with a node stand-in grok; its two failed-rename arms force the rename's EACCES through the fs call there (kosmos#9269); only the symlink refusal skips (symlinks need elevation)
  'grokaccounts.reauthcancel-6000.test.js',   // kosmos#8378: cancelling a Grok sign-in on Windows with a node stand-in grok; its failed move and delete arms force the error through the fs call there (kosmos#9269); only the three SIGTERM-trapping arms skip (Windows has no signals)
  'grokaccounts.subscription-3391.test.js',   // kosmos#8378: the Grok subscription sign-in driver on Windows with a node stand-in grok (kosmos#9269); only the symlinked work-slot arm skips there (symlinks need elevation)
  'installroot-6713.test.js',   // kosmos#8378: the install rule (leaveAlone, ensureStatusLine) with a stand-in real home made through USERPROFILE; the install/setup.sh arms (the Mac and Linux installer) and the three arms that make a symlink (symlinks need elevation) skip there
  'loginended-9031.test.js',   // kosmos#8378: the ended-login readers and the probe folder run on Windows (the HOME arm with USERPROFILE); the two arms that fake tmux with a #!/bin/sh script skip there
  'loginexpiry-sandbox-8050.test.js',   // kosmos#8378: the browser-checks login date and the sandbox-prefix rule run on Windows; the Keychain CONTROL skips there, and so do the arms that check only an absence (off macOS the reader answers null either way, so without the control they prove nothing)
  'oldsigninline-9038.test.js',   // kosmos#8378: the old sign-in line through the real snapshot() runs on Windows; the readPaneLogin arm skips there (tmux and ps stand-ins; Kosmos runs no tmux on Windows)
  'feedbacksend.test.js',   // kosmos#8378: sending feedback on Windows, the unsaved-mark arm included (its EACCES forced through the temp open there, kosmos#9269); only the fixed POSIX temp-root arm skips (sandboxed() has none there by design)
  'guide-deny-4752.test.js',   // kosmos#8378: the guide's deny rules on Windows; the two arms that read rules back as absolute POSIX paths, and the three that make a symlink (symlinks need elevation), skip there
  'machine.agentautostart-4479.test.js',   // kosmos#8378: the Windows autostart row runs there (through platform win32); the arms that drive the macOS arm through launchctl skip
  'disconnect-agent.test.js',   // kosmos#9271: undoing an add against the stand-in Task Scheduler (test-support/jobfixture.js): the Scheduled Task goes too, so the agent can be added again
  'musefront.test.js',   // kosmos#9270: the Muse front on Windows, its turn log rotation included; only its file-mode checks skip there (POSIX modes)
  'musefront.failing-9817.test.js',   // kosmos#9941: the Muse front's failing and refused reports; its one file-mode check runs only off Windows, its link arms use a junction there. Named so it stays selected even if its text loses the Windows signal
  'feedback-note-8896.test.js'];   // kosmos#9286: fixed for Windows in #8378 with no Windows branch or fixture left, so only this line runs it there
// test-support.remove-tree.test.js (#5074): the shared win32 cleanup retry's own tests, which ran here inside the
// shims file before the helper moved.
const ALSO_ROOT = ['engine.live-execution-1598.test.js', 'bridges.board-proof-1765.test.js', 'tools.plus-signin-2036.test.js', 'test-support.tool-guard-4326.test.js',   // kosmos#8378 cluster 3, measured green on Windows
  'server.agent-restart-removed-8071.test.js',   // kosmos#10141: its win32 branch went (one rule everywhere now); the restart guard's case fold still runs on Windows
  'tools.browser-checks-home-3675.test.js',   // kosmos#8378: its planted home is USERPROFILE too, which Windows reads
  'engine.runnable-not-directory.test.js',   // kosmos#8378: its .exe stand-in and the tmux-less installedCheck keys, on a real Windows runner
  'test-support.fds-on-9276.test.js',   // kosmos#9276: the descriptor counter the attachment tests use, its probe path where /dev/fd is absent
  'teamcreate-structure-4557.test.js',   // kosmos#9272: making a team on Windows (where.exe binaries, the win32job seams, an empty roster)
  'cli.world-outbox-1704.test.js', 'engine.boardauth-1946.test.js', 'report-hook-allowed-5495.test.js',
  'tools.run-tests-winwd-9278.test.js',   // kosmos#9278: the per-file watchdog on Windows, through the real runner
  'tools.run-tests-winleak-9278.test.js',   // kosmos#9278 step 3: the leftover-process checks and stops, on real Windows processes
  'test-support.remove-tree.test.js',
  'tools.cleanup-fixture-tokens-5418.test.js',   // #5418 ask 2: the cleanup tool must plan and remove the same way on Windows
  'engine.reachable.test.js',   // #5548: its caller keys are posix so a module is not its own caller; measured red here before
  'tools.command-words-7262.test.js',   // #7262: the shared reader; since #7318 its tool-guard arms run here too
  'tools.run-tests-chunks-7257.test.js',   // #7257: npm test's node --test in chunks under Windows' command-line cap
  'cli.project-remove-member-7405.test.js',   // kosmos#8378: the Windows CLI's remove-member arms run here; its Mac CLI arms skip by skipOnWin32
  // kosmos#8378: the board's roster through the pane source the Windows board uses, and its jobs in a stand-in Task
  // Scheduler; the tmux-stop, launchd and bash sign-in mock arms skip with their reasons.
  'server.test.js', 'server.disconnect-stop-2570.test.js', 'web.not-running.test.js',
  'server.codexlimits-6176.test.js',   // kosmos#8454: a moved Codex agent's job time, read from its Scheduled Task's file
  'cli.community-repeat-8483.test.js',   // kosmos#8483: the Windows CLI's repeat and maybe-503 arms run here; its Mac CLI arms skip by skipOnWin32
  'cli.community-following-9017.test.js',   // kosmos#9017: the Windows CLI's following and follow --list arms run here; its Mac CLI arms skip by skipOnWin32
  'cli.agent-model-8666.test.js',   // kosmos#8378: the Windows CLI's arms run here; its Mac CLI arms skip by skipOnWin32
  'cli.task-ownername-9201.test.js',   // kosmos#8378: the Windows CLI's arms run here; its Mac CLI arms skip by skipOnWin32
  'cli.task-listmarks-9188.test.js',   // kosmos#8378: the Windows CLI's arms run here; its Mac CLI arms skip by skipOnWin32
  'cli.agent-move-8048.test.js',   // kosmos#8378: the Windows CLI's arms run here; its Mac CLI arms skip by skipOnWin32
  'cli.agent-delete-leftovers-8547.test.js',   // kosmos#8378: the Windows CLI's arms run here; its Mac CLI arms skip by skipOnWin32
  'cli.agent-restart-8071.test.js',   // kosmos#8378: the Windows CLI's arms run here; its Mac CLI arms skip by skipOnWin32
  'cli.task-who-4887.test.js',   // kosmos#8378: the Windows CLI's arms run here; its Mac CLI arms skip by skipOnWin32
  'server.register-routes-6714.test.js',   // kosmos#9284: the register routes, with the survey and the register asking a stand-in Task Scheduler
  // kosmos#9286: fixed for Windows in #8378 with no Windows branch or fixture left, so only these lines run them there.
  'cli.version-4892.test.js', 'cli.feedback-note-8896.test.js'];

// Test files that speak about Windows (speaksWindows) but are not run there, each with why. kosmos#9286: an entry is
// for a file that CANNOT run there (it fails or hangs there, or it is Mac-side tooling); a file whose every test skips
// there is selected and listed in ALL_SKIP_OK instead, so the runner says when one of its arms starts to run.
const HOST_BRANCH_EXCLUDED = {
  // Empty since kosmos#9286: every file listed here before was run on the Windows runner (run 46194298475, and run
  // 46197221166 for the seven #9336 added). Those whose every test skips there are in ALL_SKIP_OK, the files with reds
  // were in KNOWN_RED until kosmos#9343 fixed them, and the rest are selected and pass. Probe 4 (run 46201262704)
  // re-measured the files #9342 changed after that: three left ALL_SKIP_OK (their arms run now) and accountcarry-8048
  // left KNOWN_RED.
};

// Selected files whose every test may skip on the runner, each with why. Any OTHER selected file
// that runs and skips all of its tests is a red: this job is the only place those arms run.
const ALL_SKIP_OK = {
  // kosmos#10781 slice 4a: all 5 tests skip on Windows (each carries HOLD_OFFERED); the page and hold-off route tests run there from server.heldfollow-10781.test.js.
  'engine/heldfollow-10781.test.js': 'it turns the hold on, and the hold is not offered on Windows in this slice (isOn is false there)',
  // kosmos#10781 slice 3b: all 4 tests skip on Windows (windows shard 1, run 50444494213, PR #11506).
  'supervisor.heldupdate-10781.test.js': 'it runs the supervisor (bin/agent-supervisor.sh) and a real tmux through /bin/bash, which Windows does not have; the hold is not offered on Windows in this slice',
  // kosmos#11421: its one test skips on Windows (windows shard 4 on PR #11495). The order it guards (nothing is made before
  // OpenAI answers) runs here in engine/openaiaccounts.test.js, whose #11421 tests use a node stand-in codex.
  'server.keyfirst-11421.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: the stand-in codex is a shell script, which Windows cannot run by name',
  // kosmos#11389: all 7 tests skip on Windows (windows shard 3 on PR #11462); the Windows CLI's own arms are
  // tools.windows-kosmos-cli-accountkey-11389.test.js, which runs here.
  'cli.accountkey-11389.test.js': 'it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  // kosmos#11387: every test in the file skips on Windows (read from the source: each carries the same skip).
  'engine/supervisor-tmuxenv-11387.test.js': 'it runs the supervisor\'s bash functions and a real tmux, which Windows does not have',
  // kosmos#11140: every test in the file skips on Windows (windows shard 3 on PR #11142).
  'tools.throwaway-board-store-11140.test.js': 'the helper is a bash library for the Mac release gates, sourced by tools/plus-signin-auto.sh and tools/board-render-auto.sh, which are run on a Mac',
  // kosmos#7348: all 4 tests skip on the Windows runner (windows shard 4 on PR #10684).
  'ios.export-design-shots-7348.test.js': 'it runs ios/tools/export-design-shots.sh, a Mac build script that reads an Xcode result bundle with xcrun; Windows builds no iPhone app',
  // kosmos#10228: a home and keychain of its own is built for the Mac only; every test skips on Windows (read from the source for PR #10509: each test carries a skip that is true on win32).
  'supervisor.ownkeychain-10228.test.js': 'a home and keychain of its own is built for the Mac only, and every test skips: it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path; ownHomeFor is called only by the Mac and Linux supervisor (bin/agent-supervisor.sh), which Windows never runs; these arms fake the Mac with POSIX paths, which path.join writes with backslashes there; and the helper is for the Mac',
  // kosmos#10086: step 1h of the cut (tools/release.sh, bash on a Mac); all 45 tests skip on Windows (run 47989549048, PR #10446).
  'tools.cut-step1h-10086.test.js': 'it runs lines of tools/release.sh, the bash cut script that runs only on a Mac; Windows never cuts',
  'cli.task-review-10592.test.js': 'it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',   // kosmos#10592: the Windows CLI's half is in tools.windows-kosmos-cli-570.test.js
  'cli.updating-health-10275.test.js': 'it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',   // kosmos#10275: the Windows CLI does not read the board pause
  'cli.cmtstdin-11330.test.js': 'it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',   // kosmos#11330: the Windows arms are in tools.windows-kosmos-cli-cmtstdin-11330.test.js
  'cli.groupmsg-10591.test.js': 'it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',   // kosmos#10591: the Windows arms are in tools.windows-kosmos-cli-group-10591.test.js
  'engine/win32agyreply.e2e.test.js': 'needs a signed-in Antigravity; the runner has none',
  'engine/win32agysignin.e2e.test.js': 'needs Antigravity installed; the runner has none',
  'engine/win32codexreply.e2e.test.js': 'needs a signed-in Codex; the runner has none',
  'engine/win32codexsup.integration.test.js': 'needs a real Codex binary; the runner has none',
  // kosmos#10229: all 13 tests skip on the Windows runner (run 47682990364 for PR #10238).
  'engine/signinend-10229.test.js': 'the agy and Muse sign-ins run in tmux, which Windows does not have (endSession returns at once on win32)',
  // kosmos#9689: both tests skip on Windows (the nightly windows-rest run of 12-09 read them red).
  'engine/tmuxquiet-10529.test.js': 'it runs a fake tmux that is a shell script, by its shebang line, which Windows cannot do; and a Windows board finds no tmux when it asks (Kosmos neither ships nor uses tmux there), so tmux\'s "no server running" cannot reach its log',
  // kosmos#10274: every test sets POSIX file modes (600, 000), which Windows does not enforce.
  'engine/projects.listfiles-modes-10274.test.js': 'it sets POSIX file modes with chmod, and Windows does not enforce them, so an owner-only file cannot be made there',
  // kosmos#9431: both tests skip on the Windows runner (run for PR #9434).
  'engine/agenttmux-9431.test.js': 'the stand-in tmux binaries are shell scripts, which a Windows host cannot run',
  // kosmos#8593: every test skips on the Windows runner (run 46244103737).
  'engine/runners.legacy-codex-8593.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it plants a Mac Codex (a #!/bin/sh program behind a symlink) and installs through the POSIX pipeline (/usr/bin/tar); a Windows board never resolves a Codex the person installed this way',
  // kosmos#9286: every test skips on the Windows runner (run 46194298475); each says why, as its exclusion did.
  // kosmos#9286 probe 2 (run 46197221166): excluded on main by #9336, measured after the rebase.
  'tools.pinned-keys-read.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs a line of tools/build-kosmos-bundle.sh, the Mac bundle build, through /bin/bash by an absolute POSIX path; bundles are built on the release Mac, never on Windows',
  'cli.accounts-5359.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  // kosmos#9605: every test skips on the Windows runner (PR #9631, job 142932276406); the Windows half is #9601.
  'cli.away-hookmiss-9605.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.adopt-link-8724.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do; linking a window is refused on Windows anyway (engine/linkwindow.js)',
  'cli.adopt-link-real-8724.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do, with the POSIX fake-tmux.sh; linking a window is refused on Windows anyway (engine/linkwindow.js)',
  'cli.agent-create-3734.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.agent-newrole-4474.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.agent-teams-11022.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do; the Windows CLI half of kosmos#11022 runs in tools.windows-kosmos-cli-reads-4491.test.js',
  'cli.agent-token-verbs-4491.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.agents-setE-2321.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.asks-11009.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do; the Windows CLI twin is tools.windows-kosmos-cli-asks-11009.test.js',
  'cli.away-8548.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do; the Windows CLI twin is tools.windows-kosmos-cli-away-8548.test.js',
  'cli.claim-6946.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  // kosmos#9937: every test skips on the Windows runner (run 47459532550); the Windows arms are in tools.windows-kosmos-cli-claim-6946.test.js.
  'cli.claimsay-9937.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  // kosmos#10651: every test skips on the Windows runner (run 48461903426); the Windows arms are in tools.windows-kosmos-cli-claim-many-10651.test.js.
  'cli.claim-many-10651.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.community-comment-4373.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do; and it runs install/kosmos through /bin/bash by an absolute POSIX path, which Windows cannot run',
  'cli.community-edit-5574.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.community-endorse-4913.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.community-follow-4774.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.community-maybe-8722.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do; the Windows CLI half is tools.windows-kosmos-cli-community-maybe-8722.test.js',
  'cli.community-post-4289.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.community-read-4373.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.community-vote-4884.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.file-notices-7989.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.gaps-4891.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.heavy-9217.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do; the Windows CLI twin is tools.windows-kosmos-cli-heavy-9217.test.js',
  'cli.inbox-4784.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.marketplace-10403.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.notice-7153.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.post-ambiguous-4653.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.post-check-10149.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang; tools.windows-kosmos-cli-check-10149.test.js covers the Windows CLI',
  'cli.post-inreplyto-3224.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.post-new-3224.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.post-noreply-2908.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.post-setE-2321.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.presents-board-token-1968.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.presents-token.test.js': 'its only win32 branch is skipOnWin32, which skips its one arm: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do (kosmos#8378, group 5)',
  'cli.project-create-3388.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.project-pause-4771.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.project-role-5300.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.react-2255.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.remind-11037.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.reply-file-6726.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.reply-options-10699.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do. The Windows CLI\'s --option is tested in tools.windows-kosmos-cli-reply-file-6726.test.js',
  'cli.reply-pin-11115.test.js': 'it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do, and every test skips by SKIP_POSIX_SHELL; tools.windows-kosmos-cli-reply-pin-11115.test.js covers the Windows CLI\'s reply --pin',   // kosmos#11115
  'cli.reply-quiet-11233.test.js': 'it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do, so its one test skips; tools.windows-kosmos-cli-reply-quiet-11233.test.js covers the Windows CLI\'s quiet-hours sentence',   // kosmos#11233
  'cli.reply-token-3769.test.js': 'its only win32 branch is skipOnWin32, which skips its one arm: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do (kosmos#8378, group 5)',
  'cli.room-busy-8769.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.room-idreject-2702.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.room-pin-11035.test.js': 'its only win32 branch is skipOnWin32, which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do; tools.windows-kosmos-cli-token-only-4491.test.js covers the Windows CLI\'s room pin and unpin',   // kosmos#11035
  'cli.room-reopen-2710.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.roomread-byid-8616.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.roomsince-11209.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',   // kosmos#11209: its Windows twin is tools.windows-kosmos-cli-roomsince-11209.test.js
  'cli.start-own-pgroup-4669.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs kosmos start through /bin/bash, and reads /bin/ps, by an absolute POSIX path, which Windows cannot run',
  'cli.start-reclaim-4679.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.task-2662.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.task-hold-4771.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.task-message-summary-4540.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.token-off-argv-1970.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'cli.tool-failed-6071.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/kosmos (the Mac and Linux CLI, a bash script) directly by its shebang line, which Windows cannot do',
  'engine.dirmode-1763.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the mode checks: it checks POSIX file modes, which Windows does not keep',
  'engine/create.live-gate-1598.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it checks create.js run(), the launchctl and systemctl runner; on Windows installJob starts a Scheduled Task through win32job and never calls run()',
  'engine/remote-mode-6548.test.js': 'its win32 branch skips every arm: it checks POSIX file modes (0600 under three umasks), which Windows does not have; the write it tests keeps 0o600, which Windows reads only as not read-only (#6548).',
  'engine/saveflushed-kill-8718.test.js': 'its only test is skipped on win32: it was written and checked on a Mac only, and nothing has yet run it against saveFlushed on Windows',
  'engine/status.panes-async-6173.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it fakes tmux with a #!/bin/sh script run by its shebang line, which Windows cannot run',
  'engine/store.chmod-retry-7554.test.js': 'its win32 branch skips every arm: it checks POSIX file modes (whether the data root is tightened to 0700 after an EBUSY, EPERM or EACCES chmod), which Windows does not have (#7554)',
  // kosmos#9838: all 3 tests skip on the Windows runner (run for PR #10387, job 146930523785).
  'install.cloud-join-state-9838.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/setup.sh lines through a POSIX shell (its kosmos-cloud-join block: a Kosmos Cloud box is Linux, and the Windows installer has no such block)',
  'install.tmux-pick.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the tmux pick in install/kosmos (the Mac and Linux CLI, a bash script) through /bin/sh by an absolute POSIX path; Kosmos runs no tmux on Windows',
  'install.uninstall-watchdog-2955.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs install/setup.sh, the macOS and Linux installer, through a POSIX shell; setup.sh stops on any other system, and Windows installs and updates from its own package',
  'report-hook-shapeguard-9001.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it is the Mac and Linux report hook (install/kosmos-report-hook.sh), run through /bin/bash by an absolute POSIX path; Windows agents use engine/kosmos-report-hook.js',
  'server.agyusage-6176.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), on the arms where it stands in the agent runner with a shell script named as the real program, which Windows cannot run by name, so the board finds no runner there; the route exists on Windows, so its coverage there is owed on kosmos#9262',
  'server.startcheck-8865.test.js': 'its win32 branch skips both arms: they run install/kosmos (the Mac and Linux CLI, a bash script) against a real board, which Windows cannot do; the Windows verb is checked in the same arm from the same board answer (kosmos#8865)',
  'server.startup.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), on the arms where it removes a folder a running process works in, which Windows refuses (POSIX lets the folder go and the process keeps a deleted working folder); and the arms where it reads the board process working folder with lsof, a Mac and Linux tool',
  'server.stray-removable.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), on the arms where it stands in tmux with a shell script, which Windows cannot run by name, and on Windows the board reads its roster from claude agents --json instead; the route exists on Windows, so its coverage there is owed on kosmos#9262',
  'server.switch-provider-google-xai-3296.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), on the arms where it stands in the agent runner with a shell script named as the real program, which Windows cannot run by name, so the board finds no runner there; the route exists on Windows, so its coverage there is owed on kosmos#9262',
  'server.task-wake-8669.test.js': 'its win32 branches skip, by skipOnWin32 (kosmos#8378), the arms where it stands in gh with a shell script, which Windows cannot run by name, so the board answers that the GitHub tool (gh) is not on this computer; what it covers exists on Windows, so its coverage there is owed on kosmos#9262',
  'supervisor.adopt-grok-3953.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path, with a #!/bin/bash fake tmux run by its shebang line; a Windows agent runs under its own per-turn supervisor, with no tmux',
  'supervisor.adopt-linked-8724.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path, with a #!/bin/bash fake tmux run by its shebang line; a Windows agent runs under its own per-turn supervisor, with no tmux',
  'supervisor.adopt-runner-linked-8724.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path, with a #!/bin/bash fake tmux run by its shebang line; a Windows agent runs under its own per-turn supervisor, with no tmux',
  'supervisor.agent-token-argv-4497.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path, with a #!/bin/bash fake tmux run by its shebang line; a Windows agent runs under its own per-turn supervisor, with no tmux',
  'supervisor.agyseed-4417.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path, which Windows cannot run',
  'supervisor.codexhook-5812.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path, with a #!/bin/bash fake tmux run by its shebang line; a Windows agent runs under its own per-turn supervisor, with no tmux',
  // kosmos#10819: all 3 tests skip on the Windows runner (windows shard 4 on PR #11141, job 152201391951).
  'supervisor.exacttarget-10819.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips every test: it runs a real tmux through /bin/bash, on a private socket; Kosmos runs no tmux on Windows',
  'supervisor.gemini-include-dirs-5812.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path, with a #!/bin/bash fake tmux run by its shebang line; a Windows agent runs under its own per-turn supervisor, with no tmux',
  'supervisor.grokhook-7976.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path, with a #!/bin/bash fake tmux run by its shebang line; a Windows agent runs under its own per-turn supervisor, with no tmux',
  'supervisor.grokplugins-9897.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path, with a #!/bin/bash fake tmux run by its shebang line; a Windows agent runs under its own per-turn supervisor, with no tmux',
  'supervisor.macrestart-8988.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the supervisor (bin/agent-supervisor.sh) and a real tmux through /bin/bash',
  'supervisor.muse-launch-3939.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path, with a #!/bin/bash fake tmux run by its shebang line; a Windows agent runs under its own per-turn supervisor, with no tmux',
  'supervisor.qwen-endpoint-5977.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the Mac and Linux supervisor (bin/agent-supervisor.sh) through /bin/bash by an absolute POSIX path, with a #!/bin/bash fake tmux run by its shebang line; a Windows agent runs under its own per-turn supervisor, with no tmux',
  'supervisor.retire-token-4530.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs the supervisor (bin/agent-supervisor.sh) and its fake runners through /bin/bash by an absolute POSIX path, which Windows cannot run',
  'tools.prove-it-fails-restore-7619.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), which skips the arms that need it: it runs tools/prove-it-fails.sh through /bin/bash, and reads /bin/ps, by an absolute POSIX path, which Windows cannot run',
  'tools.run-tests-stubsweep-8890.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), on every arm: it stops a hung file or the runner itself with POSIX signals to a process group (a perl setpgrp parent, kill to the group, pgrep), which Windows does not have; whether the watchdog works there is owed on kosmos#9278',
  'tools.run-tests-term-9159.test.js': 'its only win32 branch is skipOnWin32 (kosmos#8378), on every arm, where it sends SIGTERM to tools/run-tests.sh and its process group and checks what is left running, which needs POSIX signals and process groups; whether that works on Windows is owed on kosmos#9278',
};

// A failing file listed here does not fail the job, as long as exactly the named tests fail
// in it. Every entry names the card that owns it. Names are as node's spec reporter prints them;
// a failing SUBTEST also marks its parent failing, so list the parent's name as well.
const KNOWN_RED = {
  // (#5645 emptied it once: the 8 native-installer probes (#4266) failed on runners whose TEMP is an 8.3 short path; the
  // installer test now builds its scratch paths in long form.)
  // kosmos#9343: found by #9286's probe (run 46194298475); every other test in these files passes on Windows. The
  // projects.test.js and reporthook.test.js reds it found were fixed by #9336 (probe 2, run 46197221166), and the
  // accountcarry-8048 one by #9342 (#9273; probe 4, run 46201262704). The last two were closed by #9343 itself:
  // status.test.js's #2955 arm (the home folder now becomes ~ with either separator) runs and passes, and
  // ios.store-shots-proxy-6262's sibling arm expects the leak guard's refusal where temp is inside the home folder.
};

// Tests whose result on the runner depends on the runner's own network or timing: they may pass
// or fail, and neither is judged. Each names its card. Keep this short; a test here is not run
// in any sense that counts.
const FLAKY = {
  // Empty since #4278 made win32handoff's hand-off arm deterministic (a simulated late refusal).
};

const PER_TEST_TIMEOUT_MS = 60000;
// A file's whole run. The slowest file measured on the runner, win32apply, took 413s to 481s
// over five runs; a file past half of this is named in the log, so drift shows before it is a red.
const PER_FILE_TIMEOUT_MS = 1200000;
// No file STARTS after this much of the run has gone; the rest are reported as not run (a red).
// The workflow's timeout-minutes is set above this plus one file's cap, so the job always
// finishes with a verdict instead of being cancelled mid-file.
const START_BUDGET_MS = 33 * 60000;

/* kosmos#9286: the selection is run in SHARDS, one Windows job each (the workflow's matrix), because one job reached
   29 of its 33 minutes with 373 files and #8378 roughly doubled the files that run there. WINDOWS_TESTS_SHARD is
   "k/n" (shard k of n, from 1): this job runs its part of a split by time (shardFiles, kosmos#9562), and the n shards
   together run every selected file exactly once. Unset runs them all (your own Windows computer). Anything
   else is refused, so a typo in the workflow cannot quietly run nothing or everything. */
function parseShard(spec) {
  if (spec === undefined || spec === '') return null;
  const m = String(spec).match(/^([1-9]\d*)\/([1-9]\d*)$/);
  if (!m || Number(m[1]) > Number(m[2])) return { error: `WINDOWS_TESTS_SHARD is "${spec}"; it must be k/n with 1 <= k <= n` };
  return { k: Number(m[1]), n: Number(m[2]) };
}
/* kosmos#9562: the shards are split by TIME, not by name. Every n-th name put engine/win32apply and engine/remote
   (about 11 minutes together) in one shard every run, so one job took 25 to 28 file-minutes while the other three
   took 7 to 13, and the required check waits for the slowest. tools/windows-test-times.json holds each file's
   seconds on the runner (rebuilt by tools/windows-test-times.js); the longest file goes first, each into the shard
   with the least time so far (fewest files on a tie, since half the files read 0 s), lowest shard number on a full tie.
   Every shard computes the same whole split from the same selection and table, so the n shards still run every file
   exactly once (engine/windows-tests-1777.test.js). A file the table does not know still runs: it is placed after
   the known ones, at the table's mean time, on the lightest shard, and the run names it (untimed below). So a stale
   table costs minutes, never a file. */
const TIMES_FILE = path.join(__dirname, 'windows-test-times.json');
function loadTimes(file = TIMES_FILE) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).seconds || {}; } catch { return {}; }
}
const TIMES = loadTimes();
function untimed(files, times = TIMES) {
  return files.filter((f) => !Object.prototype.hasOwnProperty.call(times, f));
}
function shardFiles(files, shard, times = TIMES) {
  if (!shard) return files;
  const has = (f) => Object.prototype.hasOwnProperty.call(times, f);
  const secs = (f) => Math.max(0, Number(times[f]) || 0);   // a bad or negative entry counts as 0, the same in every job
  const vals = files.filter(has).map(secs);
  const guess = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  const cost = files.map((f) => (has(f) ? secs(f) : guess));
  // Positions, not names, so even a repeated name is run once per time it is listed, as the old split did.
  const byName = (i, j) => (files[i] < files[j] ? -1 : files[i] > files[j] ? 1 : i - j);
  const idx = files.map((_, i) => i);
  const order = [
    ...idx.filter((i) => has(files[i])).sort((i, j) => cost[j] - cost[i] || byName(i, j)),
    ...idx.filter((i) => !has(files[i])).sort(byName),
  ];
  const load = Array.from({ length: shard.n }, () => ({ s: 0, count: 0 }));
  const mine = new Set();
  for (const i of order) {
    let best = 0;
    for (let b = 1; b < shard.n; b += 1) {
      if (load[b].s < load[best].s || (load[b].s === load[best].s && load[b].count < load[best].count)) best = b;
    }
    load[best].s += cost[i];
    load[best].count += 1;
    if (best === shard.k - 1) mine.add(i);
  }
  return files.filter((_, i) => mine.has(i));   // in the selection's own order
}
/* The judge's lists, cut to the files this shard runs: a KNOWN_RED entry for a file another shard runs is that
   shard's to judge, and would otherwise read here as "not run", a stale entry. So judge's "not run" arm is not reached
   from main(); a KNOWN_RED entry for a file nothing selects is caught on the Mac instead, by
   engine/windows-tests-1777.test.js ("every KNOWN_RED entry names a selected file"). */
function forFiles(table, files) {
  const keep = new Set(files);
  return Object.fromEntries(Object.entries(table).filter(([f]) => keep.has(f)));
}

/* kosmos#9286: what in a test file's text says it speaks about Windows, so it is run there unless HOST_BRANCH_EXCLUDED
   says why not. Two kinds. A HOST BRANCH: comparing process.platform with 'win32', testing for the flag Windows lacks
   (O_NOFOLLOW is undefined there; #1761), or calling skipOnWin32 (test-support/skip-on-win32.js, #8378), whose
   Windows arm skips. A WINDOWS FIXTURE: the shared helpers #8378 built so a test can run there, the in-process fake
   tmux (faketmux-win), the stand-in Task Scheduler (jobfixture), runner stubs Windows counts as runnable (runnerstub)
   and the sandbox made outside the home (tmpscope-outside-home); a file that uses one was made to run on Windows even
   when no win32 branch is left in it. Before #9286 a file with either was only REQUIRED to be listed somewhere, and
   about 450 sat in the exclusion list or in no list at all after #8378 made them pass there. Other indirect signals
   (a hardcoded POSIX path, path.sep, skipOnWin32 imported under another name) are not read; ALSO names those. */
const HOST_BRANCH = /process\.platform\s*[!=]==?\s*['"]win32['"]|['"]win32['"]\s*[!=]==?\s*process\.platform|O_NOFOLLOW\s*[!=]==?\s*undefined|\bskipOnWin32\(/;
// Both spellings of the path: a require string ('../test-support/jobfixture') and path.join parts ('test-support', 'faketmux-win').
const WINDOWS_FIXTURE = /test-support(?:\/|['"],\s*['"])(faketmux-win|jobfixture|runnerstub|tmpscope-outside-home)(?![\w-])/;
function speaksWindows(text) { return HOST_BRANCH.test(text) || WINDOWS_FIXTURE.test(text); }

/* read(relPath) gives a file's text, so a file is selected by what it says (above). Without it only the names count,
   which is what the name rule's own tests use. */
function selectFiles(engineNames, rootNames = [], read = null) {
  const isTest = (n) => n.endsWith('.test.js');
  const bySignal = (rel) => !!read && !HOST_BRANCH_EXCLUDED[rel] && speaksWindows(read(rel));
  const engine = engineNames.filter((n) => isTest(n)
    && (n.includes('win32') || ALSO.includes(n) || bySignal('engine/' + n))).map((n) => 'engine/' + n);
  // At the root, the Windows-side tools' tests are named tools.win-* / tools.windows-* (the
  // `kosmos` command a Windows agent runs, the native installer and launcher, the shims).
  const root = rootNames.filter((n) => isTest(n)
    && (n.includes('win32') || /^tools\.win(dows)?-/.test(n) || ALSO_ROOT.includes(n) || bySignal(n)));
  return [...engine, ...root].sort();
}
/* The real tree's selection, as main() runs it. */
function selectTree(root) {
  return selectFiles(fs.readdirSync(path.join(root, 'engine')), fs.readdirSync(root),
    (rel) => fs.readFileSync(path.join(root, rel), 'utf8'));
}

// The failing test names in a run's spec-reporter output: "✖ <name> (<n>ms)" lines, minus the
// file-level line node prints for the file itself (its path, with either separator). Only that
// exact line is dropped, so a real test whose title ends in ".test.js" still counts.
function failingTests(output, file = '') {
  const self = file.replace(/\\/g, '/');
  const names = new Set();
  for (const line of String(output).split('\n')) {
    const m = line.match(/^\s*✖ (.+) \([\d.]+m?s\)\s*$/);
    if (m && !(self && m[1].replace(/\\/g, '/') === self)) names.add(m[1]);
  }
  return [...names];
}

// results: [{ file, ok, failing: [names], killed, notRun, error, tests, skipped }].
// Returns { failed: [{ file, why }], stale: [...], known: [...], ranHere: [{ file, ran }] }.
/* kosmos#8368: `ciRules` says whether to judge as the CI runner does (onCi below, the same CI rule as the scheduler guard). An ALL_SKIP_OK file skips there because the runner has
   no Codex or Antigravity; on a Windows computer that has them, its tests run and pass, which is the point of having
   them, not a stale entry. So "its tests run now" is stale only on CI, where it still catches an entry no longer needed.
   Default true: every existing caller keeps the CI rule. */
function judge(results, knownRed = KNOWN_RED, allSkipOk = ALL_SKIP_OK, flaky = FLAKY, { ciRules = true } = {}) {
  const failed = []; const stale = []; const known = []; const ranHere = [];
  for (const raw of results) {
    // A FLAKY test's failure is dropped before judging; a file failing only those counts as a pass.
    const skipNames = (flaky[raw.file] && flaky[raw.file].tests) || [];
    const kept = (raw.failing || []).filter((n) => !skipNames.includes(n));
    const onlyFlaky = !raw.ok && !raw.killed && !raw.error && !raw.notRun && (raw.failing || []).length > 0 && kept.length === 0;
    const r = onlyFlaky ? { ...raw, ok: true, failing: [] } : { ...raw, failing: kept };
    const entry = knownRed[r.file];
    if (r.notRun) { failed.push({ file: r.file, why: 'not run: the start budget ran out' }); continue; }
    // A pass whose test count cannot be read would disarm the all-skipped rule for it, silently.
    if (raw.ok && (r.tests === null || r.tests === undefined)) { failed.push({ file: r.file, why: 'passed, but its test count could not be read (reporter output changed?)' }); continue; }
    if (r.ok && r.tests > 0 && r.skipped === r.tests && !allSkipOk[r.file]) {
      failed.push({ file: r.file, why: `every one of its ${r.tests} tests skipped on Windows; list it in ALL_SKIP_OK with why, or let its arms run` });
      continue;
    }
    if (r.ok) { if (entry) stale.push({ file: r.file, card: entry.card, why: 'it PASSES now' }); continue; }
    if (entry && r.error) { failed.push({ file: r.file, why: `could not run (${r.error}), which ${entry.card} does not cover` }); continue; }
    if (!entry) { failed.push({ file: r.file, why: r.killed ? 'killed (a hang or the file cap)' : r.error ? `could not run (${r.error})` : 'failed' }); continue; }
    if (r.killed) { failed.push({ file: r.file, why: `killed (a hang or the file cap), which ${entry.card} does not cover` }); continue; }
    const unexpected = (r.failing || []).filter((n) => !entry.tests.includes(n));
    if (unexpected.length || !(r.failing || []).length) {
      failed.push({ file: r.file, why: unexpected.length
        ? `failing beyond ${entry.card}: ${unexpected.join(' | ')}`
        : `failed with no failing test named, which ${entry.card} does not cover` });
      continue;
    }
    const nowPass = entry.tests.filter((n) => !r.failing.includes(n));
    if (nowPass.length) stale.push({ file: r.file, card: entry.card, why: `these pass now: ${nowPass.join(' | ')}` });
    known.push({ file: r.file, card: entry.card });
  }
  const seen = new Set(results.map((r) => r.file));
  for (const [file, entry] of Object.entries(knownRed)) {
    if (!seen.has(file)) stale.push({ file, card: entry.card, why: 'not run' });
  }
  for (const [file] of Object.entries(allSkipOk)) {
    const r = results.find((x) => x.file === file);
    if (r && r.ok && r.tests > 0 && r.skipped < r.tests) {
      if (ciRules) stale.push({ file, card: 'ALL_SKIP_OK', why: 'its tests run now' });
      else ranHere.push({ file, ran: r.tests - r.skipped });
    }
  }
  return { failed, stale, known, ranHere };
}

// A stale entry fails main's run always. On a PR it fails only when the PR touches that test
// file or this script, so a fix landing on main does not turn every other open PR red; main's
// own run then names the entry to drop. changed === null means "not a PR, or the diff could not
// be read": strict.
function staleBlocks(entry, changed) {
  if (changed === null) return true;
  return changed.includes(entry.file) || changed.includes('tools/windows-tests.js');
}

function changedFiles(root) {
  const base = process.env.WINDOWS_TESTS_PR_BASE;
  if (!base) return null;
  // --no-renames (kosmos#9889): the job is a partial clone, and rename detection compares file CONTENTS, which fetches
  // the base's copies. Without it a rename is its old name gone and its new name added: both are listed.
  const r = cp.spawnSync('git', ['diff', '--name-only', '--no-renames', base, 'HEAD'], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) return null;
  return r.stdout.split('\n').map((l) => l.trim()).filter(Boolean);
}

// Why a file failed, as node's spec reporter says it: the "failing tests:" section it prints at the
// end, one entry per failing test (each starts "test at <file>:<line>"), minus stack frames. Before
// #4301 only lines containing "Error" were kept, so a test that ran out of its own timeout ("test timed
// out after 30000ms") showed its name and nothing else. Each entry is capped on its own and says what
// it left out, so one long assertion diff cannot hide the next test's reason; entries for tests the
// caller did not expect to fail come first. A crash before that section falls back to the output's tail.
const DETAIL_LINES_PER_TEST = 15;
const DETAIL_TESTS = 10;
// A file that crashed before node printed its failing-tests section: this much of its output's tail.
const CRASH_TAIL_LINES = 60;
// A stack frame: "at" then a location in parentheses or at the end, including the unlocated
// (<anonymous>), (native) and (index N) shapes node prints for built-ins and Promise.all.
// The last frame before an error's properties ends in " {", so that is allowed too.
const STACK_FRAME = /^\s+at .*(\(.*:\d+:\d+\)|:\d+:\d+|\((?:native|<anonymous>|index \d+)\)|\(node:[^)]*\))( \{)?$/;
function failureDetail(output, expected = []) {
  const lines = String(output).replace(/\r/g, '').split('\n');
  const at = lines.findIndex((l) => /^\s*✖ failing tests:\s*$/.test(l));
  const keep = (l) => l.trim() && !STACK_FRAME.test(l);
  if (at < 0) return lines.slice(-CRASH_TAIL_LINES).filter(keep).map((l) => l.trimEnd());
  // An entry starts at its "test at" line. Anything before the first one (normally a blank line) opens
  // an entry only if it has something to keep, so it cannot take a slot as an empty entry.
  const entries = [];
  for (const l of lines.slice(at + 1)) {
    if (/^\s*test at /.test(l)) entries.push([]);
    if (!keep(l)) continue;
    if (!entries.length) entries.push([]);
    entries[entries.length - 1].push(l.trimEnd());
  }
  const named = (e) => { const m = e.find((l) => /^\s*✖ /.test(l)); return m ? m.replace(/^\s*✖ /, '').replace(/ \([\d.]+m?s\)$/, '') : ''; };
  const ordered = [...entries.filter((e) => !expected.includes(named(e))), ...entries.filter((e) => expected.includes(named(e)))];
  const out = [];
  for (const e of ordered.slice(0, DETAIL_TESTS)) {
    out.push(...e.slice(0, DETAIL_LINES_PER_TEST));
    if (e.length > DETAIL_LINES_PER_TEST) out.push(`  ... ${e.length - DETAIL_LINES_PER_TEST} more line(s) of this test's detail not shown`);
  }
  if (ordered.length > DETAIL_TESTS) out.push(`... ${ordered.length - DETAIL_TESTS} more failing test(s) not shown; run the file alone for all of it`);
  return out;
}

/* #7247: the environment each test file runs with. On a Windows computer that is not CI, NODE_OPTIONS gains
   `--require tools/no-schtasks-preload.cjs`, so the file, and every process it starts that keeps NODE_OPTIONS, is
   kept off the live Task Scheduler, where one test that reaches it could end the board's own task. CI's runner is throwaway and its real
   scheduler is part of what this job measures, so it is left as it was; KOSMOS_TESTS_REAL_SCHTASKS=1 asks for the
   real scheduler on a Windows computer too. tools/run-tests.sh reads this same rule (it runs childEnv), so the two
   runners cannot disagree. */
const PRELOAD = path.join(__dirname, 'no-schtasks-preload.cjs');
/* CI as the runners set it (CI=true on GitHub). CI=false or CI=0, which some shells export, is not CI. */
function onCi(env) { return !!env.CI && !/^(false|0)$/i.test(String(env.CI)); }
function guardsScheduler(env = process.env, platform = process.platform) {
  return platform === 'win32' && !onCi(env) && env.KOSMOS_TESTS_REAL_SCHTASKS !== '1';
}
function childEnv(env = process.env, platform = process.platform) {
  if (!guardsScheduler(env, platform)) return env;
  /* Quoted, as the checkout's path may hold a space, and with forward slashes: NODE_OPTIONS reads a backslash inside
     quotes as an escape, so C:\Users\... fails to load (measured on the Windows box), while C:/Users/... loads. */
  const require_ = `--require "${PRELOAD.replace(/\\/g, '/')}"`;
  const prior = env.NODE_OPTIONS || '';
  /* Not added twice; a different copy of a preload already there (an older one kept outside the repo) does not count,
     so this checkout's own is always loaded. Matched by its exact spelling on purpose: a second load of the same
     preload only wraps wrappers that already refuse the same calls, so a missed match costs nothing. */
  return { ...env, NODE_OPTIONS: prior.includes(require_) ? prior : (prior ? prior + ' ' : '') + require_ };
}
/* The one line a run prints about the scheduler on a Windows computer, guarded or not. */
function schedulerLine(env = process.env, platform = process.platform) {
  if (platform !== 'win32') return null;
  if (guardsScheduler(env, platform)) return 'schtasks calls are refused in every test (#7247); KOSMOS_TESTS_REAL_SCHTASKS=1 allows the real scheduler';
  return 'schtasks calls reach this computer\'s REAL Task Scheduler (' + (onCi(env) ? 'CI is set' : 'KOSMOS_TESTS_REAL_SCHTASKS=1') + ', #7247)';
}

function count(output, label) {
  const m = String(output).match(new RegExp('^ℹ ' + label + ' (\\d+)$', 'm'));
  return m ? Number(m[1]) : null;
}

/* kosmos#9411: why this run must not start, or null. It takes no arguments (WINDOWS_TESTS_SHARD is its only input), and
   off Windows it runs only when WINDOWS_TESTS_HERE=1 asks: it is the Windows CI job's runner, it takes no turn in a
   Mac's test queue, and two agents meaning only to read its usage each started its whole list on a shared Mac beside
   queued validations (11-29). Pure: main() asks it with the real argv, env and platform. */
const USAGE = 'usage: node tools/windows-tests.js (no arguments). It runs the Windows test files one after another for the '
  + 'Windows CI job; WINDOWS_TESTS_SHARD=k/n runs one shard.';
function refusal(argv, env, platform) {
  if (Array.isArray(argv) && argv.length) return { code: 2, text: USAGE + ' It takes no arguments, so nothing was run.' };
  if (platform !== 'win32' && !(env && env.WINDOWS_TESTS_HERE === '1')) {
    return { code: 2, text: 'windows-tests: refusing to run the whole Windows file list on ' + platform + '. It takes no turn in '
      + 'this computer\'s test queue, so it would run beside other agents\' validations. To run it here on purpose, take a queue '
      + 'turn: WINDOWS_TESTS_HERE=1 tools/queued-heavy.sh "windows-tests" node tools/windows-tests.js. ' + USAGE };
  }
  return null;
}

function main() {
  const stop = refusal(process.argv.slice(2), process.env, process.platform);
  if (stop) { console.log(stop.text); return stop.code; }
  const root = path.join(__dirname, '..');
  const shard = parseShard(process.env.WINDOWS_TESTS_SHARD);
  if (shard && shard.error) { console.log('windows-tests: ' + shard.error + '; refusing to run'); return 1; }
  const selected = selectTree(root);
  const files = shardFiles(selected, shard);
  console.log(`windows-tests: ${files.length} files${shard ? ` (shard ${shard.k} of ${shard.n}; ${selected.length} selected in all)` : ''}, node ${process.version}, ${process.platform}`);
  // kosmos#9562: a file the time table does not know still runs here; name it, so the table gets rebuilt.
  const notTimed = shard ? untimed(files) : [];
  if (notTimed.length) console.log(`windows-tests: ${notTimed.length} file(s) not in tools/windows-test-times.json, placed by a guess at the table's mean time (rebuild it with tools/windows-test-times.js): ${notTimed.join(' ')}`);
  const knownRed = forFiles(KNOWN_RED, files); const allSkipOk = forFiles(ALL_SKIP_OK, files); const flaky = forFiles(FLAKY, files);
  /* relay#928: a sandboxed test board on Windows checks the board token unless this says otherwise (engine/boardauth.js
     tokenEnforced); the tests' boards are throwaway and call themselves without one. */
  if (!process.env.AGENT_WORKFORCE_BOARD_TOKEN_OFF_FOR_TESTS) process.env.AGENT_WORKFORCE_BOARD_TOKEN_OFF_FOR_TESTS = '1';   // a value already set wins (=0 runs with the check on)
  /* #5080: Windows reads the person's language from the registry as a sure read, so a run on a person's own Windows
     computer pins English as every other runner does (run-tests.sh, windows-rest.js, windows.yml); a value already set wins. */
  if (!process.env.AGENT_WORKFORCE_PERSON_LOCALE) process.env.AGENT_WORKFORCE_PERSON_LOCALE = 'en';
  const env = childEnv();
  const line = schedulerLine();
  if (line) console.log('windows-tests: ' + line);
  // A selection that finds nothing would pass having run nothing.
  if (files.length === 0) { console.log('windows-tests: no test files selected; refusing to report green'); return 1; }
  const began = Date.now();
  const results = [];
  for (const file of files) {
    if (Date.now() - began > START_BUDGET_MS) { console.log(`NOT RUN ${file}`); results.push({ file, ok: false, notRun: true }); continue; }
    const started = Date.now();
    // On a timeout spawnSync kills this `node --test` process only; the child it runs the file in
    // can outlive it on Windows. A hang is rare enough that the next files sharing the runner with
    // an orphan is accepted, and the hang itself is still reported red.
    const run = cp.spawnSync(process.execPath, ['--test', `--test-timeout=${PER_TEST_TIMEOUT_MS}`, file], {
      cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: PER_FILE_TIMEOUT_MS, encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    const output = `${run.stdout || ''}\n${run.stderr || ''}`;
    const ok = run.status === 0;
    // status is null for a kill (timeout or signal) and also for a spawn error or maxBuffer
    // overflow, which carry run.error; only the first is a hang.
    const killed = run.status === null && !(run.error && run.error.code !== 'ETIMEDOUT');
    const ms = Date.now() - started;
    const why = run.error ? ` (${run.error.code || run.error.message})`
      : run.signal ? ` (killed by ${run.signal})` : ok ? '' : ` (exit ${run.status})`;
    const tests = count(output.replace(/\r/g, ''), 'tests'); const skipped = count(output.replace(/\r/g, ''), 'skipped');
    const counts = tests === null ? '' : ` [${tests} tests, ${skipped || 0} skipped]`;
    const slow = ms > PER_FILE_TIMEOUT_MS / 2 ? ' SLOW: over half the file cap' : '';
    console.log(`${ok ? 'PASS' : 'FAIL'} ${Math.round(ms / 1000)}s ${file}${why}${counts}${slow}`);
    // A line a test prints as "MEASURED: ..." reaches this log even on a pass: some facts only this job can see.
    for (const l of output.split(/\r?\n/)) if (/^\s*(# )?MEASURED: /.test(l)) console.log('    ' + l.trim());
    const failing = ok ? [] : failingTests(output, file);
    if (!ok) {
      // Every failing name (a KNOWN_RED entry is copied from these), then why (#4301).
      for (const n of failing) console.log('    ✖ ' + n);
      const expected = [...((knownRed[file] && knownRed[file].tests) || []), ...((flaky[file] && flaky[file].tests) || [])];
      // node's reporter writes the failing-tests section to stdout; reading stdout alone keeps a file's
      // own stderr out of the last entry. A file with no section there (a crash) shows both streams' tail.
      const hasSection = /^\s*✖ failing tests:\s*$/m.test(String(run.stdout || '').replace(/\r/g, ''));
      for (const l of failureDetail(hasSection ? run.stdout : output, expected)) console.log('    ' + l);
    }
    results.push({ file, ok, failing, killed, tests, skipped: skipped || 0,
      error: !killed && run.error ? (run.error.code || run.error.message) : undefined });
  }
  const { failed, stale, known, ranHere } = judge(results, knownRed, allSkipOk, flaky, { ciRules: onCi(process.env) });
  for (const k of known) console.log(`known red ${k.file} (${k.card})`);
  for (const h of ranHere) console.log(`ran here ${h.file}: ${h.ran} of its tests ran on this computer (they skip on the CI runner, which lacks what they need)`);
  for (const f of failed) console.log(`NEW RED ${f.file}: ${f.why}. Fix it, or list it in KNOWN_RED in tools/windows-tests.js with its card`);
  const changed = changedFiles(root);
  let blocking = 0;
  for (const st of stale) {
    const blocks = staleBlocks(st, changed);
    if (blocks) blocking += 1;
    console.log(`STALE ${st.file} (${st.card}): ${st.why}; update ${st.card === 'ALL_SKIP_OK' ? 'ALL_SKIP_OK' : 'KNOWN_RED'}`
      + (blocks ? '' : ' (not this PR\'s change, so not failing it; main\'s run will)'));
  }
  const pass = results.filter((r) => r.ok).length;
  console.log(`windows-tests: ${pass} passed, ${results.length - pass} failed (${known.length} known red), ${failed.length} new red, ${stale.length} stale (${blocking} blocking)`);
  return failed.length || blocking ? 1 : 0;
}

module.exports = { refusal, USAGE, HOST_BRANCH, WINDOWS_FIXTURE, speaksWindows, selectTree, parseShard, shardFiles, untimed, loadTimes, forFiles, childEnv, onCi, guardsScheduler, schedulerLine, PRELOAD, selectFiles, failingTests, failureDetail, judge, staleBlocks, FLAKY, ALSO, ALSO_ROOT, HOST_BRANCH_EXCLUDED, ALL_SKIP_OK, KNOWN_RED, PER_FILE_TIMEOUT_MS, START_BUDGET_MS };

if (require.main === module) process.exitCode = main();
