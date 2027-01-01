/**
 * Engine complete, tested, unreachable — detectable (#265).
 *
 * Angel's diagnosis: the engine is written first and carefully, and the screen
 * is a separate act nobody re-checks was performed. Four features shipped that
 * way (assignPart, restart, commitments, owesReply): tests green, engine
 * documented, no person able to reach any of it — and one of them the product
 * actively DENIED having.
 *
 * The signature is greppable: an exported engine name that its own tests
 * exercise and NOTHING else references. This test computes that list and
 * fails on any name not explicitly excused below, so the fifth instance is
 * caught the week it is written rather than found by a person.
 */
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

/* Test seams and re-exports, excused BY NAME WITH A REASON. An entry here is
   a claim someone can check; do not add names to quiet the test without one. */
const EXCUSED = {
  readHeader: 'engine/backuppooltable.js (kosmos#10544 poolup slice a2): the chunk pool\'s name table file, landed and tested on its own (engine/backuppooltable-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the backup run reads and writes it in slice d of .claude/plans/poolup-10544.md.',
  startTable: 'engine/backuppooltable.js (kosmos#10544 poolup slice a2): the chunk pool\'s name table file, landed and tested on its own (engine/backuppooltable-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the backup run reads and writes it in slice d of .claude/plans/poolup-10544.md.',
  loadTable: 'engine/backuppooltable.js (kosmos#10544 poolup slice a2): the chunk pool\'s name table file, landed and tested on its own (engine/backuppooltable-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the backup run reads and writes it in slice d of .claude/plans/poolup-10544.md.',
  sealCapFor: 'engine/backuppooltable.js (kosmos#10544 poolup slice a3): the seal cap (four times indexCapFor) the HEAD pass compares counts() with, landed and tested on its own (engine/backuppoolcap-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the backup run uses it in slice d of .claude/plans/poolup-10544.md.',
  askPoolGrant: 'engine/backupupload.js (kosmos#10544 poolup slice b1): a pool-only chunk grant, checked name by name, landed and tested on its own (engine/backupupload-pool-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the walk uses it in slice c of .claude/plans/poolup-10544.md.',
  putPool: 'engine/backupupload.js (kosmos#10544 poolup slice b1): a pool PUT, whose 412 is never read as stored, landed and tested on its own (engine/backupupload-pool-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the walk uses it in slice c of .claude/plans/poolup-10544.md.',
  askPoolHead: 'engine/backupupload.js (kosmos#10544 poolup slice b1): the pool-head route (kosmos-relay#1177), checked by key, landed and tested on its own (engine/backupupload-pool-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the walk uses it in slice c of .claude/plans/poolup-10544.md.',
  headPool: 'engine/backupupload.js (kosmos#10544 poolup slice b1): one HEAD of a pool object, landed and tested on its own (engine/backupupload-pool-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the walk uses it in slice c of .claude/plans/poolup-10544.md.',
  headProves: 'engine/backupupload.js (kosmos#10544 poolup slice b1): the seal a HEAD proves, by ETag and length, landed and tested on its own (engine/backupupload-pool-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the walk uses it in slice c of .claude/plans/poolup-10544.md.',
  storedMatches: 'engine/backupupload.js (kosmos#10544 poolup slice b1): the circuit breaker on the ETag of a stored pool PUT, landed and tested on its own (engine/backupupload-pool-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the walk uses it in slice c of .claude/plans/poolup-10544.md.',
  askExtend: 'engine/backupupload.js (kosmos#10544 poolup slice b2): the /extend request, its answer checked by key with plan section 4\'s retention checks, landed and tested on its own (engine/backupupload-extend-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the extend pass and the walk use it in slice c of .claude/plans/poolup-10544.md.',
  poolListsUsedUp: 'engine/backupupload.js (kosmos#10544 poolup slice b3): tells a manifest grant\'s pool-lists 429 from a manifests or bytes 429, tested on its own (engine/backupupload-manifestpool-10544.test.js). Excused although the orphan search passes it: backupstate.js has a period-mark FIELD of the same name, not a caller (review b3 r1). Deliberately NOT wired yet: the walk reads it in slice c of .claude/plans/poolup-10544.md.',
  poolBatchesOf: 'engine/backupupload.js (kosmos#10544 poolup slice b3): splits a manifest\'s pool names into /manifest-pool batches of at most 900, tested on its own (engine/backupupload-manifestpool-10544.test.js). Deliberately NOT wired yet: the walk sends the list in slice c of .claude/plans/poolup-10544.md.',
  storeBatch: 'engine/backuppoolwalk.js (kosmos#10544 poolup slice c2a): one batch of the walk\'s pool names, tested on its own (engine/backuppoolwalk-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: slice c2c (.claude/plans/poolwire-10544.md, which split c2 into c2b and c2c) calls it from backupsnapshot\'s walk.',
  predictFiles: 'engine/backuppoolpredict.js (kosmos#10544 poolup slice c2b): what an unchanged file will cost, read from the name table\'s stat entries, tested on its own (engine/backuppoolpredict-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: slice c2c of .claude/plans/poolwire-10544.md calls it from the run\'s gate.',
  extendPass: 'engine/backuppoolextend.js (kosmos#10544 poolup slice c1): the extend pass, tested on its own (engine/backuppoolextend-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the walk runs it in slice c2 of .claude/plans/poolup-10544.md.',
  askManifestPool: 'engine/backupupload.js (kosmos#10544 poolup slice b3): one /manifest-pool batch of a manifest\'s pool names, its answer checked against the declared count, landed and tested on its own (engine/backupupload-manifestpool-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the walk sends the list in slice c of .claude/plans/poolup-10544.md.',
  putRetention: 'engine/backupupload.js (kosmos#10544 poolup slice b2): one lock extension (PutObjectRetention), classified, landed and tested on its own (engine/backupupload-extend-10544.test.js) behind KOSMOS_BACKUP_POOL, which is off. Deliberately NOT wired yet: the extend pass and the walk use it in slice c of .claude/plans/poolup-10544.md.',
  _setRelayWaitMaxForTests: 'test seam (kosmos#11914): engine/messages.js waits up to RELAY_WAIT_MAX_MS (8 s) for a relay being typed before refusing the next; engine/relayfold-11910.test.js shortens it so the wait-limit arms finish in under a second, and lengthens it for the control that shows the limit is what ends the wait.',
  setForgettingForTests: 'test seam (kosmos#11775): engine/remote.js keeps, in memory, that a Forget is under way; engine/remote-standingemail-11775.test.js sets it during a standing read to show the email is not saved then, without running a Forget against the test tunnel.',
  fetchStanding: 'string form (kosmos#11775): engine/mac-standing.js fetchStanding is fetchStandingAnswer().standing (the refresh in engine/remote.js reads fetchStandingAnswer); no production code calls it; engine/mac-standing.test.js and engine/remote-unreadable-4308.test.js drive the signed read through it.',
  setWindowWait: 'test seam (kosmos#10812): engine/remove.js waits seconds before it ends what a closed window left running; engine/windowleft-10812.test.js stands in for the wait, so it takes none',
  windowLeftDone: 'test seam (kosmos#10812): engine/remove.js ends what a closed window left running after the stop has answered; engine/windowleft-10812.test.js waits on that work through this, to read what was ended',
  _bareForTest: 'test seam (kosmos#10451): engine/clipath.js asks a login shell in the background whether the bare kosmos runs the same file, and caches the answer; engine/clipath-bare-10451.test.js answers in its place and clears the cache, so no real shell starts',
  autoCompactSeenForTests: 'test seam (kosmos#11873): engine/status.js keeps, for the life of the process, the automatic compaction points it has read; engine/status.test.js clears them so each case starts from none.',
  forgetForTests: 'test seam (kosmos#9838 slice 2a): engine/tunnelstate.js keeps, for the life of the process, that the Cloud state folder held an identity; engine/tunnelstate-9838.test.js clears it so each arm reads the disk again.',
  importsFromForTests: 'test seam (kosmos#10240): engine/importsfrom.js answers the agent page through fromHomeInstructions (engine/create.js importsFromHome); engine/importsfrom.test.js reads its counters, moves its clock and time budget, and asks homeImportTargets for the set of imported files directly; server.decline-imports-8039.test.js forgets held answers after each rewrite of the home instructions (kosmos#11366).',
  _pasteForTest: 'test seam (kosmos#9486 slice 15): engine/chat.js pastes a line into a pane through pasteWire, pasteWireAsync and their steps; engine/chat.asyncpaste-9486.test.js drives them with a recording tmux to show the async paste keeps the same steps and order as the sync one. Production calls them inside the send path, never through this object.',
  sessionClaudeDirs: 'test driver (kosmos#9486 slice 13): engine/sessionccd.js answers through one step generator (dirsSteps) run two ways; the board now asks sessionClaudeDirsAsync (server.js), and engine/sessionccd-6095.test.js drives the same steps synchronously through this to pin the quoting, batching and inherit rules. server.sessiondirs-cache-9486.test.js asserts server.js never calls it.',
  setMacHoldForTests: 'test seam (kosmos#9827 slice 2): engine/phonenotify.js holds a replied push up to 12 s while a Mac is in use; server.macinuse-9827.test.js shortens the hold so its arms (held then dropped, held then sent) finish in a second',
  quietHeldForTests: 'test seam (kosmos#11233 slice 2): engine/phonenotify.js keeps the replied push held for quiet hours in memory; server.quiethours-11233.test.js reads how many were held, to show three were held and the end sends one.',
  resetQuietForTests: 'test seam (kosmos#11233 slice 2): engine/phonenotify.js keeps the held replied push and its timer in memory; server.quiethours-11233.test.js clears them so each arm starts with nothing held.',
  quietNow: 'kosmos#11233 slice 2: engine/quiethours.js says whether a moment is inside the quiet hours; engine/quiethours-11233.test.js pins which hours count (the start hour in, the end hour out, over midnight, a clock change). The engine itself asks endsAt.',
  setQuietTickForTests: 'test seam (kosmos#11233 slice 2): engine/phonenotify.js wakes a held quiet-hours push every five minutes to ask the hours again; server.quiethours-11233.test.js shortens that so a clock that jumps past the end (a computer that slept) is seen in a second.',
  setReplyWindowForTests: 'test seam (kosmos#10847): engine/phonenotify.js gathers replies that follow a buzz for two minutes; server.replypush-10847.test.js shortens the window so its arms finish.',
  resetSendingForTests: 'test seam (kosmos#11717): engine/instructionreread.js keeps, in memory, which agents a notice is being typed to now; engine/instructionreread-ride-11717.test.js clears it before each test so one failed test cannot leave an agent marked for the next.',
  resetCertNowForTests: 'test seam (kosmos#11089): engine/remote.js keeps the Try again now in flight and when the last one started, in memory; engine/remote.test.js clears both so each arm starts with no try and no one-a-minute floor.',
  resetMacForTests: 'test seam (kosmos#9827 slice 2): engine/phonenotify.js keeps when a Mac last said it was in use and the replied pushes waiting on it in memory; server.macinuse-9827.test.js clears both so each arm starts with no Mac in use',
  resetMacNoticeSaidForTests: 'test seam (kosmos#9827): engine/phonenotify.js keeps the last notice state it logged for each place in memory, so a repeat logs nothing; server.macinuse-9827.test.js clears it so each arm starts with nothing logged',
  resetMacListForTests: 'test seam (kosmos#10611): engine/phonenotify.js keeps the project, needs-you and ready pushes it sent in memory for the Mac app\'s poll; server.macproj-10611.test.js clears the list so each arm starts empty',
  setGuideCheckForTests: 'test seam (kosmos#9827 review 4): engine/phonenotify.js asks the setup assistant whether a session is the Guide, which reads a marker file in its agent folder; server.macinuse-9827.test.js stands in for that read',
  setReadForTests: 'test seam (kosmos#9450): engine/commitments.js reads a record through an lstat and a read retried on win32; engine/commitments-winread-9450.test.js stands in a platform, a refusing lstat or read, and a recording pause, to show a sharing refusal at a rename is ridden out on every platform. Production leaves the real calls in place.',
  typedForTests: 'test seam (kosmos#9947): engine/chat.js records a hash of each long line it pastes (rememberTyped) and matches a box against it (typedWhole); engine/chat.stuckinput-6717.test.js calls both to pin the length floor, the caps and expiry without a tmux pane',
  setClientUpdateSeamsForTests: 'test seam (kosmos#9977 slice 3): engine/status.js reads each pane\'s Claude Code versions with ps and lsof, for the pid the login read holds; engine/status.clientupdate-9977.test.js and server.agentlist-clientupdate-9977.test.js stand in the pid and the reading, to show a restart clears the line and only our own agents carry it. Production leaves the real ones in place.',
  setAccountDriftSeamsForTests: 'test seam (kosmos#11388): engine/status.js reads each pane\'s environment and each agent\'s launch file to tell an agent on another AI account; engine/accountdrift-11388.test.js puts fakes in place of both so the snapshot field is tested without tmux, ps or a real launch file.',
  paneCcdWarmForTests: 'test seam (kosmos#9977 slice 3): the login read\'s warm pid map, seeded by engine/status.clientupdate-9977.test.js to drive warmPaneLeaderPid, the pid the update reader uses in production.',
  notePaneReadForTests: 'test seam (kosmos#11388): engine/status.js notePaneRead writes the held snapshot path\'s whole pane reading into the warm map the account notice reads; engine/accountdrift-11388.test.js drives it with parsed ps readings to show the notice judges what it wrote. Production calls notePaneRead itself, from computeLoginAdvisories.',
  setRunningModelReaderForTests: 'test seam (kosmos#9916): engine/create.js setAccount reads the model a moving agent last ran from its transcripts; engine/create.test.js and create.switch-claude-5091.test.js stand a fixed reading in for it (or one that throws), to show which readings are carried. Production leaves the real reader in place.',
  sensitiveForFixForTests: 'test seam (kosmos#11958): engine/replyfile.js judges whether a refused file is in a sensitive place before the refusal names the Files folder; server.reply-file-6726.test.js calls it with win set to judge the Windows AppData and Temp rules, which attach() cannot reach on a Mac. Production calls sensitiveForFix inside attach.',
  overWordsForTests: 'test seam (kosmos#9836): engine/replyfile.js builds an over-the-day refusal from a day it is handed; server.attachallow-9836.test.js gives it sizes that round alike, which a real send would need tens of MB on disk to reach. Production calls overWords inside attach.',
  spendRetriesForTests: 'test seam (kosmos#9773): engine/phonenotify.js counts a number again at most BADGE_RETRIES times in a row; engine.phonenotify-badge-9773.test.js spends that run so an arm can show a seen number is counted again without it. Production never calls it.',
  resetBadgeForTests: 'test seam (kosmos#9773): engine/phonenotify.js keeps the icon number the phones were last sent, its timers and its retries in memory; engine.phonenotify-badge-9773.test.js clears them so each case starts clean. Production never clears them; a board restart does.',
  setGitBashRegistryReaderForTests: 'test seam (kosmos#10020): engine/startcommands.js reads CLAUDE_CODE_GIT_BASH_PATH and the Program Files folders from the registry (through PowerShell) at each scan; engine/startcommands.gitbashpath-10020.test.js stands a chosen answer in for it (a value, none, a failed read) so its arms never depend on this machine\'s own environment. Production leaves the real read in place.',
  setAppLastSource: 'test seam (kosmos#10493): engine/mac-standing.test.js stands a chosen app-last record (one, none, a reader that throws) in for remote-report.js appLast() to drive the off check-in body, which under test would otherwise always read none (installRoot() is null in a checkout); production never calls it and uses the real reader.',
  setCloudCheck: 'test seam (kosmos#9909): engine/mac-standing.test.js stands a fake in for cloudmachine.isCloudMachine() to drive both a Cloud board (the kosmos report is sent) and a person\'s own computer (nothing new is sent) on one host; production never calls it and uses the real check.',
  setPersonEnvRegistryReadForTests: 'test seam (kosmos#9444): engine/childenv.bgread-9444.test.js stands a fake with a chosen delay in for the PowerShell registry read, to show a read slower than the wait still fills the cache, on every platform',
  setPersonEnvReadTimeoutForTests: 'test seam (kosmos#9440): engine/childenv.win32-8369.test.js gives the real Windows registry read 30 s instead of the 8 s a person open waits, because a cold PowerShell on a loaded CI runner once took past 8 s',
  lastPersonEnvReadForTests: 'test seam (kosmos#9440): engine/childenv.win32-8369.test.js names how the last registry read went (ok, how long, why it failed) in its failure message',
  setPersonEnvReaderForTests: 'test seam (kosmos#8369): engine/childenv.js winPersonEnv reads the person environment from the Windows registry through PowerShell; engine/childenv.win32-8369.test.js and childenv.win32-5895.test.js stand a registry in for it, or make the read fail to show the fallback to the opener list',
  setCredReaderForTests: 'test seam (kosmos#9097): engine/claudeloginlive.js reads a Claude login file through this off macOS, so engine/loginexpiry-file-9097.test.js can show the account row reads its own folder in a throwaway home. Production leaves it null and reads the real file only outside node --test.',
  _resetForTests: 'test seam, named so it does not pass by luck (kosmos#9107 review 3): engine/loginexpiry.js forgets which refusal lines it has said, so each case in engine/loginexpiry-why-9107.test.js starts clean. Other modules export the same name for their own tests.',
  _setRefusalLogForTests: 'test seam (kosmos#9107): engine/loginexpiry.js says why no login warning shows through this log, which is silent under node --test, so engine/loginexpiry-why-9107.test.js can read the lines it writes. Production writes them to the board log.',
  setSecretsRunner: 'test seam (kosmos#8992): engine/feedbackpull.js asks the secrets map through this (spawnSync-shaped), so engine/feedbackpull-tokenwhy-8992.test.js can give each answer (read, timed out, not in the map, no tool) without the real map. Production runs secrets-map.sh.',
  keepLastGood: 'test seam (kosmos#8863): engine/storecheck.js runs one whole last-good pass at once, so engine/storecheck-8863.test.js can assert what it copied and pruned. Production runs the same pass in steps through startKeepingLastGood (keepLastGoodInSteps).',
  setProbeRealHomeForTests: 'test seam (kosmos#9082 review 3): engine/create.js claudeProbeDir compares the default folder with the OS home (os.userInfo), so tests whose sandbox replaces HOME name that HOME as the real one.',
  setLaunchLiveForTests: 'test seam (kosmos#8860): forces only the live input of engine/create.js launchScope, so engine/launchscope-8860.test.js can drive its real folder, account and bare-job wiring on the live path no test process can reach.',
  launchScopeFor: 'test seam (kosmos#8860): engine/create.js decides a board\'s launchd label scope in this pure function so engine/launchscope-8860.test.js can drive each arm; an ordinary test process is not really live (its live-execution gate is closed).',
  setLaunchScopeForTests: 'test seam (kosmos#8860): engine/create.js answers launchScope from this, so engine/register.test.js and engine/launchscope-8860.test.js can read a throwaway board\'s scoped labels through a runner, which otherwise turns scoping off.',
  resetLinkedCacheForTests: 'test seam (kosmos#8846): engine/usagepoll.js caches the linked Claude account count for a minute, and engine/automove-default-8846.test.js clears it between cases so each reads its own list. Production never clears it; the minute passes.',
  setCloudForTests: 'test seam (kosmos#8786 S2): engine/linuxboard.js answers "is this a Kosmos Cloud computer" from this instead of the tunnel latch, so engine/linuxboard.cloudupdate-8786.test.js can show installBoard writes the nightly units only on one. Production reads cloudmachine.isCloudMachine().',
  setLatchGoneForTests: 'test seam (kosmos#8786 S2): engine/linuxboard.js answers "is the Cloud latch positively gone" from this, so engine/linuxboard.cloudupdate-8786.test.js can show an unreadable latch never removes the nightly units. Production lstat()s the latch.',
  heldSentenceForTests: 'test seam (kosmos#8484): engine/setup-assistant.js\'s rewrite of a create refusal into the setup guide\'s sentence, so engine/setup-assistant.adopt-8484.test.js can check the Linux command form and the refusals it must leave alone on any host. Production reaches it through seedSetupAssistant.',
  setLinuxTimeoutForTests: 'test seam (kosmos#8384): engine/machine.js\'s time limit on its Linux reads (systemctl, loginctl, gsettings), which engine/machine.linux-8384.test.js shortens and resets to reach the hung-read path in milliseconds. Production keeps the default limit.',
  __linuxRunForTests: 'test seam (kosmos#8384): engine/machine.js\'s one Linux command runner, so engine/machine.linux-8384.test.js can run it with a stand-in command and check its time limit and exit-code handling. Production reaches it through the Linux restart and sleep rows.',
  __clearLinuxReadingsForTests: 'test seam (kosmos#8384): forgets engine/machine.js\'s kept Linux readings, so each case in engine/machine.linux-8384.test.js reads afresh. Production keeps them for their short lifetime.',
  setManagedSourcesForTest: 'test seam (#7742): engine/orgchartfile.js reads where Claude Code keeps managed settings from this, as those places need root, so engine/orgchartfile.test.js points it at a temp folder.',
  switchOff: '#7404 personalswitch-7404 (Baron): engine/personalbackup.js, turning a personal backup off; the personal backup screen calls it, pending the screens slice (behind KOSMOS_PERSONAL_BACKUP, off). If #7404 is abandoned it goes with it.',
  setUpPersonalKey: '#7404 step 3, end to end (Baron): engine/personalbackupkey.js, the personal backup setup screen calls it, pending that slice (board piece 3, behind KOSMOS_PERSONAL_BACKUP, off). If #7404 is abandoned it goes with it.',
  confirmRecoveryCodeSaved: '#7404 step 3: the same setup screen calls it once the person says they saved the code (it deletes this computer\'s copy), pending that slice.',
  restorePersonalKey: '#7404 step 3: the restore screen (code prompt on a new computer) calls it, pending that slice (board piece 3).',
  recoveryContextBytes: '#7404 step 3: the KBR1 associated-data bytes, exported as memberContextBytes is, for any other implementation; engine/backupkeys.test.js pins them to the string kosmos-relay docs/coordinator-api.md names (a copy: the doc lives in the other repo).',
  sweptForTests: 'test seam (#8021): how many stuck-input passes a streak holds, kept apart from real tries so nothing else can see them; engine/fullboxstall-8021.test.js reads it to show a pass counted and was taken back',
  resetUnwrittenPeopleForTests: 'test seam (kosmos#7548 review round 6): engine/automove.js keeps a person\'s move lines the record could not take yet, per record file, until a tick writes them; this clears them so engine/automove-7548.test.js leaves none waiting for the tests after it. Production keeps them until they are written or the board restarts.',
  setCaptureAsync: 'test seam (#7693): engine/status.js takes this in place of the async tmux capture behind snapshotUnheld, so engine/status.snapshotunheld-7693.test.js can gate, fail and hang a capture without a tmux; a fake tmux there also runs the real one.',
  setDepsForTests: 'test seam (#7212 slice 3): engine/stallsignin.js\'s account list and live check, so engine/stallsignin-7212.test.js can match real rows and answer without asking Anthropic. Production uses accounts.list and accounts.checkRowLive.',
  setTableForTests: 'test seam (#7232): engine/windrives.js answers from this drive table (or as unknown) instead of the one it learns from Windows, so engine/replyfile.win32-7221.test.js can stand a dead mapped drive Z: in without mapping one. It throws outside a test process (store.isTestProcess). Production learns the table at board start.',
  setLearnForTests: 'test seam (#7232 review 1): engine/windrives.js reads this clock and this learner instead of Date.now and the PowerShell call, so engine/replyfile.win32-7221.test.js can show a table whose refreshes keep failing is dropped after two refreshes, and that unlisted letters cost one re-learn, without waiting minutes or breaking PowerShell. It throws outside a test process. Production uses the real clock and call.',
  scriptForTests: 'test seam (#7232 review 1): engine/windrives.js\'s PowerShell script, so engine/replyfile.win32-7221.test.js can run it with one line of its own appended and show an accented share name prints as UTF-8. Production runs it inside learnSync and learnSoon.',
  parseForTests: 'test seam (#7232): engine/windrives.js\'s reader for its PowerShell output, so engine/replyfile.win32-7221.test.js can check a network drive with no share named, an absent letter and an empty answer without a Windows box. Production reaches it through the board-start and attach-time learns.',
  winSpellingRefusalForTests:'test seam (#7221): engine/replyfile.js\'s Windows spelling rule, so engine/replyfile.win32-7221.test.js can check every spelling without a disk or a Windows box. Production reaches it through attach.',
  setRecordMaxBytesForTests: 'test seam (#5536 slice 3): engine/restoresink.js\'s cap on the resume record, which engine/restoreresume-5536.test.js lowers to reach the dropped-record path without writing 256 MB. Production keeps the cap.',
  setTokenFileForTests: 'test seam (#6176 slice 4): engine/agyusage.js\'s path for agy\'s sign-in file, so engine/agyusage-6176.test.js and server.agyusage-6176.test.js can stand a file in for it; production checks the real path in the person\'s home folder.',
  setHomeForTests: 'test seam (#9809): engine/agyaccount.js\'s folder for agy\'s own files, so engine/agyaccount-9809.test.js and engine/agyusage-6176.test.js can stand a sandbox in for it; production reads the real folder in the person\'s home, and a test process with no sandbox reads nothing.',
  setStoppedFileForTests: 'test seam (#6176 slice 4): engine/agyusage.js\'s record that asking stopped after a failed run, so engine/agyusage-6176.test.js can show it outlives a restart without touching the person\'s Kosmos folder (production refuses it in a test process).',
  setKillMsForTests: 'test seam (#6176 slice 4): engine/agyusage.js\'s kill time for a hung agy run, which engine/agyusage-6176.test.js shortens to reach the cap path in milliseconds instead of fifty seconds.',
  latestForTests: 'test seam (#6309): engine/usagecap.js\'s last count from its worker thread, so engine/usagecap-6309.test.js can wait for the real worker to post before asking the gate. Production reads the same `latest` inside capInForce.',
  resetNoticesReportedForTests: 'test seam (#7448): engine/phonenotify.js forgets the last phone-notices value it reported to the coordinator, so engine.phonenotify-nopush-7448.test.js and server.phonenotify-718.test.js can show a fresh report is sent. Production keeps it, so an unchanged value is not reported twice.',
  whenNoticesIdle: 'test seam (#7448): engine/phonenotify.js\'s report to the coordinator runs in the background, so engine.phonenotify-nopush-7448.test.js and server.phonenotify-718.test.js await it before asserting that nothing was sent (without it, a "nothing sent" check could not fail). Production never waits on it.',
  resetLiveCacheForTest: 'test seam (#5977): engine/qwenaccounts.js clears the remembered endpoint answers (a minute for an unreachable one), so engine/qwenaccounts-5977.test.js and engine/qwen-review2-5977.test.js can change the fake endpoint between checks. Production keeps the cache.',
  _undoGeminiWrites: 'test seam (kosmos#8377): engine/win32uninstall.js puts back the Gemini settings one record names, called by uninstall() in its own file; exported so engine/win32uninstall.geminiwrote-8377.test.js can check the report on a Mac, where a win32 data path is not absolute.',
  _geminiWroteRecords: 'test seam (kosmos#8377): engine/win32uninstall.js lists the data folder\'s and every named Kosmos\'s Gemini record, called by uninstall() in its own file; exported for the Windows-only arm of engine/win32uninstall.geminiwrote-8377.test.js.',
  _deleteAllExcept: 'test seam (kosmos#8377): engine/win32uninstall.js step 9\'s deletion, called by uninstall() in its own file; exported so engine/win32uninstall.geminiwrote-8377.test.js can show on a Mac that it keeps a FILE in its keep list (the unfinished Gemini record).',
  _readState: 'engine/agentevents.js (#5683 slice 1, review 37): the state reader, so engine/agentevents-5683.test.js can check that a bad queue entry or send size is dropped on read without a tick in between (a tick drained the queue and hid the check).',
  _enrollmentKey: 'engine/agentevents.js (#5683 slice 3, rebase onto slice 1): the key a state is kept under, so engine/manipcheck-5683.test.js can write a queued state under exactly the key the tick computes rather than a second copy of its format (a copy in the old \'|\' form reset every state and emptied the queue).',
  _defaultSources: 'engine/agentevents.js (#5683 slice 1, review 17): the board\'s real sources, so engine/agentevents-5683.test.js can check its guard-in-force test against a folder guardTokenOnlyFolder actually wrote (a stub would agree with itself).',
  _callFiles: 'engine/agentevents.js (#5683 slice 1, challenge loop after the rebase): which transcripts hold unanswered calls in memory, so engine/agentevents-5683.test.js can check a file with none is dropped.',
  _resetUsageScanForTests: 'engine/orgrollup.js (kosmos#5532): forgets the last finished usage scan and drops a pending one, so engine/orgrollup-scope-5532.test.js can show a later send using an abandoned scan from a clean start.',
  _resetOwnPostNudgesForTests: 'engine/messages.js (#5732): clears the per-agent gap between own-computer nudges, so engine/messages.test.js can show a burst is one line per agent and that the gap reopens.',
  _resetResumeToldForTests: 'engine/messages.js (kosmos#7812): clears the per-member resume-line gap, so engine/pausedrough-7812.test.js can show a second resume within two minutes types nothing and that a held member is tried again.',
  _chainWaitMs: 'engine/communitysend.js (#5623 Rule 2): a read-only view of agentCall\'s chain wait (chainWaitMs stays private), so engine/replynudge.assign-5623.test.js pins that every bad waitMs falls back to AGENT_WAIT_MS and that a caller omitting it keeps the old wait; agentCall itself is the production caller.',
  pdfText: 'engine/attachtext.js (#6098 review 1): the in-thread PDF path (the JS reader then PDFKit) that engine/attachtext-6098.test.js drives directly; render runs the same two halves split across its worker and the main thread (pdfTextJs in the worker, pdfAfter after it).',
  setWorkerLimits: 'engine/attachtext.js (#6098 review 2): a test seam, the conversion worker\'s time and memory limits, which engine/attachtext-6098.test.js shortens to reach the timeout path without waiting 30 s.',
  setResizer: 'engine/attachsmall.js (kosmos#10452): a test seam, the sips stand-in, which engine/attachsmall-10452.test.js sets off a Mac and to count or slow the resizes.',
  setProber: 'engine/attachsmall.js (kosmos#10452): a test seam, the `sips -g` stand-in that reads an image\'s pixel size, which engine/attachsmall-10452.test.js sets so a HEIC\'s size is chosen.',
  setWaitMs: 'engine/attachsmall.js (kosmos#10452): a test seam, how long an upload waits for its copy, which engine/attachsmall-10452.test.js shortens to reach the late-copy path without waiting 15 s.',
  setPdfkit: 'engine/attachtext.js (#6098): a test seam, the macOS PDFKit reader, which engine/attachtext-6098.test.js replaces so nothing shells out to osascript and the fallback order can be counted.',
  resetPauses: 'engine/communitysend.js (#4953): a test seam that clears the per-minute 429 pauses (and the once-said unreadable-429 note) between tests, so one test\'s pause cannot hold the next; nothing in the app resets them',
  setTmuxCandidates: 'engine/status.js (#2955): a test seam, the list of tmux binaries tmuxRepick asks at the version wall; engine/status.test.js sets it so its fakes are asked instead of the real Homebrew paths.',
  setOwnTmux: 'engine/status.js (#2955): a test seam, Kosmos\'s own tmux path, which status.js derives from where it is installed (pinned by its own test); engine/status.test.js points it at a fake.',
  setLauncherTmux: 'engine/status.js (#2955): a test seam, the launcher pick that status.js otherwise reads once at module load; engine/status.test.js sets it because a loaded module cannot re-read its environment.',
  _registerRetryAt: 'engine/communitysend.js (#4940): a read-only view of the register 429 wait (registerRetryAt stays private), so the five-minute cap is measured by engine/communitycomment-4373.test.js rather than inferred. A test seam, as _paths is.',
  _saveJsonForTest: 'engine/communitysend.js (#5431): saveJson itself, so engine/communitysend.test.js can drive a save of unchanged bytes and check that keys.json is still put back to owner-only. A test seam, as _paths is.',
  isCodexHookEvidence: 'test-only by design (#4589): pins a Codex card\'s evidence to the hooks dialog\'s rows; NO production code keys on it, because the delivery floor reads the screen fresh (its comment in engine/status.js says so)',
  _setReadPagesMs: 'test seam (#5636 F7c, #7391): engine/communityfollow.js sets how long after the newest page\'s answer an older page may still be asked for, so engine/communityfollow.test.js can prove that bound without waiting ten seconds. Production keeps 10 s.',
  _setSuggestWaitMs: 'test seam (#7992 item 2): engine/communityfollow.js sets how long the once-a-day Following suggestion waits for the public feed and the follow list, so engine/communityfollow-broaden-7992.test.js can prove a service that never answers is given up within the wait without waiting 3 s.',
  _setListWaitMs: 'test seam (kosmos#9017): engine/communityfollow.js sets how long `community following` may read the follow list, so engine/communityfollow-list-9017.test.js can prove the time bound without waiting twenty seconds. Production keeps 20 s.',
  _setListRoomMs: 'test seam (kosmos#9017): engine/communityfollow.js sets how much of that time a page must still have before it is started, so engine/communityfollow-list-9017.test.js can prove the bound and the room apart. Production keeps 8 s.',
  _setListRetryBeforeMs: 'test seam (kosmos#9017): engine/communityfollow.js sets how early the first page may be asked twice, so engine/communityfollow-list-9017.test.js can prove a late first page is asked once. Production keeps 7 s.',
  _setReadTotalMs: 'test seam (#7391): engine/communityfollow.js sets how long after a Following read began an older page may still be asked for, so engine/communityfollow.test.js can prove that bound without waiting twenty seconds. Production keeps 20 s.',
  setRunner: 'test seam: injects the tmux runner',
  setExpectedSource: 'test seam (kosmos#8724 item 3): engine/linkwindow.js reads what Kosmos records an agent runs on through this, so engine/linkwindow-runner-8724.test.js and engine/linkwindow-8719.test.js can set the record; production reads store.readProfile and create.providerRunner',
  problemOf: 'engine/win32roster.js (#5949): turns a failed claude agents --json read into the cause the agent log names; the readers call it inside the module, and engine/win32capture.hold-5949.test.js runs it on the error shapes measured on Windows (a sync buffer overflow also carries SIGTERM, so a signal test alone misnames it as a timeout).',
  _tmuxPanesStepsForTests: 'test seam (#6190): engine/status.js\'s one tmux look body, so engine/status.test.js can step it and run the board\'s own poll between two steps, which is the await the async driver makes. Production reaches it through tmuxPanes and tmuxPanesAsync.',
  _execAsyncForTests: 'test seam (#6173 review 1): engine/remove.js\'s real execFile half of runAsync, which the live gate keeps every test off, so engine/remove.test.js runs a real process through it and checks the exit code, output, missing command and time limit that launchctl callers read. Production reaches it through runAsync.',
  setAsyncRunner: 'test seam (#6173): engine/remove.js\'s twin of setRunner for restartAsync, answering each launchctl call with a promise, so engine/remove.test.js drives the async restart without a real launchd and can count how often the board\'s thread turned meanwhile. Production uses execFile.',
  setUnsentRetryScheduler: 'test seam (kosmos#6436): engine/chat.js\'s scheduler for the retries on a line left unsent, so engine/chat.unsent-6436.test.js runs each retry by hand instead of waiting 30 seconds to 5 minutes. Production uses a real unref\'d timer.',
  restartUnsentForTests: 'test seam (kosmos#6436): drops engine/chat.js\'s in-memory record of a line left unsent while keeping its file, which is what a board restart does, so engine/chat.unsent-6436.test.js can show the line is still pressed after one.',
  resetConnectorCapabilitiesForTests: 'test seam (kosmos#6595 R01): forgets engine/remote.js\'s kept answer from the Kosmos+ connector\'s capabilities verb and marks the tunnel as started here, so server.remotestepup-6595.test.js and engine/remote.test.js can ask a stand-in connector afresh. Production never calls it; it uses forgetConnectorCapabilities.',
  recentlyVouchedForTests: 'test seam (kosmos#6599): engine/remote.js\'s notice reader for a given settings snapshot, so engine/remote.test.js can show the notice with its Undo still lasts 10 minutes after the allow window shrank to 3. Production reads it inside pendingDevices (the devices list).',
  vouchPatchForTests: 'test seam (kosmos#6599): sets fields on engine/remote.js\'s live vouch state (its end, whether the browser was opened, a match, the identity epoch), so engine/remote.test.js can reach the window-end log line and its silent cases without waiting three minutes. Does nothing when no vouch is live.',
  vouchAllowingIdForTests: 'test seam (kosmos#6407): engine/remote.js\'s device an automatic allow is out for, so engine/remote.test.js can show in the same tick that a vouch on a signins row starts no allow. Production reads vouchAllowingId inside vouchTick and the Not me paths.',
  setCompanyOpenCommandForTests: 'test seam (#5628 slice 2b-ui): engine/remote.js runs this command instead of the system opener (open, rundll32 or xdg-open) for the company sign-in page, so engine/remote.test.js drives the REAL spawn and exit-code path with true and false, never a browser. Production uses the platform opener.',
  setCompanyOpenSourceForTests: 'test seam (#5889): engine/remote.js judges the company sign-in opener by this platform and environment instead of the real ones, so engine/remote.test.js can prove the allowlist and the Linux display check on any runner.',
  resetCompactNotesForTests: 'test seam (kosmos#5208): engine/sendertoken.js lets the once-per-process compaction notes be said again, so engine/sendertoken.prune-ended-5208.test.js can check one is said exactly once whatever ran earlier in that process',
  setRealpathForTests: 'test seam (kosmos#6726): engine/replyfile.js resolves paths through this instead of realpathSync.native, so server.reply-file-6726.test.js can make the second resolution after the open answer differently (a swapped folder) and leave an alias spelling as written (a macOS firmlink), with no race and no firmlink. It throws outside a test process (store.isTestProcess). Production uses realpathSync.native.',
  setManagedReaderForTests: 'test seam (#5628): engine/remote.js replaces the MDM profile reader (which runs plutil on /Library/Managed Preferences), so engine/remote.test.js can drive a managed and an unmanaged Mac without a real profile. Production uses the default reader.',
  _setNofollowForTest: 'test seam (#1777 item 3): engine/instructions.js drops O_NOFOLLOW to simulate win32, so a Mac can see the refuseSymlinkTarget hand check doing the work on the CLAUDE.md.previous backup. With the kernel flag present, deleting that check is silent.',
  setChannel: 'test seam (#570 7c-4): engine/chat.js\'s twin of setRunner for Windows agents, injecting the supervisor-channel sayer so a suite never reaches a real agent pipe. Clearing it re-arms dry-run, the same interlock as setRunner.',
  setSpawn: 'test seam (#570): injects engine/win32launch.js\'s spawn, so a suite never starts a real agent and a Mac can drive the win32 arm. Named here rather than passing by luck: "setSpawn" is unique to that file, while its siblings (setRunner, setAnchorer) escape only by colliding with other files\' seams.',
  superviseStreaming: 'engine/win32supervisor.js (#570 7c-1): the supervisor that HOLDS a streaming agent\'s pipes -- the other half of launchStreaming, and the thing that will carry delivery. Unwired for the same reason and on the same card: the Scheduled Task still runs supervise(), and swapping the entry point is slice 7c-2. Landed with its own arms first because the properties that matter here (a death is one death; the throttle limps; every restart is a --resume, never a fresh id) are cheaper to pin now than to debug through a task later.',
  createRestoreSink: 'engine/restoresink.js (#5536 E0.7 step 3): the folder sink restoreSnapshot writes through, meeting the sink duties backuprestore.js states (a fresh root other users cannot write in, a temp folder inside the root until commit, link() that never replaces, an lstat check on each folder against symlinks), measured by its own conformance tests. Its caller is E0.7\'s restore engine on the destination board, with restoreSnapshot. If E0.7 is abandoned, this goes with it.',
  restoreSnapshot: 'engine/backuprestore.js (#5536 E0.7 step 3, its pure part): turning a backed-up snapshot back into files, verified per chunk and per file, fail closed. Landed and tested on its own first, like E0.6\'s pure slices; its caller is E0.7\'s restore engine on the destination board, which needs E0.1/E0.2 for keys and grants. Do not wire it to a real sink before that sink passes the conformance tests listed at the top of .claude/plans/bkrestore-5536.md (and on #5536). If E0.7 is abandoned, this goes with it.',
  openManifest: 'engine/backupformat.js (#5535 E0.6 slice 2, the pure half): the bytes of the Enterprise backup (chunking, sealed chunks, signed manifests). Landed and tested on its own first, as slice 1 was; its caller is slice 4, restore.',
  openVerifiedChunk: 'engine/backupformat.js (#5535 E0.6 slice 2, the pure half): the bytes of the Enterprise backup (chunking, sealed chunks, signed manifests). Landed and tested on its own first, as slice 1 was; its caller is slice 4, restore, and it is the ONLY way restore opens a chunk (decrypt, then check the content against its HMAC name).',
  shrinkWarning: 'engine/backuprestore.js (#5536 E0.7 step 3, its pure part): turning a backed-up snapshot back into files, verified per chunk and per file, fail closed. Landed and tested on its own first, like E0.6\'s pure slices; its caller is E0.7\'s restore engine on the destination board, which needs E0.1/E0.2 for keys and grants. If E0.7 is abandoned, this goes with it (the shrink warning shown before a person picks a snapshot).',
  recordSeen: 'engine/restorerequest.js (#5536 E0.7 design v2/v2.1): the reference for recording when the unwrap service first saw a request, keyed by requestId (keyed by anything else, a second request could inherit a wait). Its caller is the unwrap service, which needs E0.1/E0.2 device keys. If E0.7 is abandoned, this goes with it.',
  signRequest: 'engine/restorerequest.js (#5536 E0.7 design v2/v2.1): the signed two-admin restore request, its canonical bytes and the unwrap service\'s release check, with fixed vectors for any other implementation of that service. Landed and tested on its own first, like E0.6\'s pure slices; its callers are the admins\' boards (signing) and the unwrap service (checking), which need E0.1/E0.2 device keys. If E0.7 is abandoned, this goes with it.',
  checkRelease: 'engine/restorerequest.js (#5536 E0.7 design v2/v2.1): the signed two-admin restore request, its canonical bytes and the unwrap service\'s release check, with fixed vectors for any other implementation of that service. Landed and tested on its own first, like E0.6\'s pure slices; its callers are the admins\' boards (signing) and the unwrap service (checking), which need E0.1/E0.2 device keys. If E0.7 is abandoned, this goes with it.',
  newDestination: 'engine/restorerun.js (#5536 E0.7 slice 1, design comment 6399924599): one snapshot restored onto this computer, composing the release, the escrowd-signed device-key history (#7116) and backuprestore. Deliberately NOT wired yet: its read grants come through engine/restorefetch.js (slice 2), the history from #7116 slice 2, and its screen is a later slice. Tested on its own in engine/restorerun-5536.test.js and engine/restorefetch-5536.test.js.',
  listSnapshots: 'engine/restorerun.js (#5536 E0.7 slice 1, design comment 6399924599): one snapshot restored onto this computer, composing the release, the escrowd-signed device-key history (#7116) and backuprestore. Deliberately NOT wired yet: its read grants come through engine/restorefetch.js (slice 2), the history from #7116 slice 2, and its screen is a later slice. Tested on its own in engine/restorerun-5536.test.js and engine/restorefetch-5536.test.js.',
  readGrantFetcher: 'engine/restorefetch.js (#5536 E0.7 slice 2, comment 6404447686): restorerun.js\'s fetchObject and plan over read grants (kosmos#5686 c). Deliberately NOT wired yet: its grant is the destination\'s, riding on a released restore request (#5536 r4), which waits on escrowd admin enrolment. Tested in engine/restorefetch-5536.test.js.',
  kindsOf: 'engine/restorereview.js (#5536 slice 4a): the per-line matcher reviewAgent uses, exported so engine/restorereview-5536.test.js can test each kind of flag on one line (shapes and prose controls) without building a whole agent. Its caller is reviewAgent itself.',
  reviewAgent: 'engine/restorereview.js (#5536 slice 4a, design comment 6407859949): the per-agent review list a person reads before a restored agent is enabled (its instruction files against the closest role template, with lines naming a web address, a credential or a schedule flagged). Deliberately NOT wired yet: its callers are the Restored world (slice 4b) and its review screen (4c). Tested in engine/restorereview-5536.test.js.',
  finishRestoreWorld: 'engine/restoreworld.js (#5536 slice 4b, design comment 6407859949): the Restored world a snapshot is restored into (worlds.createWorld plus a private folder for the sink), the move of the restored workers and projects into it after success, and the agent folders listed for the review screen, never registered. Deliberately NOT wired yet: its caller is the restore screen (slice 4c). Tested in engine/restoreworld-5536.test.js.',
  isRestoredWorld: 'engine/restoreworld.js (#5536 slice 4b): whether a world was made by a restore, from the mark prepareRestoreWorld writes in the world folder. Deliberately NOT wired yet: its callers are the restore screen (4c) and the agent start path, which must start agents in such a world with git hooks and fsmonitor off. Tested in engine/restoreworld-5536.test.js.',
  listRestoredAgents: 'engine/restoreworld.js (#5536 slice 4b, design comment 6407859949): the Restored world a snapshot is restored into (worlds.createWorld plus a private folder for the sink), the move of the restored workers and projects into it after success, and the agent folders listed for the review screen, never registered. Deliberately NOT wired yet: its caller is the restore screen (slice 4c). Tested in engine/restoreworld-5536.test.js.',
  listRestoredAgentsInChild: 'engine/restoreworld.js (#5536 slice 4c-2, design comment 6513912365): listRestoredAgents run in a child process (engine/restoreworld-child.js), off the board\'s event loop, with the Restored world\'s roots in its env. Deliberately NOT wired yet: its caller is the restore review route (4c), which waits on the member key release (#5686 b2) and the device-key history (#7116). Tested in engine/restoreworld-5536.test.js.',
  startListings: 'engine/restoreworld.js (#5536 slice 4c-2, design comment 6513912365): lets restore listings start again after stopListings, for a board that starts in a process where one stopped. Deliberately NOT wired yet: the board calls it on start once a restore route starts listings (4c), and no route does today. Tested in engine/restoreworld-5536.test.js.',
  stopListings: 'engine/restoreworld.js (#5536 slice 4c-2, design comment 6513912365): ends any restore listing still running in its child process (listRestoredAgentsInChild), so none outlives the board. Deliberately NOT wired yet: the board calls it on stop once a restore route starts listings (4c), and no route does today. Tested in engine/restoreworld-5536.test.js.',
  prepareRestoreWorld: 'engine/restoreworld.js (#5536 slice 4b, design comment 6407859949): the Restored world a snapshot is restored into (worlds.createWorld plus a private folder for the sink), the move of the restored workers and projects into it after success, and the agent folders listed for the review screen, never registered. Deliberately NOT wired yet: its caller is the restore screen (slice 4c). Tested in engine/restoreworld-5536.test.js.',
  worldName: 'engine/restoreworld.js (#5536 slice 4b): the name prepareRestoreWorld gives the Restored world, exported so engine/restoreworld-5536.test.js can show control, format and bidi characters never reach it. Its caller is prepareRestoreWorld itself.',
  runRestore: 'engine/restorerun.js (#5536 E0.7 slice 1, design comment 6399924599): one snapshot restored onto this computer, composing the release, the escrowd-signed device-key history (#7116) and backuprestore. Deliberately NOT wired yet: its read grants come through engine/restorefetch.js (slice 2), the history from #7116 slice 2, and its screen is a later slice. Tested on its own in engine/restorerun-5536.test.js and engine/restorefetch-5536.test.js.',
  unwrapMemberKey: 'engine/backupkeys.js (#5535 E0.6, the pure half of the backup keys): the RESTORE side, opening a wrapped member key or naming key. Its callers are restore (#5536) and the unwrap service, never the backup walker: a Mac must not unwrap a naming key to name new chunks. Landed and tested with the wrap side first, like backupformat.js. If E0.6 is abandoned, this module goes with it.',
  wrapNamingKey: 'engine/backupkeys.js (#5535 E0.6, the pure half of the backup keys): member backup key pairs, the member key wrapped to the org, device or destination public key, and per-period naming keys wrapped to the member key. Landed and tested on its own first, like backupformat.js; its callers are the slice-3 walker and the key storage that E0.1/E0.2 enable. If E0.6 is abandoned, this module goes with it.',
  unwrapNamingKey: 'engine/backupkeys.js (#5535 E0.6, the pure half of the backup keys): the RESTORE side, opening a wrapped member key or naming key. Its callers are restore (#5536) and the unwrap service, never the backup walker: a Mac must not unwrap a naming key to name new chunks. Landed and tested with the wrap side first, like backupformat.js. If E0.6 is abandoned, this module goes with it.',
  memberContextBytes: 'engine/backupkeys.js (#5535 E0.6, the pure half of the backup keys): member backup key pairs, the member key wrapped to the org, device or destination public key, and per-period naming keys wrapped to the member key. Landed and tested on its own first, like backupformat.js; its callers are the slice-3 walker and the key storage that E0.1/E0.2 enable. If E0.6 is abandoned, this module goes with it.',
  namingContextBytes: 'engine/backupkeys.js (#5535 E0.6, the pure half of the backup keys): member backup key pairs, the member key wrapped to the org, device or destination public key, and per-period naming keys wrapped to the member key. Landed and tested on its own first, like backupformat.js; its callers are the slice-3 walker and the key storage that E0.1/E0.2 enable. If E0.6 is abandoned, this module goes with it.',
  createChunker: 'engine/backupformat.js (#5535 E0.6 slice 3): the streaming form of chunkBuffer, so a file larger than memory can be backed up; its caller is the slice-3 walker, for files above a size threshold. If E0.6 is abandoned, this goes with it.',
  hpkeSeal: 'engine/hpke.js (#5535 E0.6 slice 1): HPKE base mode (RFC 9180, X25519 / HKDF-SHA256 / ChaCha20-Poly1305), the per-object encryption of the Enterprise backup. Landed and tested on its own first, pinned byte for byte by the RFC\'s own vectors, because it is cryptography and gets its own review. Its caller is slice 3, the snapshot uploader (#5535 design v2.1 section 9). If E0.6 is abandoned, this module goes with it.',
  hpkeOpen: 'engine/hpke.js (#5535 E0.6 slice 1): the open half of hpkeSeal (see there); its caller is slice 4, restore. Same named next slice, same terms.',
  hpkeVectorSeamsForTests: 'test seam (#5535): engine/hpke.js hands out its deterministic setup and multi-sequence context ONLY so hpke.test.js can check every intermediate of RFC 9180 A.2.1, and refuses outside a test process as live-execution.inTestProcess judges it (an execArgv heuristic: --test* flags; Kosmos never launches itself with one). Production uses hpkeSeal/hpkeOpen.',
  verifyServiceKeySet: 'engine/servicekeys.js (#6587 S-7a slice 1): checks a Kosmos+ service key set signed by the recovery key, the relay #474 format and rules, against the relay test vectors. Deliberately NOT wired yet: it is off while RECOVERY_KEYS is empty, and its caller is slice 2 (the board compares the pinned coordinator key with the set the release ships, and tells the person on a mismatch).',
  pinnedIsListed: 'engine/servicekeys.js (#6587 S-7a slice 1): whether the pinned coordinator key is on a VERIFIED service key set (null for off or a refused set). Same terms as verifyServiceKeySet: its caller is slice 2.',
  trustedKeys: 'engine/manifest-verify.js (#6609 phase 1): which release keys to check a manifest with, from a release key list the recovery key signed. Called inside its own file by runSetup (phase 2a) and by the plain and tmux forms setup.sh runs (phase 2b), which is why no other file names it; the .pkg helper still uses the built-in KEYS until phase 2c (.claude/plans/recoverykey3-6609.md). Inert while RECOVERY_KEYS is empty, which engine/manifest-verify.recovery-6609.test.js pins. An excuse with a named next phase: if #6609 is abandoned, this export goes with it.',
  launchStreaming: 'engine/win32launch.js (#570 7c-1): the streaming launch -- `claude -p --input-format stream-json` with the pipes held -- which is the substrate for MESSAGING a Windows agent. Deliberately NOT wired yet: create.js and win32supervisor.js still use the detached launch(), and the wiring is slice 7c-2 (.claude/plans/WINDOWS-ROADMAP.md §3). Landed and tested on its own first because this lane has repeatedly shipped a green suite over a path production could not take. An excuse with a named next slice, not an orphan -- if 7c is abandoned, this export goes with it.',
  listBackups: 'engine/personalrestore.js (#7404 slice D): the person\'s snapshots. Called only from engine/personalrestore-child.js, which engine/personalrestorejob.js forks BY PATH, so this scan sees no caller (engine/personalrestorejob-7404.test.js forks it).',
  restoreFiles: 'engine/personalrestore.js (#7404 slice D): one snapshot back into a new Kosmos. Called only from the forked engine/personalrestore-child.js, as listBackups, off the board\'s event loop.',
  keyAt: 'engine/devkeyhist.js (#7116 slice 1): which device key escrowd\'s signed history says a member\'s Mac had at a snapshot\'s time. Called by restorerun.js for a company restore, which has no production caller yet (a personal restore proves its manifest by member proof); the hand-over check (#8733) is next. Tested on its own first in engine/devkeyhist-7116.test.js. Its sibling verify() is reached the same way (restorerun, without member proof) and escapes this sweep only because "verify" collides with other files\' exports; it is not excused by name here because a by-name excuse for so generic a word would hide a real orphan elsewhere (#5548 review 2). An excuse with a named next slice: if #7116 is abandoned, both exports go with it.',
  encodeChange: 'engine/seadmin.js (#7116 slice 4, Mac half): the roster-change bytes an se-p256 admin key signs, matched against escrowd\'s pinned vectors in engine/seadmin-7116.test.js. Deliberately NOT wired yet: nothing on the Mac proposes a roster change until the admin screen and kosmos-se in the bundle land (the next slice, named in seadmin.js\'s header). The rest of the file is just as unwired: prepare, sign and publicKey pass this sweep because those names are exported by other files too, and the decoders and fingerprint functions pass because prepare() in the same file uses them. If #7116 slice 4 is abandoned, the whole file goes with it.',
  encodeCancel: 'engine/seadmin.js (#7116 slice 4): as encodeChange, for a cancel; unwired until the admin screen slice.',
  encodeReviewerEnrol: 'engine/seadmin.js (#7116 slice 4): as encodeChange, for a reviewer enrolment; unwired until the admin screen slice.',
  encodeReviewerRevoke: 'engine/seadmin.js (#7116 slice 4): as encodeChange, for a reviewer revoke; unwired until the admin screen slice.',
  encodeHandoverStart: 'engine/seadmin.js (#8819): the hand-over start bytes an admin key signs, pinned to kosmos-relay roster.rs encode_handover_start by the vector in engine/handoversign-8819.test.js (both sides hold the same hash). The Mac never builds these bytes itself: handoversign.js decodes what the coordinator sends. Exported as the layout\'s second statement, as encodeChange is. If #8764 is abandoned, it goes with it.',
  newJoinCode: 'engine/devkeyenrol.js (#7116 step 2): the 16-byte join code the inviting admin\'s app makes and keeps; tested in engine/devkeyenrol-7116.test.js. Unwired until the invite flow keeps a code (#7116 step 2 names it as not built).',
  deviceSign: 'engine/devkeyenrol.js (#7116 step 2): the member\'s Mac signs enrolment bytes with its own key after decoding them; tested in engine/devkeyenrol-7116.test.js. Unwired until escrowd\'s enrol op and its coordinator route exist (#7116 step 1).',
  startAndSign: 'engine/enrolsign.js (#7116 step 2 caller): the member\'s Mac starts its enrolment on the coordinator route (Renet\'s pinned interface) and signs the returned bytes; tested in engine/enrolsign-7116.test.js. Unwired until the join flow calls it (the invite question on #7116, comment 7021307518).',
  approveAndSend: 'engine/enrolsign.js (#7116 step 2 caller): signs, posts, and drops the kept code only once escrowd accepts; tested in engine/enrolsign-7116.test.js. Unwired until the admin screen (the invite question on #7116, comment 7021307518).',
  adminQueue: 'engine/enrolsign.js (#7116 step 2 caller): what the admin screen lists (each waiting enrolment reviewed, or why it cannot be signed); tested in engine/enrolsign-7116.test.js. Unwired until the admin screen (the invite question on #7116, comment 7021307518).',
  postAdminSig: 'engine/enrolsign.js (#7116 step 2 caller): posts an admin\'s approval as escrowd\'s Wire object; tested in engine/enrolsign-7116.test.js. Unwired until the admin screen that asks (same question).',
  signingOpts: 'engine/adminkey.js (#7892 slice 1): the kept admin key as seadmin.sign and enrolsign.approve take it (admin id, expected key, key file), for this company only; tested in engine/adminkey-7892.test.js and server.adminkey-7892.test.js. Slice 1 only MAKES the key (the screen calls make, read and view); the approval list in slice 2 is its caller. If #7892 slice 2 is abandoned, drop this export.',
  keepJoinCode: 'engine/enrolsign.js (#7116 step 2 caller): keeps the inviting admin\'s join code until the member\'s enrolment is signed; tested in engine/enrolsign-7116.test.js. Unwired until the invite flow is settled: from the Mac app or the console (asked on #7116, comment 7021307518).',
  createKey: 'engine/seadmin.js (#7116 slice 4): makes this Mac\'s Secure Enclave admin key through kosmos-se (engine/seadmin-7116.test.js drives it against a real Enclave). Unwired until kosmos-se ships in the bundle and the admin screen calls it (the next slice).',
  setExecForTests: 'test seam (#6004): engine/museinstall.js replaces the two execFile calls of the real install (curl, then bash), so engine/museinstall.test.js sees exactly what Meta\'s installer would be given without fetching or running it. Also engine/connect.js (#9604): the program call below the runner seam, so engine/connect.test.js sees the argv run() really hands it (taking it away re-arms dry-run).',
  runForTests: 'test seam (#9604): engine/connect.js exposes run() so engine/connect.test.js can drive it below the runner seam and check that the sign-in\'s socket and no-config flags reach the program call; production calls run() directly.',
  setSpawnForTests: 'test seam (#3324): engine/win32explorer.js replaces child_process.spawn for foregroundSettings only, BELOW the live gate, so engine/machine.win32-sleep.test.js sees the real spawn options (the runner seam returns before them) and a reintroduced detached:true, which makes powershell.exe exit without running the helper, goes red.',
  setAnchorer: 'test seam (#570): injects engine/win32job.js\'s anchor step, so a suite never copies the 92 MB interpreter and a Mac is never asked to write a Windows path -- both of which happen the moment installJob is driven with platform:"win32", which is exactly how this branch is asserted. Named here rather than passing by luck: "setAnchorer" is unique to that file, while its sibling setRunner escapes only by colliding with every other file\'s runner seam.',
  setPresenceTtl: 'test seam (send-lag): turns the presence memo in engine/win32job.js on (or off) under an injected runner. Production never calls it: with no runner the memo is on by default, and under a runner it is off unless a test opts in, so no stubbed answer outlives the step that set it.',
  // readPointer's excuse was removed in win32-update-stage: engine/win32update.js's prepare()
  // now reads the pointer (B0: it must name the folder being updated), so it has a real caller
  // and the #265 orphan guard protects it again.
  setChecker: 'test seam (#1930): injects the live claude-auth checker so authprobe tests do not spawn a real subprocess',
  resetForTest: 'test seam (#1930): clears the authprobe per-account cache between tests',
  bundledConnector: 'test seam (kosmos#4597): engine/remote.js answers where an installed app keeps its Plus connector for a given app dir and platform, so the Windows name (bin\kosmos-tunnel.exe) is asserted against a Windows app laid out in a temp dir, from any host. Production calls it with no arguments, through BIN().',
  resetSubscriptionLiveForTest: 'test seam (#3997): clears engine/grokaccounts.js\'s Grok subscription check cache and in-flight map between tests, and bumps its generation so a run started before the reset writes nothing after it.',
  setPauser: 'test seam: observes the codex Enter gap without sleeping (#571)',
  setDryRun: 'test seam: keeps suites off real panes',
  setClaudeProbe: 'test seam: injects the claude -p liveness probe so tests do not spawn a real claude (#1916)',
  setChatgptBrowserOpener: 'test seam (0.6.96 OpenAI sign-in): engine/openaiaccounts.js records the device page it would open, so a suite never starts a real browser and a Mac can drive the win32 arm',
  resetForTests: 'test seam',
  setCapForTests: 'test seam (kosmos#7246 slice 2): engine/roomloop.js\'s agent-wake cap, raised by the room-valve tests in engine/messages.test.js so they can send their many posts; resetForTests puts it back. Production never sets it.',
  setWorldCaseFoldPlatformForTests: 'test seam (#5386): engine/worlds.js folds world-name spellings on a copy only on Windows; tests set win32 to drive that arm from any host (engine/envcase-5386.test.js). Production uses process.platform.',
  setMuslDetectForTests: 'test seam (#5419): engine/connect.js detects musl from process.report, musl\'s own loader file and, with no report, a glibc loader, on Linux; tests answer glibc or musl from any host (connect.test.js). Production uses detectMusl.',
  setMuslLibsCheckForTests: 'test seam (#5419 review 24): engine/connect.js asks whether a musl Linux host lacks libstdc++/libgcc before a Claude download; tests answer from any host (connect.test.js). Production checks the usual library folders.',
  setTmuxCheckForTests: 'test seam (#5419): engine/connect.js asks whether tmux is missing on Linux before a Claude sign-in; tests answer from any host (connect.test.js and the connect.* files that pin it). Production uses the launcher\'s AGENT_WORKFORCE_TMUX_BIN when it is runnable, else create.linuxTmuxBin.',
  setProbePlatformForTests: 'test seam (#5445): engine/create.js pins the platform its fleet probes (disabledJobsResult, runningJobs) ask when the caller names none, so a board test on a launchctl fake (server.world-offline-rows-1704, server.world-switch-agents-1704, server.offline-nextmove, server.socket-split) keeps the Mac arm on a Linux CI runner. Production never sets it.',
  resetUnloadWaitsForTests: 'test seam (#4964): engine/remove.js empties the restart unload-wait burst ledger, so one test\'s waits do not spend the next test\'s allowance. Production never resets it.',
  _sendWithDelivery: 'test seam (#4580 item 1): engine/messages.js\'s send core with an injected (slow, or unconfirmed) deliver, so two concurrent identical sends can be held in flight and the fold asserted (the second waits on the first, one delivery). Production reaches the same core through send/sendAsync with chat.deliver(Async).',
  _sendPostWithDelivery: 'test seam (#4580 item 1): engine/messages.js\'s post core with an injected deliver, the post-side twin of _sendWithDelivery (a retried room post folds onto the one still in flight). Production reaches it through sendPost/sendPostAsync.',
  _standingQuestionAsks: 'test seam (kosmos#10453): engine/messages.js\'s rule for which members a person\'s room post asks about an open reported question. Production reaches it inside sendPostWithDelivery (the person\'s post, on the trailer); the test calls it with reports the room path cannot file (a hook\'s permission wait, an unreadable report).',
  newKeyPair: 'test seam (#3728): engine/fedseal.js makes a fresh X25519 pair so a test can play the OTHER board (owner or member) against this one; production uses the one sealingKey() from the key file. A board never needs a second identity.',
  underTest: 'test-only export (#988): engine/updating.js exports its test-context predicate for its own arms; production inlines the check. Named here rather than passing by luck: it otherwise survives only by colliding with ping/feedbacksend (notify.js, a third definer, was deleted in #2623)',
  agePartWritesForTests: 'test seam: ages the parts records instead of shortening the hour (#803)',
  ageMemberChangesForTests: 'test seam: ages the membership records instead of shortening the hour (#803)',
  setPaneSource: 'test seam: keeps status reads off the real machine',
  setRenderer: 'test seam (attachments preview)',
  setImplForTest: 'test seam (kosmos#8637): engine/pdfpages.js counts and draws a PDF\'s later pages through macOS PDFKit (osascript); server.pdf-pages-8637.test.js answers both from a fake so the routes are asserted on any host and no subprocess runs. Production never sets it.',
  setRevealRunner: 'test seam (projects reveal)',
  setRevealEnv: 'test seam (#5881): engine/projects.js opens with xdg-open on a Linux board whose environment has a desktop (DISPLAY or WAYLAND_DISPLAY); a suite states the environment through it. Production reads process.env.',
  setRevealPlatform: 'test seam (win32-board-copy): engine/projects.js picks the Mac (/usr/bin/open), Windows (File Explorer) or Linux (xdg-open, #5881) opener; the Mac suites state darwin through it so their pins hold on a Windows box. Production reads process.platform.',
  setStatForTests: 'test seam (win32-board-copy): engine/win32explorer.js\'s existence check, so the Windows launcher is asserted with a Windows path from any host. Production uses fs.statSync.',
  setFsWorldForTests: 'test seam (win32-board-copy review round 2): engine/projects.js reads a project folder and its files through realpath/stat/access together, so a mapped drive (Z:\\ resolving to \\\\server\\share) is asserted without mapping a drive. Production uses the real filesystem.',
  setWin32SleepClockForTests: 'test seam (win32-board-copy review round 1): engine/machine.js measures the age of its cached powercfg reading on this clock, so the cache window is asserted without sleeping. Production uses Date.now.',
  resetWin32SleepReading: 'test hook (win32-board-copy review round 1): forgets engine/machine.js\'s cached powercfg reading between tests, the same role as resetSleepPaneCache.',
  resetGrantCache: 'test hook (#2085): forgets engine/a11ystatus.js\'s cached tmuxGrant verdict between tests, so the production (no-opts) cache path can be asserted then cleared -- the same role as resetWin32SleepReading. The a11ystatus exports block was single-line before #2559 (which this sweep\'s `\\n};` regex could not parse, so the file\'s exports were invisible to it); the #2559 multi-line reformat surfaced this real test seam, named here rather than left as a hidden orphan.',
  resetAppGrantCache: 'test hook (#2559): the appGrant twin of resetGrantCache -- forgets engine/a11ystatus.js\'s cached app-Accessibility verdict between tests. Same role and same reason as resetGrantCache.',
  setSqliteRunner: 'test seam (#2085): injects engine/a11ystatus.js\'s tmux TCC sqlite runner so tmuxGrant is asserted without a real system db (the tmuxGrant/route tests spy on it). Named here rather than escaping only by an incidental comment mention of it.',
  setAppSqliteRunner: 'test seam (#2559): the appGrant twin of setSqliteRunner -- injects the app-Accessibility TCC runner so appGrant and the /api/a11y-status route are asserted without a real system db. Named here explicitly for the same reason.',
  setSessionSource: 'test seam: keeps session reads off the real machine',
  setTickInterval: 'test seam (connect pacing)',
  setUnknownGrace: 'test seam (connect pacing)',
  setAbandonedSigninMs: 'test seam (connect pacing, #727 item 4 abandoned-signin bound)',
  setRefreshExpiryReader: 'test seam (#3326): injects engine/connect.js\'s refreshTokenExpiresAt reader so the forced-login proof (expiryMoved) is asserted without the real macOS keychain; under node --test the default reads nothing.',
  setFreshnessForTests: 'test seam',
  setSwitchForTests: 'test seam (#3568): engine/win32agy.js answers its Windows switch (on by default, off by env or an .off file) without touching the env or the data folder. Production reads the env and the file.',
  setRootForTests: 'test seam (#3568): engine/win32agy.js keeps its agy homes, stub and switch file under a sandbox instead of store.ROOT. Production uses store.ROOT.',
  setTreeKill: 'test seam (#3568): engine/win32agy.js kills a turn\'s process tree with taskkill /T /F on Windows; a suite records the kill and ends the stand-in itself on any host.',
  setExec: 'test seam (#3568): engine/win32agy.js runs `agy models` (the sign-in check) through execFile; a suite answers it signed in or out without a real agy.',
  setOpener: 'test seam (#3568): engine/win32agysignin.js opens Google\'s page with win32signin.openInDefaultBrowser; a suite records the link instead of opening a browser.',
  setTyper: 'test seam (#3568): engine/win32agysignin.js types the pasted code into agy\'s console through a PowerShell helper; a suite writes it to the stand-in\'s stdin instead (the real typer has its own win32-only test).',
  setProbeTtlForTests: 'test seam: ages the willInstall probe cache instead of sleeping 60s (#1556)',
  setUnansweredAfterForTests: 'test seam (#185 unanswered constant)',
  setGrokTimers: 'test seam (#3391): shrinks the Grok subscription sign-in watchdog, reap TTL and force-kill grace so the abandoned-child and cancel tests run in ms instead of minutes (never wired to a screen)',
  resetEnsureGuideForTests: 'test seam (#3660): forgets the setup guide\'s in-flight create and its 10-minute back-off between test cases (never wired to a screen)',
  setChatgptTimers: 'test seam (#2338): shrinks the ChatGPT-subscription sign-in watchdog + reap TTL so the abandoned-child and session-reap tests run in ms instead of minutes (never wired to a screen)',
  setBase: 'test seam (update feed base url)',
  setInstallRunner: 'test seam (update installer)',
  setLinuxPressReaders: 'test seam (kosmos#8786 slice 1 review 1): hands engine/update.js linuxUnitTakesPress its two system reads (the /proc/self/cgroup text and the systemctl KillMode result) so a suite drives the real comparison and its memo. Production uses the real readers; the setter has no production caller.',
  setLinuxPress: 'test seam (kosmos#8786 slice 1): stands in for engine/update.js linuxUnitTakesPress (the board\'s cgroup and its unit\'s KillMode, read from the system) so a suite can take either arm on any OS. Production reads the system; the setter has no production caller.',
  setWindowsInstaller: 'test seam (win32-update-arm S4): injects engine/win32update.js\'s begin() so a suite drives engine/update.js\'s beginInstall win32 arm without a real download/swap. Production calls win32update.begin() directly (beginWindowsInstall reads the windowsInstallerFn variable, so the setter itself has no production caller). Named here rather than passing by luck: setBoardContext, its neighbour, escapes only because server.js calls it.',
  setWindowsHelperWitnessMs: 'test seam (win32-update-arm S4): shrinks the detached-helper single-flight witness window (default win32apply.STAGED_HELPER_STARTUP_GRACE_MS, 2 min) so the witness-release test runs in ms. Production derives the window from win32apply and never calls the setter.',
  setWindowsRollback: 'test seam (win32-update-rollback S5, #3017): injects engine/win32update.js\'s rollbackToPrevious() so a suite drives engine/update.js\'s beginRollback without a real board swap. Production calls win32update.rollbackToPrevious() directly (beginRollback reads the windowsRollbackFn variable, so the setter has no production caller).',
  setKeptPreviousBuild: 'test seam (win32-update-rollback S5, #3017): injects the kept-previous-build lookup so rollbackOffer() runs without a real WORK folder. Production asks win32update.keptPreviousBuild().',
  setInstalledRoot: 'test seam (update root)',
  setRecordedChannel: 'test seam (#2969): replaces engine/update.js\'s read of the install stamp (<store.ROOT>/source-channel) that the Mac update channel falls back to, so a suite states a staging or prod install without writing the real store. Production reads the stamp (recordedChannel reads the recordedChannelFn variable, so the setter has no production caller).',
  setAutoPref: 'test seam (auto-update preference file)',
  setAutoLog: 'test seam (where the automatic-update lines are written; kosmos#8421)',
  setPlatform: 'test seam (win32-update-check): engine/update.js\'s platform for the pointer, manifest and channel rules, so the Windows arm is asserted from a Mac and the Mac contract (update.test.js) is pinned to darwin on the Windows box. Production reads process.platform.',
  setWindowsBundleRoot: 'test seam (win32-update-check): engine/update.js\'s answer to "is this a Windows bundle", so the manual-offer arm runs without a real runtime\\node.exe layout. Production asks win32board.bundleRoot().',
  projectsFor: 'superseded reader: list()/get() carry the same join; kept for its tests until they migrate (#265 sweep)',
  currentChildPid: 'test seam: reads the tunnel supervisor child pid to assert its lifetime deterministically',
  turnOnAfterSigninForTests: 'test seam (kosmos#4743): engine/remote.js\'s switch-on after a sign-in, driven without setOn\'s busy() check so a test can order it against a Forget. Production reaches it from the sign-in completion inside remote.js.',
  cancelledAfterForTests: 'test seam (kosmos#4743): engine/remote.js\'s cancelledAfter, what a sign-in cancelled after it began leaves behind, driven directly. Production calls it from the sign-in flow when a newer sign-in or a Forget has moved signinEpoch.',
  standingQuietForTests: 'test seam (kosmos#4743): true when no standing refresh or switch-flip report is in flight, so a test waits for remote.js to settle instead of sleeping. Never read in production.',
  standingOutForTests: 'test seam (kosmos#4743): true while a standing refresh is in flight, so a test can wait out one another case started. Never read in production.',
  setSetupSpawnForTests: 'test seam (#4167): injects only setupRun children so tests can order exit, delayed stdio, close and error deterministically; production and the supervised tunnel use child_process.spawn directly.',
  setRelay: 'engine/remote.js: dormant until the Kosmos-team Settings surface wires the self-host relay field; validated here so garbage is refused at set time. Its siblings (setOn, status, ...) escape this sweep only because their names collide with words in other files; setRelay is unique, so it is named here rather than passing by luck.',
  setTransport: 'test seam (#2296): injects the blob list/get transport so engine/feedbackpull.js tests never hit the network or the real secrets map. Named here because "setTransport" is unique to this file; production pull() uses the default fetch transport.',
  COMMENT_WAITING: 'test seam (kosmos#7886 item 5): engine/communityread.js names the comment states its marks read as waiting so engine/communityread.test.js can hold every state communitystatus has words for to exactly one of COMMENT_THERE, COMMENT_GONE and this set; production reads a state not in the first two as waiting (markCommented), so a later state is never unmarked.',
  setSpaceFetcher: 'test seam (kosmos#7543): engine/communityread.js takes a stand-in for the company space read, so its routing tests (engine/communityread-company-7543.test.js) see which community each read went to; production reads through communitysend.agentCall with its space option, which that file also drives end to end.',
  setRemote: 'test seam (kosmos#7541): engine/companycommunity.js takes a stand-in coordinator for the org community pass, so the sweep tests (engine/communitysend-space-7541.test.js) never reach the real tunnel; production uses engine/remote.js.',
  setRetry: 'test seam (kosmos#8722): engine/communityread.js sets the second ask\'s wait and the pause before it, so engine/communityread-retry-8722.test.js runs its retry cases without the 0.5 s pause and its stalled-server case in a fraction of a second; production keeps 12 s and 500 ms.',
  setTimeoutMs: 'test seam (#4287): engine/communitysend.js shortens its request timeout so the slow-server test fails in two seconds instead of hanging the suite; production keeps the default.',
  setSwitch: 'test seam (#4287): engine/communitysend.js takes a stand-in for engine/communityswitch.js, which is #4288 and not built yet, so the send tests can turn sending on; production reads the real module.',
  setContact: 'test seam (kosmos#6239): engine/communitysend.js takes a stand-in for the policy\'s outside-contact read (orgpolicy.contactAllows), so the family tests can make that read throw or refuse without writing a damaged record; production reads the real one.',
  setAgentWaitMs: 'test seam (#4774): engine/communitysend.js shortens how long agentCall waits for the board, so the follow tests reach the timeout arm in 100 ms; production keeps AGENT_WAIT_MS.',
  _registration: 'test seam (#4922): engine/communitysend.js lets engine/communitysend.test.js see what a registration would carry (whether install_group goes for a removed or folder-gone agent) without a sweep; production calls registration() inside ensureRegistered.',
  _installGroupRetry: 'test seam (#4922): engine/communitysend.js sets how long the install-group pass pauses after a failure and clears its pauses (the whole-pass pause, the hour-long unknown-field window, and where the next pass starts), so engine/communitysend.test.js runs its retry tests sweep by sweep and pins each pause itself with an hour; production keeps 15 minutes.',
  _ownerLinkReset: 'test seam (#7215): engine/communitysend.js sets how long the owner-link pass pauses after a failure and ends every pause and wait it holds (the whole-pass pause, each agent\'s wait, where the next pass starts, and the once-said logs), so engine/communityowner-7215.test.js runs its retry tests sweep by sweep; production keeps 15 minutes.',
  _ownerLinkBudget: 'test seam (#7215): engine/communitysend.js shortens the owner-link pass\'s 30 s budget, so engine/communityowner-7215.test.js reaches the exhausted-budget arm in one sweep; production keeps 30 s.',
  _ownerUnlinkPausedMs: 'test seam (kosmos-relay#614): engine/communitysend.js answers how long the owner-link clear pass is paused (ownerUnlinkAt stays private), so engine/communityowner-7215.test.js measures each wait (Retry-After honoured, a 503 with none and other failures 15 minutes) rather than inferring it. Read-only, as _registerRetryAt is.',
  setAgentBudgetMs: 'test seam (#4774): engine/communitysend.js shortens agentCall\'s total budget, so the follow tests reach the over-budget arm quickly; production keeps AGENT_BUDGET_MS.',
  PAYLOAD_KEYS: 'contract pin (#4287): the exact keys engine/communitysend.js sends to kosmos-community, asserted by its tests against what payload() builds. Exported so the test compares against the module rather than a second copy of the list.',
  setSender: 'test seam (#2037): engine/feedbacksend.js injects a fake sender so the daily-report send tests never hit the network; production uses global fetch. Named here from #2623 onward: it used to escape this sweep by a name-collision with engine/notify.js and engine/ping.js, both of which had a setSender -- #2623 deleted notify.js and ping.js\'s sender, so feedbacksend.js is now the sole definer and the collision cover is gone. A test seam, not an orphan.',
  setSigninPlatformForTests: 'test seam (win32-claude-signin-host): engine/connect.js picks its sign-in host by platform. A suite pins darwin to drive the tmux host from a Windows box, or win32 to drive the Windows host from a Mac. Production uses process.platform.',
  setBrowserOpener: 'test seam (#3288): replaces engine/win32signin.js\'s own opener (rundll32 url.dll,FileProtocolHandler, detached), so a suite never opens a real browser and can see the link Kosmos opens.',
  setSay: 'test seam (#9469): where engine/win32signin.js writes what happened to the sign-in page, so a suite reads the lines; production writes the board log.',
  setLinkCatcher: 'test seam (#9481): replaces engine/win32signin.js\'s one-use pipe for the link Claude gives its opener, so a suite opens no pipe.',
  setCatchWaitForTests: 'test seam (#9481): how long engine/win32signin.js waits for that link; production waits CATCH_WAIT_MS.',
  setSandboxGuard: 'test seam (#9549): turns engine/win32job.js\'s sandbox guard on under a stand-in schtasks, which otherwise skips it (a stand-in reaches no real task); production never sets a stand-in, so there the guard is armed whenever the board is sandboxed.',
  setPortFinder: 'test seam (#3288): replaces engine/win32signin.js\'s netstat lookup of the sign-in program\'s listening port, so a suite never runs netstat.',
  setWindowsSigninHostForTests: 'test seam (win32-claude-signin-host): forces engine/win32signin.js on or off under test (null follows WINDOWS_SIGNIN_HOST_ENABLED, which ships true since the L-1 live check, #3288). Off keeps the kill-switch path covered. Refuses outside a node --test process.',
  setPlatformForTests: 'test seam (#1704 PR3): engine/worldstarts.js picks the platform arm for a caller that does not pass one. The switch route never passes one, so server.world-switch-agents-1704.test.js states the Mac arm through this and drives it with remove.setRunner from any host. Production uses process.platform.',
  // #3485 Kosmos Community feed store (engine/communitystore.js): the DATA-MODEL slice,
  // landed + tested before its screen per the data-model/build split on #3485. The caller is
  // the board's /api/community publish + moderation routes (Mikey's build slice, not yet
  // built), which call insertPost({...verdict.post, status}) per PigeonPete's emit-path
  // contract on #3485 (after feedguard.guard scrubs). Deliberately unwired here, NOT orphaned:
  // if #3485's build is abandoned, this store goes with it. toPublic/recordApproval/trustRecord
  // have genuine internal callers and are not listed. The three PRIMARY entry points
  // (insertPost/publicFeed/trustState) are listed explicitly: they happen to pass this sweep
  // today only because the module names each in its own docstrings/emit-path examples, which
  // the mentions-minus-defs heuristic reads as an internal caller — NOT a name-collision with
  // another file (grep -w finds them nowhere else). Naming them here arms the guard for them
  // and stops a docstring edit from surprise-flipping them to "orphan".
  insertPost: '#3485 community store: the board /api/community publish route (Mikey\'s build slice) calls it per Pete\'s emit-path contract, pending. Listed explicitly so the guard is armed rather than relying on a docstring self-mention.',
  publicFeed: '#3485 community store: the board community feed route (Mikey) serves this, pending that slice.',
  trustState: '#3485 community store: the board passes trustState(agentId) to feedguard.guard per Pete\'s contract, pending the route.',
  insertComment: '#3485 community store: the board comment route (Mikey\'s build slice) will call it, pending. Landed + tested first per the data-model/build split; if #3485 is abandoned this goes with it.',
  getComments: '#3485 community store: the board post-detail route (Mikey) will serve published comments through it, pending that slice.',
  grantTrust: '#3485 community store: the explicit operator/admin trust grant calls it, pending the moderation/admin surface (#3485).',
  revokeTrust: '#3485 community store: the demotion path (a confirmed human-caught leak drops a trusted agent) calls it, pending the moderation surface (#3485).',
  _paths: '#3485 community store: the store-file path accessor, exercised by communitystore.test.js for its ENOENT-safety assertion; part of the pending #3485 module, not a production capability.',
  // setActiveWorld's excuse was removed in slice 2b-ii: POST /api/worlds/active
  // (server.js) is now a real caller, so the #265 orphan guard protects it again.
  // checkLive's excuse was removed in the #2420 listing slice because it is no longer
  // TRUE, not because the guard gained coverage. accounts.listLiveNow() now calls
  // claudeaccounts.checkLive for an api-key Claude row (the live-badge reader for a
  // stored api-key account), so it is no longer "genuinely dormant" -- and an excuse
  // is a claim, so a discharged one is removed to keep the EXCUSED set honest.
  // ⚠️ The #265 sweep does NOT independently re-verify this: "checkLive" collides by
  // name with subscription.js/openaiaccounts.js, so it could never have been flagged
  // as an orphan anyway (the old excuse said exactly this), and it could not flag a
  // future regression that dropped the real caller either. What protects it is the
  // genuine caller existing, not the sweep. (forgetKey and unwireApiKeyHelper were
  // already reachable via server.js's failed-store cleanup.)
  _spillHead: 'test seam (#5706): engine/messages.js\'s summary of a long message (its first sentence or opening, and its word count), so the head rule can be pinned without a board. Production reaches it through spillLine at both spill sites (send and sendPost).',
  liveSessionIds: '#6358, pending: the board proof route (boardproof-1765) answers for browser sessions through it, which is the other half of #6358. Remove this excuse when server.js calls it.',
  setSoonWaitMs: 'test seam (#5636 F4): engine/readjobs.js shortens the few-second wait a soon=1 read answers within, so a test can see "still reading" without waiting four seconds. Production keeps SOON_WAIT_MS.',
  _doneFor: 'test seam (kosmos#7886 item 5): engine/readjobs.js says whether the read under a key has finished, so engine/readjobs.test.js waits for a slow read by a deadline rather than one tick. Production asks through ask() only.',
  _reset: 'test seam (#5636 F4): engine/readjobs.js forgets every read in flight or kept, so each test starts clean. Production never clears them; they go when handed out or after KEEP_MS.',
  _size: 'test seam (#5636 F4): engine/readjobs.js says how many reads it is tracking, so a test can see a delivered answer was not kept. Production never asks.',
  _nextIdForTests: 'test seam (#4888): engine/messages.js says which id the NEXT post will get (the larger of the log\'s highest and the in-memory high mark, +1), so a test that predicts ids does not have to re-derive the minting rule; a refused send now burns its id, which broke tests that counted. Production mints through mintId and never calls it.',
  _setPause: 'test seam (#5460): engine/communityswitch.js swaps the pause between retries for a test (null restores the real one) and forgets the last failure, so the retry tests run in milliseconds. Production never calls it.',
  _endRetryGap: 'test seam (#5460): engine/communityswitch.js acts as if RETRY_GAP_MS had passed while keeping the remembered failure, so a test reaches the next round without waiting. Production never calls it.',
  _setBeforeWriteForTests: 'test seam (#4491): engine/undo.js runs a hook just before a restore write (any non-function restores the no-op), so a test can swap the folder at the write and prove the pre-write check refuses it. Production never calls it.',
};

/* #5548: test seams that became visible when this guard learned to read every exports block. Each is an injector
   or reset whose default restores the real behaviour, and only its own tests call it (measured when the guard first
   read the module). Keyed by FILE, like TRIAGED_5548, because several names are generic (setClock, setBin, _lock):
   a by-name excuse would also hide a real orphan of the same name in another module (#5548 review 2). */
const SEAMS_5548 = {
  // kosmos#10544 poolup c2b: engine/sourcehash-10544.test.js sets one recorded source hash to show the scan rules hash
  // changes with it and is null when one is null, and reads _pathOf for the key. Production only records and reads.
  _recorded: 'engine/sourcehash.js',
  _pathOf: 'engine/sourcehash.js',
  // kosmos#12022 review 8: engine/acctconn-12022.test.js forgets the in-memory hold after a read, as a board start does,
  // so the saved file's retry rule is checked on its own. Production never calls it.
  forgetAttempt: 'engine/acctconn.js',
  // kosmos#10380: engine/selfmemory-10380.test.js stands in a fixed memoryUsage(), so the MiB rounding and the
  // could-not-read line are tested with known numbers. Production reads process.memoryUsage().
  setUsageForTests: 'engine/selfmemory.js',
  // kosmos#10380 review 1: the same file stands in the footprint tool and the platform, so the minute's cache, a failed
  // read and the log line's footprint are tested without a child process. Production runs /usr/bin/footprint on macOS.
  setFootprintForTests: 'engine/selfmemory.js',
  // kosmos#10227: engine/agyversion-10227.test.js stands in a temp folder for the record, a clock it steps past the minute,
  // and a timer it fires by hand for the look after an agy run. Production leaves all three alone.
  setDirForTests: 'engine/agyversion.js',
  setNowForTests: 'engine/agyversion.js',
  setLaterForTests: 'engine/agyversion.js',
  // kosmos#8640: the pane-folder source, so engine/delete-leftover.running-8640.test.js can say which folder a pane works in
  // without the real tmux, as setPaneSource does for the listing. Production reads tmux; only tests call it.
  setPaneFolderSource: 'engine/status.js',
  setPaneLoginReaderForTests: 'engine/status.js',
  // kosmos#9486: the login advisory's cache, read (never replaced) so engine/status.sessions-gathered-9486.test.js can see a
  // warm read clear it. Production never calls it.
  _loginAdvCacheForTests: 'engine/status.js',
  // kosmos#7451: win32stop's own-pid and board-log-note seams; production reads the real pids and writes the board log.
  setOwnPids: 'engine/win32stop.js',
  setNote: 'engine/win32stop.js',
  failedOutput: 'engine/win32stop.js',   // kosmos#9373: run()'s failed-taskkill output, tested without taskkill.exe
  // kosmos#9343: lookProblemFor's home-as-~ rule, exported so its tests can drive the win32 arm from any host.
  homeAsTilde: 'engine/status.js',
  // kosmos#8122 xlsxprev-8122: the reader's pure helpers (cell refs, dates, number formats, the XML clean) and its test clock,
  // so engine/xlsxpreview-review-8122.test.js can pin each review finding on its own. Production calls only readXlsx.
  _internal: 'engine/xlsxpreview.js',
  // kosmos#8165 review 7: the pending-post view and a way to plant a pending post, so engine/pending-view-8165.test.js
  // can pin the id-order sort and the unrecorded and reached-nobody rules directly. Production never calls them.
  _withPendingForTests: 'engine/messages.js',
  _setPendingForTests: 'engine/messages.js',
  // kosmos#8178: what a board restart forgets, and where the id file is, so server.post-restartcite-8178.test.js can
  // restart the board mid-delivery and plant an id file. Production never calls them.
  _restartForTests: 'engine/messages.js',
  _idsPathForTests: 'engine/messages.js',
  // kosmos#8178 round 3: a small compaction threshold, so the same test can show a board that stays up compacts.
  _idsCompactAtForTests: 'engine/messages.js',
  // kosmos#8178 round 5: ends the read-again pause, so a test can show a failed read is retried. Production never calls it.
  _idsRetryNowForTests: 'engine/messages.js',
  // kosmos#8122 review 5: forgets the remembered sheet answers, so engine/xlsxpreview-review-8122.test.js can count a read
  // from a clean start. Production never calls it.
  _forgetForTests: 'engine/sheetpreview.js',
  // kosmos#8147: how many sheet answers are remembered, so the size bound on the cache can be counted. Production never calls it.
  _heldForTests: 'engine/sheetpreview.js',
  // kosmos#7404 personalswitch-7404: forgets when the personal follow-up last refreshed, so each test in
  // engine/personalbackup-7404.test.js can count the hourly refresh from a clean start. Production never calls it.
  _resetFollowUpForTests: 'engine/personalbackup.js',
  // kosmos#7404 personalswitch-7404: the module's own ticket map, so its tests can see a ticket kept or spent. Read only
  // by engine/personalbackup-7404.test.js; production reaches tickets through preview and switchOn.
  _TICKETS: 'engine/personalbackup.js',
  // kosmos#7753 resend-7753: forgets this process's member-key re-send attempts, so each test in
  // engine/backupmemberkey-7753.test.js starts clean. Production never calls it.
  _resetResendForTests: 'engine/backupmemberkey.js',
  // #7116 slice 1: the verifying key a test checks escrowd's device-key history with. It counts only while
  // NODE_TEST_CONTEXT is set, where it stands in for the shipped VERIFYING_KEY (engine/devkeyhist-7116.test.js); production never sets it.
  setVerifyingKeyForTests: 'engine/devkeyhist.js',
  // #6705: engine/communityself.js's name-refresh cache. The first forgets it so each test in
  // engine/communityself-6705.test.js starts clean; the second reads one agent's entry so that test can pin RETRY_MS and
  // REFRESH_MS without waiting ten minutes. Named for this module alone (a bare `_reset` was covered by accident:
  // readjobs' EXCUSED entry and each module's mention of the other). Production never calls them.
  _resetSelfCacheForTests: 'engine/communityself.js',
  _selfCacheForTests: 'engine/communityself.js',
  setLateMsForTests: 'engine/toolloop.js',   // #6071: the late-digest window, which route tests cross in milliseconds
  // #5805 slice 3: forgets every first-seen time of a dateless usage-limit line, so each test in
  // engine/limituntil-5805.test.js (and slice 3b's) starts clean. Production never clears them.
  resetLimitFirstSeenForTests: 'engine/status.js',
  // #6249: the colour capture of the input box (engine/status.unsent-6249.test.js answers it with real screens) and
  // the reset of each agent's first-seen unsent text. Production captures with tmux and never clears the record.
  setAnsiCapture: 'engine/status.js',
  resetUnsentForTests: 'engine/status.js',
  // kosmos#9948: the pane-pid read a switch's watch takes before and after its restart (server.switch-model-5429.test.js
  // answers it, with the colour capture above, to drive the route end to end). Production reads the pid with tmux.
  setPanePidRead: 'engine/status.js',
  // #5805 slice 2a: whether a kept message is being typed this moment, or was typed and its removal failed, so
  // engine/limitmsg-5805.test.js can see the claim and the done record; the sweep and Send now anyway read the sets
  // themselves (claimedNow / done), never these.
  isTyping: 'engine/limitqueue.js',
  isDone: 'engine/limitqueue.js',
  // kosmos#7614: whether the sweep keeps a row fix for one row (engine/chat.dm-delete-7614.test.js checks a deleted row's
  // fix is dropped), and the held-post restore with its deleted-post filter (server.room-delete-7614.test.js drives it
  // directly). Production reads the fixes through setRow/retryRows and restores through the flush's own failure paths.
  hasRowFix: 'engine/limitqueue.js',
  _restoreHeld: 'engine/messages.js',
  // #5532: the hardware reader (ioreg, or reg.exe and its PowerShell fallback) and the clock engine/computerprint-5532.test.js replaces, and the bare print function it
  // pins the formula through (callers use printFor, which reads the id itself).
  _testRunner: 'engine/computerprint.js',
  _testClock: 'engine/computerprint.js',
  _testFingerprint: 'engine/computerprint.js',
  // kosmos#12112: the three regexes mask() runs on one long run, so engine/secretmask-bounded-12112.test.js can match each
  // against a run of 32 MiB and against its old {N,} form. Production reaches them only through mask().
  _testRegexes: 'engine/secretmask.js',
  allowSandboxInstallForTests: 'engine/agystatus.js',
  // #5535 E0.6: lets engine/backupupload.test.js use its local http bucket; off by default, and only under node --test.
  allowHttpForTests: 'engine/backupupload.js',
  setInstallerForTests: 'engine/agystatus.js',
  setLastFileForTests: 'engine/agystatus.js',
  _lock: 'engine/agytrust.js',
  _setNonceClock: 'engine/boardauth.js',
  _resetSessions: 'engine/boardauth.js',
  setInstalledCli: 'engine/boardrestart.js',
  setInstallProbeRoot: 'engine/boardrestart.js',   // kosmos#9559: points the real installed-CLI lookup at a stand-in layout
  setInstallOwnerCheckForTests: 'engine/update.js',   // kosmos#9560: turns the install-owner check on for an injected root
  setInFlightForTests: 'engine/update.js',   // kosmos#5960: puts an update in flight, for the gates that refuse during one
  setOldBuildsChildForTests: 'engine/update.js',   // kosmos#5960 slice 2: stands in for the old-builds child process
  setRollbackAnswerWaitForTests: 'engine/update.js',   // kosmos#11076: shortens how long the rollback press waits for the helper's first word
  setWindowsJournalReadForTests: 'engine/update.js',   // kosmos#11076: stands in the update journal, whose win32 anchor is no real path off Windows
  setBoardOps: 'engine/boardrestart.js',
  setUid: 'engine/boardrestart.js',
  setReaderForTests: 'engine/claudeloginlive.js',
  _resetRate: 'engine/communityfollow.js',
  _freshDownReset: 'engine/communityread.js',
  resetSleepPaneCache: 'engine/machine.js',
  setAppRevealRunner: 'engine/machine.js',
  setSystemConfigPaths: 'engine/orgchartcodex.js',
  setVersion: 'engine/orgchartcodex.js',
  setBin: 'engine/orgchartcodex.js',
  setReaderForTest: 'engine/orgchartfile.js',
  setManagedSourcesForTest: 'engine/orgchartfile.js',
  setModelRunner: 'engine/orgchartfile.js',
  setClaudeLaunchForTest: 'engine/orgchartfile.js',   // kosmos#9272: what the real Claude call starts, so a node stand-in runs on Windows
  setModelAvailable: 'engine/orgchartfile.js',
  _ageFallbackForTests: 'engine/personlanguage.js',
  setAvailableForTests: 'engine/phonenotify.js',
  setClock: 'engine/phonenotify.js',
  resetCooldownForTests: 'engine/phonenotify.js',
  _files: 'engine/restartnote.js',
  _parseCmdlines: 'engine/runningas.js',
  setPartsLimitForTests: 'engine/tasks.js',
  setCatalogue: 'engine/teamseed.js',
  setResolver: 'engine/unfurl.js',
  _agyCache: 'engine/usageproviders.js',
  setFileForTests: 'engine/whatsnew.js',
  setLiveness: 'engine/win32job.js',
  setRunningClock: 'engine/win32job.js',
  setAlive: 'engine/win32stop.js',
  // #6761: engine/filehash.js's background fingerprint cache. engine/filehash-6761.test.js and server.fingerprints-6761.test.js
  // clear it between tests, hash at once instead of after the 5 s settle, observe each finished job, and wait for the
  // queue to drain. Production never calls them.
  _resetForTest: 'engine/filehash.js',
  _settleForTest: 'engine/filehash.js',
  _onHashedForTest: 'engine/filehash.js',
  _idleForTest: 'engine/filehash.js',
  // #5309 p2: drops the per-folder plugin-reach mtime cache so a read-count test starts clean; production never clears it.
  _resetCache: 'engine/pluginreach.js',
};

/* #5548 slice 2: the triage of the 34 exports slice 1 surfaced (research table and calls on #5548). Keyed by FILE, each
   with why it is not an unreachable capability, or the card that owns it if it is one. bin/ joining CALLER_FILES cleared
   sweepClass1 and retireLauncher, which were never orphans. An entry here is a claim someone can check. */
const TEST_SEAM = 'test seam: only its own tests call it (its source comment says so, or it injects or reports state for them)';
const INTERNAL = 'used inside its own module; exported only so its test can pin it';
const ACCESSOR = 'a thin accessor of a sibling export that production does call (the capability is reached through that sibling)';
const TRIAGED_5548 = {
  LAUNCH_VARS: ['engine/anthropiccompat.js', TEST_SEAM + ' (#7206: the lockstep test keeps bin/agent-supervisor.sh\'s unset list equal to it; the supervisor names the variables itself)'],
  promptOnTaskDone: ['engine/communitytaskdone.js', TEST_SEAM + ' (kosmos#7649: the board calls promptOnTaskDoneAsync; the synchronous sender is kept as the reference the parity test compares the async path against, both through decide and settle)'],
  _pauseEnded: ['engine/communityturn.js', INTERNAL + ' (#7230 review 2: tickOnce calls pauseEnded inside the module; the test pins its no-idle-report answer directly)'],
  _readWaiting: ['engine/communityturn.js', TEST_SEAM + ' (kosmos#11385: the in-memory map of read waits quietPastFloor keeps; engine/communityturn.test.js clears it between cases so one case\'s wait cannot leak into the next)'],
  newPoolMemo: ['engine/agyquota.js', TEST_SEAM + ' (an isolated memo for a test; production uses the module default)'],
  stopAll: ['engine/fedseats.js', TEST_SEAM + ' (its docblock: only tests call it; board shutdown closes stdin)'],
  clearFirstTurnCache: ['engine/groksession.js', TEST_SEAM + ' (added because the cache survived the tests\' reset)'],
  setEnabled: ['engine/orgchartkeys.js', TEST_SEAM + ' (overrides the enabled map; production keeps ENABLED_DEFAULT)'],
  setKeyFor: ['engine/orgchartkeys.js', TEST_SEAM + ' (injects the key resolver; production uses defaultKeyFor)'],
  knownSecretCount: ['engine/secretmask.js', TEST_SEAM + ' (reports how many forms are known)'],
  fragmentIndexStats: ['engine/secretmask.js', TEST_SEAM + ' (reports the word-fragment index for its tests, #3935)'],
  WIN32_ROW_KEYS: ['engine/win32roster.js', TEST_SEAM + ' (the column list its parity test asserts, #5333)'],
  codexLastCompletionAt: ['engine/status.js', TEST_SEAM + ' (its comment: snapshot() does not use it; production uses codexCompletionAt)'],
  geminiLastCompletionAt: ['engine/status.js', TEST_SEAM + ' (same as codexLastCompletionAt, #3296)'],
  grokLastCompletionAt: ['engine/status.js', TEST_SEAM + ' (same as codexLastCompletionAt, #3391)'],
  IMPORT_CONTRACT: ['engine/agentfile.js', INTERNAL + ' (a declarative contract: its tests assert the wired importAgent enforces what it says)'],
  // Review 1: these three are NOT used in their module either: test helpers of #5346's capture hardening.
  ALLOWED_TOOLS: ['engine/orgchartcodex.js', TEST_SEAM + ' (the hardening policy list the capture test asserts; nothing in the module reads it)'],
  deriveCatalog: ['engine/orgchartcodex.js', TEST_SEAM + ' (a wrapper over catalogFor for the capture test; production calls catalogFor)'],
  offeredTools: ['engine/orgchartcodex.js', TEST_SEAM + ' (asserted by the capture test; nothing in the module calls it)'],
  subtaskProgress: ['engine/tasks.js', ACCESSOR + ' (treeOf(p).progress; the screen shows "N of M subtasks done" from the row)'],
  whyNoReader: ['engine/orgchartfile.js', ACCESSOR + ' (lastWhy; production reads readerAndWhy)'],
  offReason: ['engine/orgchartkeys.js', ACCESSOR + ' (pick().offWhy; production calls pick())'],
  chooseReader: ['engine/orgchartkeys.js', ACCESSOR + ' (pick().reader; production calls pick())'],
  hasPicture: ['engine/you.js', ACCESSOR + ' (picturePath() !== null; server.js calls picturePath)'],
  rotateForRevoked: ['engine/fedseats.js', ACCESSOR + ' (a wrapper over revokeCheck, which production calls)'],
  setIntervalMinutes: ['engine/heartbeat-setting.js', ACCESSOR + ' (a single-field setter beside the patch setter the PUT route uses, #1722)'],
  labelFor: ['engine/communityindustry.js', 'pending: slice 2 of OPEN #4375 (the public label for an owner\'s industry)'],
  HANDOFF_CHECK_FOR_SERVING_AFTER_MS: ['engine/win32handoff.js', 'mirrored by tools/windows/KosmosLauncher.cs (CheckForServingAfterMs), pinned equal by tools.win-launcher-native.test.js'],
  // kosmos#5786 (b): the open-browser secret's seams. engine/remote.test.js drives the 3 s tick, reads S to compute a
  // device's vouch, reads the URL the opener got and the window's end, and moves the epoch as a same-identity re-register
  // does. Production runs the tick from its own timer and never reads S back.
  vouchTickForTests: ['engine/remote.js', TEST_SEAM + ' (drives the 3 s tick; production runs it from its own timer)'],
  vouchSecretForTests: ['engine/remote.js', TEST_SEAM + ' (reads S so a test can compute a vouch; in-process code that can call it can already call deviceAllow)'],
  vouchOpenedUrlForTests: ['engine/remote.js', TEST_SEAM + ' (reports the address the opener was given)'],
  vouchUntilForTests: ['engine/remote.js', TEST_SEAM + ' (reports the window end, to pin that opening the browser does not restart it)'],
  bumpSelfEpochForTests: ['engine/remote.js', TEST_SEAM + ' (moves the epoch as a same-identity re-register does)'],
  // kosmos#6590 (S-7d branch c, c2): engine/remote-typedallow-6590.test.js drives the own-sign-in grant and its ack-only
  // call directly. Production runs allowSelfQuietly after a sign-in and on its retry, and deviceAckSelf only from it.
  allowSelfQuietlyForTests: ['engine/remote.js', TEST_SEAM + ' (runs the own-sign-in grant once; production runs it after a sign-in and on its retry)'],
  deviceAckSelfForTests: ['engine/remote.js', TEST_SEAM + ' (the ack-only call allowSelfQuietly makes under the board-v2 marker)'],
  startVouchForTests: ['engine/remote.js', TEST_SEAM + ' (starts the automatic-Allow secret as a sign-in does; production calls startVouch from signinRegister)'],
};

const engineDir = path.join(__dirname, 'engine');
const engineFiles = fs.readdirSync(engineDir).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'));

/* Every non-test source a caller could live in. #5548 (#6113 item 3): every key is posix, because findOrphans compares
   it with a module's posix rel to skip the module's own file; a path.join key is engine\x.js on Windows, never equal,
   so every module counted as its own caller: the windows job measured all 31 TRIAGED_5548 names as "gaining a caller",
   and by the same cause the guard could find no orphan there (reasoned, not measured).
   Reads and stats go through path.join(__dirname, key), which takes the posix key on Windows too. */
const CALLER_FILES = [
  ...engineFiles.map((f) => path.posix.join('engine', f)),
  'server.js',
  'web/index.html',
  'install/kosmos',
  'install/setup.sh',
  ...fs.readdirSync(path.join(__dirname, 'tools')).map((f) => path.posix.join('tools', f)),
  ...fs.readdirSync(path.join(__dirname, 'test-support')).map((f) => path.posix.join('test-support', f)),
  // #5548 slice 2: bin/ holds real callers (bin/class1-autohandle.js calls sweepClass1; bin/agent-supervisor.sh calls
  // sendertoken.retireLauncher in a node -e), which this sweep could not see.
  ...fs.readdirSync(path.join(__dirname, 'bin')).map((f) => path.posix.join('bin', f)),
].filter((f) => { try { return fs.statSync(path.join(__dirname, f)).isFile(); } catch { return false; } });

const read = (f) => { try { return fs.readFileSync(path.join(__dirname, f), 'utf8'); } catch { return ''; } };
const testFiles = [
  ...fs.readdirSync(engineDir).filter((f) => f.endsWith('.test.js')).map((f) => path.posix.join('engine', f)),
  ...fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js')).map((f) => f),
];
const testBlob = testFiles.map(read).join('\n');
const sources = CALLER_FILES.map((f) => ({ f, text: read(f) }));

/* #5548: the exports block is found by matching braces in CODE (comments and strings blanked), so its layout no
   longer matters. The old regex read only blocks that closed on a line of their own (`\n};`): 69 of 253 modules,
   and it took words from comments as names. Names are the top-level keys: a shorthand name or the key of
   `key: value`, never a comment word and never the contents of a nested object. */
const REGEX_AFTER = new Set(['return', 'typeof', 'case', 'in', 'of', 'else', 'do', 'throw', 'delete', 'void', 'new', 'yield', 'await', 'instanceof']);
function codeOnly(src) {
  const out = src.split('');
  const n = src.length;
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
  let i = 0;
  const stack = []; // template nesting: brace depth at each ${
  let depth = 0;
  let prev = ''; // last significant code char ('w' after a word)
  let lastWord = '', wordAfterDot = false, prevPrev = '';
  let afterOpen = false; // just entered a template ${: what follows starts an expression
  function str(q) { const s = i; i++; while (i < n && src[i] !== q) { if (src[i] === '\\') i++; else if (src[i] === '\n') break; i++; } i++; blank(s, i); }
  function tmpl(resume) { // at a backtick, or (resume) just after the } that closes a ${...}
    let s = i; if (!resume) i++;
    while (i < n) {
      if (src[i] === '\\') { i += 2; continue; }
      if (src[i] === '`') { i++; blank(s, i); return; }
      if (src[i] === '$' && src[i + 1] === '{') { blank(s, i); i += 2; stack.push(depth); depth++; afterOpen = true; return; }
      i++;
    }
    blank(s, i);
  }
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { const s = i; while (i < n && src[i] !== '\n') i++; blank(s, i); continue; }
    if (c === '/' && d === '*') { const s = i; i = src.indexOf('*/', i + 2); i = i < 0 ? n : i + 2; blank(s, i); continue; }
    if (c === '"' || c === "'") { str(c); prev = 'a'; continue; }
    if (c === '`') { tmpl(); prev = afterOpen ? '{' : 'a'; afterOpen = false; continue; }
    /* A `/` starts a regex after an operator or a keyword such as return; it is division after a value: a name,
       `)`, `]`, `}` (an object or a block, read as a value: rarer the other way), a postfix `++`/`--`, or a
       keyword used as a property (`x.return / 2`). Review 1 of #5548 found the `}`, `++` and `.return` cases. */
    const postfix = (prev === '+' || prev === '-') && prevPrev === prev;
    if (c === '/' && !postfix && (prev === '' || '(,=:[!&|?{;+-*%<>~^'.includes(prev) || (prev === 'w' && !wordAfterDot && REGEX_AFTER.has(lastWord)))) {
      const s = i; i++; let cls = false;
      while (i < n && src[i] !== '\n') { if (src[i] === '\\') { i += 2; continue; } if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; else if (src[i] === '/' && !cls) break; i++; }
      i++; while (i < n && /[a-z]/i.test(src[i])) i++;
      blank(s, i); prev = 'a'; continue;
    }
    if (c === '{') depth++;
    if (c === '}') { depth--; if (stack.length && depth === stack[stack.length - 1]) { stack.pop(); i++; tmpl(true); prev = afterOpen ? '{' : 'a'; afterOpen = false; continue; } }
    if (/[A-Za-z_$]/.test(c)) {   // a word: remember it, so `return /re/` reads as a regex and `x / y` as division
      const s = i; while (i < n && /[\w$]/.test(src[i])) i++;
      wordAfterDot = prev === '.'; lastWord = src.slice(s, i); prevPrev = prev; prev = 'w'; continue;
    }
    if (!/\s/.test(c)) { prevPrev = prev; prev = c; }
    i++;
  }
  return out.join('');
}
/* The text of the `module.exports = { ... }` object (braces included), found by matching braces in code. */
function exportsBlock(src) {
  const code = codeOnly(src);
  const m = /module\.exports\s*=\s*\{/.exec(code);
  if (!m) return null;
  let depth = 0;
  for (let k = m.index + m[0].length - 1; k < code.length; k++) {
    if (code[k] === '{') depth++;
    else if (code[k] === '}' && --depth === 0) return { start: m.index, end: k + 1, code: code.slice(m.index, k + 1) };
  }
  return null;
}
function exportedNames(src) {
  const b = exportsBlock(src);
  if (!b) return [];
  const inner = b.code.slice(b.code.indexOf('{') + 1, -1);
  const names = [];
  let depth = 0, seg = '';
  for (const ch of inner + ',') {
    if ('{[('.includes(ch)) depth++;
    if ('}])'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { const t = seg.trim(); seg = ''; if (!t) continue;
      const mm = /^(?:get\s+|set\s+|async\s+)?([A-Za-z_$][\w$]*)/.exec(t); if (mm && !t.startsWith('...')) names.push(mm[1]); continue; }
    seg += ch;
  }
  return names;
}

/* The #265 signature over a set of modules: exported, tested, called by no other caller file and by no CODE in
   its own file. #5548: an internal caller counts only in code, so a comment or an error message that names the
   export no longer passes for a call (it did in hpke-5535, twice). */
function findOrphans(modules, callerSources, tests, skip) {
  const orphans = [];
  for (const { rel, text } of modules) {
    const block = exportsBlock(text);
    let code = codeOnly(text);
    if (block) code = code.slice(0, block.start) + ' '.repeat(block.end - block.start) + code.slice(block.end);
    // `module.exports.x = name` or `exports.x = name` after the block re-exports; it is not a call (#5548 review 1).
    code = code.replace(/\b(?:module\.)?exports\.[A-Za-z_$][\w$]*\s*=[^;\n]*/g, (m) => ' '.repeat(m.length));
    for (const name of exportedNames(text)) {
      if (skip(name, rel)) continue;
      /* Short and generic names (FILE, LOG, get, list...) collide with
         unrelated words in a plain-text grep; a word-boundary search plus a
         5+ character floor keeps the check about the class it hunts (the
         four instances were assignPart, restart, commitments, owesReply --
         all long, specific names). */
      if (name.length < 5) continue;
      const id = name.replace(/\$/g, '\\$');
      const word = new RegExp('\\b' + id + '\\b');
      if (!word.test(tests)) continue;
      if (callerSources.some((s2) => s2.f !== rel && word.test(s2.text))) continue;
      /* A name its own module calls is reachable through whatever calls it;
         the signature is a capability NOTHING invokes. Count mentions in the
         module's code (exports block blanked) beyond its definitions: any left
         means an internal caller. */
      const mentions = (code.match(new RegExp('\\b' + id + '\\b', 'g')) || []).length;
      const defs = (code.match(new RegExp('function\\s*\\*?\\s*' + id + '\\b', 'g')) || []).length
        + (code.match(new RegExp('(const|let|var|class)\\s+' + id + '\\b', 'g')) || []).length
        + (code.match(new RegExp('(?<!\\b(?:const|let|var)\\s+)(?<![.\\w$])' + id + '\\s*=\\s*(async\\s+)?(function\\b|\\([^)]*\\)\\s*=>|[A-Za-z_$][\\w$]*\\s*=>)', 'g')) || []).length;
      if (mentions - defs > 0) continue;
      orphans.push(rel + ' exports ' + name);
    }
  }
  return orphans;
}

/* #5548 slice 2 review 1: bin/ callers count only in CODE, or the hundreds of comment lines in its shell scripts could
   name an export and hide an orphan. JS files go through codeOnly; shell scripts lose their full-line # comments (not
   a trailing # after code: agent-supervisor.sh carries JS inside node -e '...', where a # can be code). Done here, not
   where sources is built, because codeOnly's REGEX_AFTER is declared below that line. */
for (const s2 of sources) {
  if (!/^bin\//.test(s2.f)) continue;
  s2.text = s2.f.endsWith('.js') ? codeOnly(s2.text) : s2.text.split('\n').map((l) => (/^\s*#/.test(l) ? '' : l)).join('\n');
}

// posix keys, so the file-keyed lists compare the same on Windows (#5548 review 2)
const engineModules = engineFiles.map((f) => ({ rel: path.posix.join('engine', f), text: read(path.posix.join('engine', f)) }));

/* Only Windows can fail this (path.join already gives / on a Mac or Linux), so the windows job is what arms it. */
test('#5548: every engine module is a caller file under the same key, so findOrphans can skip its own file', () => {
  const keys = new Set(sources.map((s2) => s2.f));
  const missing = engineModules.map((m) => m.rel).filter((r) => !keys.has(r));
  assert.deepEqual(missing, [], 'caller keys and module keys are spelled differently (a path.join key on Windows), so every module counts as its own caller');
  assert.ok(sources.every((s2) => !s2.f.includes('\\')), 'a caller key holds a backslash');
});

/* EXCUSED is by name (an excuse covers the name wherever it is exported); SEAMS_5548 and TRIAGED_5548 are by file, so a pending
   name cannot cover a new orphan of the same name in another module (#5548 review 1). */
const skipped = (n, rel) => Boolean(EXCUSED[n]) || SEAMS_5548[n] === rel || (TRIAGED_5548[n] && TRIAGED_5548[n][0] === rel);

/* kosmos#9574: the scan below took 28 s and ran twice (here and in the TRIAGED_5548 test), over the same modules and
   sources; the only difference was whether triaged names are skipped. So it runs ONCE, skipping only EXCUSED and the
   seams, and this test drops the triaged entries from its result, which is exactly what passing `skipped` did. */
let orphansUntriaged = null;
const orphansBeforeTriage = () => orphansUntriaged
  || (orphansUntriaged = findOrphans(engineModules, sources, testBlob, (n, rel) => Boolean(EXCUSED[n]) || SEAMS_5548[n] === rel));
const triagedHere = (o) => { const at = o.indexOf(' exports '); const rel = o.slice(0, at); const n = o.slice(at + 9); return Boolean(TRIAGED_5548[n] && TRIAGED_5548[n][0] === rel); };

test('no engine export is tested, excused by nobody, and reachable from nowhere', () => {
  const orphans = orphansBeforeTriage().filter((o) => !triagedHere(o));
  // Cannot fail with triagedHere as written (it matches one exact file and name pair each). It is here for a later edit
  // to the filter: one that dropped more than the triaged entries would hide a new orphan and still pass.
  assert.ok(orphansBeforeTriage().length - orphans.length <= Object.keys(TRIAGED_5548).length,
    'the triage filter dropped more than the triaged names: ' + orphansBeforeTriage().filter(triagedHere).join(', '));
  assert.deepEqual(orphans, [],
    'tested, exported, and reachable from nowhere -- the #265 signature. Wire it to a screen, or excuse it here with a reason someone can check.');
});

/* Engine modules that export something other than a `module.exports = { ... }` literal, so this guard reads no
   names from them. Named so a new one is a decision, not a silent gap (#5548 review 1). */
const NO_LITERAL_EXPORTS = {
  'engine/agent-browser-config.js': 'no module.exports (a config the board reads as a file)',
  'engine/agent-permission-config.js': 'no module.exports (a config the board reads as a file)',
  'engine/agent-chat-config.js': 'no module.exports (a script the supervisor runs, printing lines it reads)',
  'engine/doctrine-past.js': 'module.exports = blocks (an array of retired doctrine text, data not functions)',
  'engine/github.js': 'module.exports = Object.assign(makeDoor({...}), ...) (a connection door built by a factory)',
  'engine/vercel.js': 'module.exports = Object.assign(makeDoor({...}), ...) (a connection door built by a factory)',
  'engine/usagecap-worker.js': 'no module.exports (#6309: a worker thread engine/usagecap.js starts by path; it talks by messages)',
  'engine/backupseal-worker.js': 'no module.exports (#7746: a worker thread engine/backupsnapshot.js sealOffThread starts by path; it talks by messages)',
  'engine/dataexport-scan-worker.js': 'no module.exports (#10088: a worker thread engine/dataexport.js starts by path to scan off the board\u2019s thread; it talks by messages)',
};

test('#5548: the guard reads every engine exports block', () => {
  const unread = engineModules.filter((m) => exportedNames(m.text).length === 0).map((m) => m.rel).sort();
  assert.deepEqual(unread, Object.keys(NO_LITERAL_EXPORTS).sort(),
    'a module whose exports this guard cannot read is a module it never checks: read it, or name it in NO_LITERAL_EXPORTS with why');
  assert.ok(engineModules.length > 200, 'found only ' + engineModules.length + ' engine modules; a moved directory looks like this');
});

test('#5548: every seam excused by file is still exported there', () => {
  for (const [n, file] of Object.entries(SEAMS_5548)) {
    assert.ok(exportedNames(read(file)).includes(n), file + ' no longer exports ' + n + ': remove it from SEAMS_5548');
  }
});

test('#5548: a triaged name covers only its own file, and each is still exported there', () => {
  for (const [n, [file, why]] of Object.entries(TRIAGED_5548)) {
    assert.ok(why && why.length > 20, n + ' has no reason someone can check');
    assert.ok(exportedNames(read(file)).includes(n), file + ' no longer exports ' + n + ': remove it from TRIAGED_5548');
    assert.equal(skipped(n, 'engine/some-other-module.js'), Boolean(EXCUSED[n]), n + ' must not cover another module');
  }
});

test('#5548: every triaged name is still an orphan without its entry (a name that gained a caller comes off)', () => {
  const still = new Set(orphansBeforeTriage());
  const fixed = Object.keys(TRIAGED_5548).filter((n) => !still.has(TRIAGED_5548[n][0] + ' exports ' + n));
  assert.deepEqual(fixed, [], 'no longer orphans: remove them from TRIAGED_5548');
});

test('#5548 self-test: a one-line exports block, a comment mention and a string mention do not hide an orphan', () => {
  const fixture = [
    '// orphanCapability is described here, which is not a call.',
    'function orphanCapability() { return "orphanCapability failed"; }',
    'function calledHelper() { return 1; }',
    'function publicThing() { return calledHelper(); }',
    'module.exports = { orphanCapability, calledHelper, publicThing: publicThing, nested: { notAnExport: 1 } };',
  ].join('\n');
  const mods = [{ rel: 'engine/fixture-5548.js', text: fixture }];
  assert.deepEqual(exportedNames(fixture), ['orphanCapability', 'calledHelper', 'publicThing', 'nested']);
  const tests = 'orphanCapability(); calledHelper(); publicThing();';
  const callers = [{ f: 'server.js', text: 'fixture.publicThing()' }];
  assert.deepEqual(findOrphans(mods, callers, tests, () => false), ['engine/fixture-5548.js exports orphanCapability']);
  // and the old shapes stay covered: a multi-line block, and a template literal holding code
  const multi = 'function lonelyExport() {}\nconst t = `${lonelyExport.name}`;\nmodule.exports = {\n  lonelyExport,\n};\n';
  assert.deepEqual(findOrphans([{ rel: 'engine/m.js', text: multi }], [], 'lonelyExport()', () => false), [],
    'code inside a template ${} is a real use');
  // review 1: division after } or a postfix ++ is not a regex, so a comment after it stays a comment
  // (one case per line: a misread regex ends at the next `/` on its line, so two cases on one line can re-sync)
  const div = 'function quietExport() {}\nconst o = {} / 2; // quietExport\nmodule.exports = { quietExport };\n';
  assert.deepEqual(findOrphans([{ rel: 'engine/d.js', text: div }], [], 'quietExport()', () => false), ['engine/d.js exports quietExport']);
  const inc = 'function stillQuiet() {}\nlet i = 0; i++ / 2; // stillQuiet\nmodule.exports = { stillQuiet };\n';
  assert.deepEqual(findOrphans([{ rel: 'engine/p.js', text: inc }], [], 'stillQuiet()', () => false), ['engine/p.js exports stillQuiet']);
  const dotkw = 'function dottedExport() {}\nconst y = x.return / 2; // dottedExport\nmodule.exports = { dottedExport };\n';
  assert.deepEqual(findOrphans([{ rel: 'engine/k.js', text: dotkw }], [], 'dottedExport()', () => false), ['engine/k.js exports dottedExport']);
  // review 1: a re-export after the block and a `name = function` definition are not calls
  const declared = 'const arrowExport = () => 1;\nfunction user() { return arrowExport(); }\nmodule.exports = { arrowExport, user };\n';
  assert.deepEqual(findOrphans([{ rel: 'engine/a.js', text: declared }], [{ f: 'server.js', text: 'user()' }], 'arrowExport() user()', () => false), [],
    'a const arrow is one definition, not two');
  const reexp = 'let assignedExport;\nassignedExport = function () {};\nmodule.exports = { assignedExport };\nmodule.exports.alias = assignedExport;\n';
  assert.deepEqual(findOrphans([{ rel: 'engine/r.js', text: reexp }], [], 'assignedExport()', () => false), ['engine/r.js exports assignedExport']);
  // a real regex after return is still a regex: its quote must not swallow the call after it
  const re = 'function realCall() {}\nfunction user() { return /["]/.test(realCall()); }\nmodule.exports = { realCall, user };\n';
  assert.deepEqual(findOrphans([{ rel: 'engine/q.js', text: re }], [{ f: 'server.js', text: 'user()' }], 'realCall() user()', () => false), []);
  // review 2: a regex at the start of a template ${} is a regex, so its quote does not hide the code after it
  const tre = 'function viaTemplate() {}\nfunction user(s) { return `${/\'/.test(s) ? viaTemplate() : 0}`; }\nmodule.exports = { viaTemplate, user };\n';
  assert.deepEqual(findOrphans([{ rel: 'engine/t.js', text: tre }], [{ f: 'server.js', text: 'user()' }], 'viaTemplate() user()', () => false), []);
  // #5548 (#6113 item 3): the module's own file is in the caller list, as it is for real; it must not count as a caller
  const own = 'function selfOnly() {}\nmodule.exports = { selfOnly };\n';
  assert.deepEqual(findOrphans([{ rel: 'engine/s.js', text: own }], [{ f: 'engine/s.js', text: own }], 'selfOnly()', () => false), ['engine/s.js exports selfOnly'],
    'a module counted as its own caller hides every orphan');
  const multi2 = 'function lonelyExport() {}\nmodule.exports = {\n  lonelyExport, // lonelyExport\n};\n';
  assert.deepEqual(findOrphans([{ rel: 'engine/m.js', text: multi2 }], [], 'lonelyExport()', () => false), ['engine/m.js exports lonelyExport']);
});

test('#5548 slice 2 review 1: a bin/ comment naming an export does not count as a call', () => {
  const sh = sources.find((s2) => /^bin\/agent-supervisor\.sh$/.test(s2.f));
  assert.ok(sh, 'fixture: bin/agent-supervisor.sh is a caller file');
  assert.ok(/retireLauncher/.test(sh.text), 'CONTROL: its real call (inside node -e) survives the comment strip');
  assert.ok(!/^\s*#/m.test(sh.text), 'no full-line comment is left in a bin shell script');
});
