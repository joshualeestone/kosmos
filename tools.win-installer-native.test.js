'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * win32-installer-native: Kosmos.exe does an installer's job (installer audit W-06, W-20, W-27).
 *
 *   node --test tools.win-installer-native.test.js
 *
 * Plan: .claude/plans/win32-installer-native-20260913T052847Z.md.
 *
 * 🛑 NEVER THE REAL START MENU, REGISTRY, TASKS OR DATA. The launcher's decisions and acts are driven
 * through a probe compiled out of the real KosmosLauncher.cs in a scratch folder. Its seams point the
 * shortcut at a temp Start Menu folder, the Apps entry at `HKCU\Software\KosmosTest\<guid>`, the Known
 * Folders at fakes and the "Keep it here" memory at a temp file, and they replace running an engine
 * helper, starting another Kosmos.exe, asking and telling a person, and refreshing the registration.
 * The probe refuses any registry parent outside `Software\KosmosTest\`. The real `Kosmos.lnk` and the
 * real `HKCU\...\Uninstall\Kosmos` are looked at before and after, as a control that the seams held.
 * The shipped exe itself is run only as `--uninstall --console`, which must refuse before anything;
 * its helper there is a stand-in that would leave a marker if it ever ran.
 *
 * ⚠️ WHERE A SOURCE REGEX IS STILL USED, IT IS FOR WHAT CANNOT RUN HERE: the order of Main (which
 * starts real processes), the COM and registry types (the probe exercises what they do), and the
 * absence of a self-delete (an absence has no behaviour to run).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// #5645: the scratch base in its LONG form. A Windows runner's TEMP can be spelled in 8.3 short form (RUNNER~1),
// while the product reports the long form (runneradmin): same folder, different text. realpathSync.native expands
// 8.3 names (and resolves links), so expected paths are built from the spelling the product reports.
const scratchBase = () => fs.realpathSync.native(os.tmpdir());
const { spawn, spawnSync } = require('node:child_process');

const REPO = __dirname;
const EXE_PATH = process.env.KOSMOS_LAUNCHER_EXE_UNDER_TEST || path.join(REPO, 'tools', 'windows', 'Kosmos.exe');
const SOURCE_PATH = path.join(REPO, 'tools', 'windows', 'KosmosLauncher.cs');
const SOURCE = fs.readFileSync(SOURCE_PATH, 'utf8');
/* Comments removed, for assertions about what the code DOES rather than what it says. */
const CODE = SOURCE.replace(/\/\/[^\n]*/g, '');
const WINDOWS_ONLY = { skip: process.platform !== 'win32' && 'the probe and Kosmos.exe need Windows' };
const CSC = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');

/** One method's body, from its declaration to its closing brace at class indentation. */
function method(name) {
  const at = SOURCE.search(new RegExp('\\n {4}(?:internal |public |private )?static [^\\n(=]*?\\b' + name + '\\('));
  assert.ok(at > -1, 'KosmosLauncher.cs no longer has ' + name);
  const end = SOURCE.indexOf('\n    }\n', at);
  assert.ok(end > at, name + ' has no end');
  return SOURCE.slice(at, end);
}

function constant(name) {
  const m = SOURCE.match(new RegExp('const string ' + name + ' =\\s*"([^"]*)";'));
  assert.ok(m, 'KosmosLauncher.cs no longer defines ' + name);
  return m[1];
}

/* ---- the source, where a probe cannot say it ------------------------------ */

test('W-20: the Start menu shortcut is IShellLink COM, never a PowerShell or WScript.Shell process', () => {
  assert.match(SOURCE, /\[ComImport, Guid\("00021401-0000-0000-C000-000000000046"\)\]\s*class ShellLinkObject \{ \}/, 'not the ShellLink coclass');
  assert.match(SOURCE, /InterfaceType\(ComInterfaceType\.InterfaceIsIUnknown\), Guid\("000214F9-0000-0000-C000-000000000046"\)\]\s*interface IShellLinkW/, 'not IShellLinkW');
  assert.match(method('RefreshStartMenuShortcut'), /link = new ShellLinkObject\(\);/);
  assert.doesNotMatch(CODE, /WScript\.Shell|powershell|cscript|wscript/i, 'the launcher shells a script host');
  assert.match(SOURCE, /startMenuProgramsFolder = \(\) => Environment\.GetFolderPath\(Environment\.SpecialFolder\.Programs\);/,
    'the shortcut is not in the per-user Start Menu Programs folder');
  assert.equal(constant('ShortcutFileName'), 'Kosmos.lnk');
});

test('W-27b: the Apps & features entry is per user, and names the legal company as its Publisher', () => {
  assert.match(SOURCE, /internal static string uninstallKeyParent = @"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall";/);
  assert.equal(constant('UninstallKeyName'), 'Kosmos');
  assert.doesNotMatch(CODE, /Registry\.LocalMachine|RegistryHive\.LocalMachine/, 'a machine-wide key needs admin');
  assert.match(method('RegisterUninstallEntry'), /Registry\.CurrentUser\.CreateSubKey\(uninstallKeyParent \+ "\\\\" \+ UninstallKeyName\)/);
  assert.match(SOURCE, /internal const string PublisherLegalName = "Kosmos Agent Manager, Inc\.";/, 'the Publisher is not the legal company name Josh gave');
  assert.match(method('RegisterUninstallEntry'), /if \(PublisherLegalName\.Length > 0\) key\.SetValue\("Publisher", PublisherLegalName, RegistryValueKind\.String\);/, 'the Publisher is not written into the uninstall entry');
  assert.equal([...CODE.matchAll(/"Publisher"/g)].length, 2, 'Publisher is written somewhere other than behind the certificate constant');
});

test('🛑 --uninstall is decided before the launch, asks in words that say what goes and what stays, and never deletes its own folder', () => {
  const main = method('Main');
  const uninstallAt = main.indexOf('if (wantsUninstall) return Uninstall(here, node);');
  assert.ok(uninstallAt > -1 && uninstallAt < main.indexOf('if (!File.Exists(node))') && uninstallAt < main.indexOf('RunInstallerDuties('),
    '--uninstall is not decided before the launch, the hand-off, the move offer and the Start menu refresh');
  assert.equal(constant('RemoveQuestion'), 'Remove Kosmos from this PC? Your agents will stop.');
  assert.equal(constant('RemoveChatsQuestion'), 'Also delete your agents\' chats and settings? Your projects and your agents\' working folders are kept either way.');
  assert.match(method('AskYesNo'), /MessageBoxDefaultButton\.Button2/, 'a removal question defaults to Yes');
  assert.match(method('AskYesNo'), /MB_YESNO \| MB_ICONQUESTION \| MB_DEFBUTTON2/, 'the fallback removal question defaults to Yes');
  assert.doesNotMatch(CODE, /MoveFileEx|MOVEFILE_DELAY_UNTIL_REBOOT|RunOnce|cmd(\.exe)?"?,? *"?\/c|Directory\.Delete\(|ping -n/i,
    'the launcher tries to delete its own folder, or anything at all (an absence: nothing to run)');
});

test('the engine helpers are armed by --yes, and speak the flags and report tags the launcher uses', async () => {
  const helper = method('RunEngineHelper');
  assert.equal(constant('ConfirmedFlag'), '--yes');
  assert.match(helper, /" --report " \+ QuoteArgument\(report\) \+ " " \+ ConfirmedFlag\)/);
  assert.doesNotMatch(helper, /Redirect(StandardOutput|StandardError|StandardInput)\s*=\s*true/, 'the helper\'s output is redirected, so a grandchild could hang the wait');
  assert.match(helper, /h\.CreateNoWindow = true;/);

  const uninstaller = require('./engine/win32uninstall');
  const relocator = require('./engine/win32relocate');
  assert.equal(constant('UninstallHelperScript'), 'win32uninstall.js');
  assert.equal(constant('RelocateHelperScript'), 'win32relocate.js');
  const report = path.join(scratchBase(), 'kosmos-flags-' + process.pid + '.txt');
  try {
    /* AWAITED (kosmos#4273): cliMain is async, so the bare call compared a Promise with 64
       (always unequal, so it could not fail) and returned before writing the report, which
       the finally then missed and every run leaked. */
    assert.notEqual(await uninstaller.cliMain(['--uninstall', '--delete-data', '--root', 'C:\\K', '--report', report, '--yes'],
      { uninstall: () => ({ ok: true, done: [], left: [], notes: [] }), write: () => {} }), 64);
  } finally { fs.rmSync(report, { force: true }); }
  const offer = method('CompareWithInstalledCopy') + method('InstallFromTemporaryPlace') + method('UpdateInstalledCopy');
  for (const tag of ['MOVED ', 'SAME ', 'REFUSED ', 'NEWER ', 'HANDOFF ', 'UPDATED ']) assert.ok(offer.includes('"' + tag + '"'), 'the launcher does not read ' + tag);
  assert.equal(constant('UpdateHelperScript'), 'win32update.js');
  assert.match(uninstaller.reportText({ done: [], left: ['a'], notes: ['b'] }), /^LEFT a\r\nNOTE b\r\n$/);
  /* Round 3, finding 5: only the compare, which merely reads, has a time limit. A removal or a copy cut
     off midway would leave half a folder. */
  assert.match(method('Uninstall'), /BoardPort\(\), NoHelperTimeout, out problem\);/, 'the uninstall helper was given a time limit');
  assert.match(method('InstallFromTemporaryPlace'), /" --port " \+ port \+ " --end-board", NoHelperTimeout, out problem\);/, 'the install helper was given a time limit, or does not end a board serving from Downloads');
  assert.match(method('UpdateInstalledCopy'), /" --from " \+ QuoteArgument\(full\) \+ " --port " \+ port \+ " --wait", NoHelperTimeout, out problem\);/, 'the update helper was given a time limit, or does not wait for the new board');
  assert.equal((method('CompareWithInstalledCopy') + method('CompareWithPointedCopy')).split(', compareTimeoutMs, out compareProblem);').length - 1, 2,
    'a compare waits on its helper with no time limit');
  assert.match(SOURCE, /internal static int compareTimeoutMs = 10000;/);
  return Promise.all([
    relocator.cliMain(['--move', '--from', 'C:\\A', '--to', 'C:\\B', '--port', '16180', '--yes'], { relocate: async () => ({ ok: false, action: 'refused', because: 'x' }), write: () => {} }),
    relocator.cliMain(['--compare', '--from', 'C:\\A', '--to', 'C:\\B'], { compare: () => ({ verdict: 'none', target: 'C:\\B' }), write: () => {} }),
  ]).then(([moveCode, compareCode]) => {
    assert.notEqual(moveCode, 64);
    assert.equal(compareCode, 0);
    assert.match(relocator.reportText({ ok: true, action: 'moved', target: 'T' }), /^MOVED T/);
    assert.match(relocator.reportText({ verdict: 'handoff', target: 'T' }), /^HANDOFF T/);
    assert.match(relocator.reportText({ verdict: 'newer', target: 'T' }), /^NEWER T/);
  });
});

test('W-06: the installer duties run between the app check and the first start, in Windows\' own words', () => {
  const main = method('Main');
  const dutiesAt = main.indexOf('int? endedByInstallerDuties = RunInstallerDuties(here, node, port);');
  assert.ok(dutiesAt > main.indexOf('if (!File.Exists(server))') && dutiesAt < main.indexOf('Process.Start('), 'the installer duties are not between the app check and the first start');
  /* #3286: Kosmos installs itself; nothing asks Move Kosmos or Keep it here any more, and nothing
     remembers an answer to a question that is not asked. */
  assert.doesNotMatch(SOURCE, /askMoveOrKeep|AskMoveOrKeep|MoveAnswer|Keep it here|PlaceWasKept|RememberPlaceKept/, 'the move question, or its memory, is back');
  assert.equal(constant('InstallingMessage'), 'Installing Kosmos on this computer. This takes a moment.');
  assert.match(method('CouldNotInstallNote'), /"Kosmos could not install itself in " \+ target \+ ", so it is running from " \+ place \+ " for now\. " \+ because/);
  assert.doesNotMatch(method('CouldNotInstallNote'), /\?/, 'the note asks a question');
  assert.match(SOURCE, /FOLDERID_Downloads = new Guid\("374DE290-123F-4565-9164-39C4925E467B"\)/);
  assert.match(SOURCE, /FOLDERID_Desktop = new Guid\("B4BFCC3A-DB2C-424C-B029-7FE99A87C641"\)/);
  assert.match(SOURCE, /FOLDERID_UserProgramFiles = new Guid\("5CD7AEE2-2219-4A67-B85D-6C9CE15660CB"\)/);
  assert.match(SOURCE, /OneDriveVariables = \{ "OneDrive", "OneDriveConsumer", "OneDriveCommercial" \};/);
  assert.match(SOURCE, /\[DllImport\("shell32\.dll"\)\]\s*static extern int SHGetKnownFolderPath/, 'the Desktop is not read through the Known Folder API');
});

test('the build size counts exactly the folders the updater calls a build\'s', () => {
  const m = SOURCE.match(/static readonly string\[\] SizedFolders = \{([^}]*)\};/);
  assert.ok(m, 'SizedFolders is gone');
  const sized = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  const folders = require('./engine/win32update').ENTRIES.filter((entry) => !/\.[A-Za-z]+$/.test(entry));
  assert.deepEqual([...sized].sort(), [...folders].sort(), 'the launcher and the updater disagree about which folders a build has');
});

/* ---- the probe: the real source, compiled in scratch, pointed at test places ---- */

const PROBE_SOURCE = `
using System;
using System.Collections.Generic;
using System.IO;
class InstallerProbe {
  static string Or(string v) { return v == "-" ? null : v; }
  static int Main(string[] a) {
    switch (a[0]) {
      case "shortcut":
        KosmosLauncher.startMenuProgramsFolder = () => a[1];
        Console.Write(KosmosLauncher.RefreshStartMenuShortcut(a[2], a[3]) ?? "OK");
        return 0;
      case "unshortcut":
        KosmosLauncher.startMenuProgramsFolder = () => a[1];
        Console.Write(KosmosLauncher.RemoveStartMenuShortcut() ?? "OK");
        return 0;
      case "register":
      case "unregister":
        if (!a[1].StartsWith(@"Software\\KosmosTest\\", StringComparison.Ordinal)) { Console.Write("REFUSED a registry parent outside Software\\\\KosmosTest"); return 3; }
        KosmosLauncher.uninstallKeyParent = a[1];
        if (a[0] == "unregister") { Console.Write(KosmosLauncher.RemoveUninstallEntry() ?? "OK"); return 0; }
        Console.Write(KosmosLauncher.RegisterUninstallEntry(a[2], a[3], Or(a[4]), long.Parse(a[5])) ?? "OK");
        return 0;
      case "place":
        KosmosLauncher.downloadsFolder = () => Or(a[2]);
        KosmosLauncher.desktopFolder = () => Or(a[3]);
        KosmosLauncher.environmentVariable = (name) => name == "USERPROFILE" ? Or(a[4]) : name == "OneDrive" ? Or(a[5]) : name == "OneDriveCommercial" ? Or(a[6]) : null;
        KosmosLauncher.temporaryFolders = () => new[] { Or(a[7]) };
        Console.Write(KosmosLauncher.TemporaryPlaceOf(a[1]) ?? "(none)");
        return 0;
      case "knownfolders":
        Console.Write(KosmosLauncher.KnownFolderPath(KosmosLauncher.FOLDERID_Desktop) + "|" + KosmosLauncher.KnownFolderPath(KosmosLauncher.FOLDERID_Downloads) + "|" + KosmosLauncher.MoveTarget());
        return 0;
      case "manifest":
        string text = File.Exists(Path.Combine(a[1], "manifest.json")) ? File.ReadAllText(Path.Combine(a[1], "manifest.json")) : "";
        Console.Write(KosmosLauncher.IsKosmosBuild(a[1]) + "|" + KosmosLauncher.AppVersionFromManifest(text));
        return 0;
      case "size":
        Console.Write(KosmosLauncher.BuildSizeInKilobytes(a[1], a[2]));
        return 0;
      case "quote":
        Console.Write(KosmosLauncher.QuoteArgument(a[1]));
        return 0;
      case "duties": {
        /* a[1] this copy, a[2] the per-user programs folder, a[3] the compare's first word or "fail",
           a[4] how the move or the update ends: ok | refused | null (the helper would not start) |
           update-refused (the updater says no, the move that replaces an idle install says yes) |
           update-refused-same (the updater says no, the move finds this build already installed: SAME) |
           unanchored (the copy is in place but Kosmos could not be pointed at it),
           a[5] (unused since #3286: the kept-here file), a[6] person|nobody, a[7] temp (this copy is in
           Downloads) | elsewhere (a folder that is not cleaned up, such as D:\\Kosmos-0.6.50),
           a[8] (optional) the folder a --pointer compare names, a[9] (optional) startfails: the installed
           Kosmos.exe will not start. PROBE_INSTALL_LOCK (environment): the install lock to use, and print ms. */
        string started = "-"; bool refreshed = false; string working = "-"; string told = "-";
        List<string> helpers = new List<string>();
        KosmosLauncher.showMessageBoxes = a[6] == "person";
        KosmosLauncher.downloadsFolder = () => a[7] == "elsewhere" ? null : Path.GetDirectoryName(a[1]);
        KosmosLauncher.desktopFolder = () => null;
        KosmosLauncher.environmentVariable = (name) => null;
        KosmosLauncher.temporaryFolders = () => new string[0];
        KosmosLauncher.userProgramsFolder = () => a[2];
        KosmosLauncher.runEngineHelper = (string node, string here, string script, string arguments, int timeoutMs, out string problem) => {
          problem = null;
          bool pointer = arguments.Contains(" --pointer");
          string word = pointer ? "--compare-pointer" : arguments.Split(' ')[0];
          if (arguments.Contains(" --end-board")) word += "+end-board";
          if (arguments.Contains(" --replace-older")) word += "+replace-older";
          if (arguments.StartsWith("--apply") && arguments.Contains(" --from ") && arguments.Contains(" --wait")) word += "+from+wait";
          helpers.Add(script + ":" + word);
          if (arguments.StartsWith("--compare")) {
            if (a[3] == "fail") { problem = "the runtime would not start"; return null; }
            if (pointer) return new[] { a[3] + " " + (a.Length > 8 ? a[8] : "-") };
            return new[] { a[3] + " " + Path.Combine(a[2], "Kosmos") };
          }
          if (a[4] == "null") { problem = "the runtime would not start"; return null; }
          if (a[4] == "refused") return new[] { "REFUSED the helper said no." };
          if (a[4].StartsWith("update-refused") && arguments.StartsWith("--apply")) return new[] { "REFUSED the updater said no." };
          if (a[4] == "update-refused-same") return new[] { "SAME " + Path.Combine(a[2], "Kosmos") };
          if (a[4] == "unanchored") return new[] { "UNANCHORED Kosmos was copied to " + Path.Combine(a[2], "Kosmos") + ", but it could not be set to start from there (disk full)." };
          return new[] { (arguments.StartsWith("--apply") ? "UPDATED " : "MOVED ") + Path.Combine(a[2], "Kosmos") };
        };
        KosmosLauncher.startLauncher = (exe, folder) => { started = exe; return a.Length > 9 && a[9] == "startfails" ? "blocked by antivirus" : null; };
        KosmosLauncher.showWorkingWhile = (shown, work) => { working = shown; work(); };
        string lockName = Environment.GetEnvironmentVariable("PROBE_INSTALL_LOCK");
        KosmosLauncher.installLockName = string.IsNullOrEmpty(lockName) ? "Local\\\\KosmosTest.InstallOrUpdate." + Guid.NewGuid().ToString("N") : lockName;
        System.Diagnostics.Stopwatch waited = System.Diagnostics.Stopwatch.StartNew();
        KosmosLauncher.tellPerson = (said, isError) => { told = (isError ? "ERROR " : "NOTICE ") + said.Replace("\\n", " / "); };
        KosmosLauncher.refreshWindowsRegistration = (root) => { refreshed = true; };
        int? exit = KosmosLauncher.RunInstallerDuties(a[1], "node.exe", 16180);
        Console.Write("exit=" + (exit.HasValue ? exit.Value.ToString() : "null") + "\\nrefreshed=" + refreshed + "\\nstarted=" + started
          + "\\nhelpers=" + string.Join(",", helpers.ToArray()) + "\\nworking=" + working + "\\ntold=" + told
          + (string.IsNullOrEmpty(lockName) ? "" : "\\nms=" + waited.ElapsedMilliseconds));
        return 0;
      }
      case "holdlock": {
        /* a[1] the lock name, a[2] how long to hold it, a[3] a file written once it is held */
        using (System.Threading.Mutex held = new System.Threading.Mutex(true, a[1])) {
          File.WriteAllText(a[3], "held");
          System.Threading.Thread.Sleep(int.Parse(a[2]));
          held.ReleaseMutex();
        }
        return 0;
      }
      case "uninstall": {
        /* a[1] person|nobody, a[2] the answers ("yes,no"), a[3] the helper's report lines joined by "|" or "null",
           a[4] the Start Menu Programs folder, a[5] the registry parent, a[6] the kept-here file, a[7] the exe */
        if (!a[5].StartsWith(@"Software\\KosmosTest\\", StringComparison.Ordinal)) { Console.Write("REFUSED"); return 3; }
        string folder = Path.GetDirectoryName(a[7]);
        KosmosLauncher.startMenuProgramsFolder = () => a[4];
        KosmosLauncher.uninstallKeyParent = a[5];
        /* #5358: the uninstall takes this folder's bin\\ off the user's Path: never the runner's real one. */
        KosmosLauncher.userEnvironmentKey = a[5] + "\\\\Env";
        KosmosLauncher.broadcastEnvironmentChange = () => { };
        KosmosLauncher.keptPlacesFile = () => a[6];
        KosmosLauncher.RefreshStartMenuShortcut(a[7], folder);
        KosmosLauncher.RegisterUninstallEntry(a[7], folder, "1.0.0", 1);
        File.WriteAllText(a[6], folder + "\\r\\n");
        /* #5358: PROBE_SEED_PATH (environment) seeds the stand-in Path before the uninstall: "binary" for a value that is
           not text, else the text with BIN standing for this folder's bin\\, remembered as Kosmos's entry. */
        string seed = Environment.GetEnvironmentVariable("PROBE_SEED_PATH");
        string bin = Path.Combine(folder, "bin");
        if (!string.IsNullOrEmpty(seed)) {
          /* "unwritable": the stand-in key's name is longer than the registry allows, so opening it throws. */
          if (seed == "unwritable") KosmosLauncher.userEnvironmentKey = a[5] + "\\\\" + new string('x', 300);
          else using (Microsoft.Win32.RegistryKey e = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(a[5] + "\\\\Env")) {
            if (seed == "binary") e.SetValue("Path", new byte[] { 1, 2 }, Microsoft.Win32.RegistryValueKind.Binary);
            else e.SetValue("Path", seed.Replace("BIN", bin), Microsoft.Win32.RegistryValueKind.ExpandString);
          }
          using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(a[5] + "\\\\Kosmos", true)) { k.SetValue(KosmosLauncher.PathEntryValueName, bin); }
        }
        KosmosLauncher.showMessageBoxes = a[1] == "person";
        Queue<string> answers = new Queue<string>(a[2].Split(','));
        int askedCount = 0; string helperArguments = "-"; string told = "-";
        KosmosLauncher.askYesNo = (question) => { askedCount++; return answers.Count > 0 && answers.Dequeue() == "yes"; };
        KosmosLauncher.runEngineHelper = (string node, string here, string script, string arguments, int timeoutMs, out string problem) => {
          helperArguments = script + " " + arguments;
          problem = a[3] == "null" ? "the removal helper would not start" : null;
          return a[3] == "null" ? null : a[3].Split('|');
        };
        KosmosLauncher.tellPerson = (said, isError) => { told = (isError ? "ERROR " : "NOTICE ") + said.Replace("\\n", " / "); };
        /* #1118: never the real window a person has open; only when it was asked to close. */
        string window = "-";
        KosmosLauncher.closeBoardWindow = (port) => { window = helperArguments == "-" ? "closed-before-removal" : "closed-after-removal"; };
        int code = KosmosLauncher.Uninstall(folder, "node.exe");
        bool key;
        using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(a[5] + "\\\\Kosmos")) { key = k != null; }
        string pathNow = "(none)";
        using (Microsoft.Win32.RegistryKey e = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(a[5] + "\\\\Env")) {
          object v = e == null ? null : e.GetValue("Path", null, Microsoft.Win32.RegistryValueOptions.DoNotExpandEnvironmentNames);
          if (v is string) pathNow = ((string)v).Replace(bin, "BIN"); else if (v != null) pathNow = "binary";
        }
        Console.Write("code=" + code + "\\nasked=" + askedCount + "\\nhelper=" + helperArguments + "\\nshortcut=" + File.Exists(KosmosLauncher.StartMenuShortcutPath())
          + "\\nkey=" + key + "\\nkept=" + File.Exists(a[6]) + "\\nwindow=" + window + "\\npath=" + pathNow + "\\ntold=" + told);
        return 0;
      }
      case "userpath": {
        /* #5358. a[1] the registry parent (the Apps entry goes under it, the stand-in for HKCU\\Environment at
           a[1]\\Env), a[2] add|remove, a[3] the Kosmos folder, a[4] how long the machine's Path is (a stand-in). */
        if (!a[1].StartsWith(@"Software\\KosmosTest\\", StringComparison.Ordinal)) { Console.Write("REFUSED"); return 3; }
        KosmosLauncher.uninstallKeyParent = a[1];
        KosmosLauncher.userEnvironmentKey = a[1] + "\\\\Env";
        KosmosLauncher.machinePath = () => new string('x', int.Parse(a[4]));
        int broadcasts = 0;
        KosmosLauncher.broadcastEnvironmentChange = () => { broadcasts++; };
        string result = a[2] == "add" ? KosmosLauncher.AddBinToUserPath(a[3]) : KosmosLauncher.RemoveBinFromUserPath();
        Console.Write("result=" + (result ?? "OK") + "\\nbroadcasts=" + broadcasts);
        return 0;
      }
      case "comparetimeout": {
        /* The REAL helper runner. a[1] this copy (its app\\engine\\win32relocate.js is a stand-in),
           a[2] the per-user programs folder, a[3] node.exe, a[4] compareTimeoutMs */
        KosmosLauncher.userProgramsFolder = () => a[2];
        KosmosLauncher.compareTimeoutMs = int.Parse(a[4]);
        System.Diagnostics.Stopwatch watch = System.Diagnostics.Stopwatch.StartNew();
        KosmosLauncher.PlaceOutcome outcome = KosmosLauncher.CompareWithInstalledCopy(a[1], a[3]);
        Console.Write("outcome=" + outcome + "\\nelapsed=" + watch.ElapsedMilliseconds);
        return 0;
      }
    }
    return 2;
  }
}
`;

let probeBuild = null;
function probe(t) {
  if (!fs.existsSync(CSC)) { t.skip('no .NET Framework compiler on this machine'); return null; }
  if (!probeBuild) {
    const dir = fs.mkdtempSync(path.join(scratchBase(), 'kosmos-installer-probe-'));
    fs.writeFileSync(path.join(dir, 'InstallerProbe.cs'), PROBE_SOURCE);
    const exe = path.join(dir, 'probe.exe');
    const built = spawnSync(CSC, ['/nologo', '/target:exe', '/main:InstallerProbe', '/out:' + exe, SOURCE_PATH, path.join(dir, 'InstallerProbe.cs')], { encoding: 'utf8', windowsHide: true });
    assert.equal(built.status, 0, 'the probe did not compile: ' + built.stdout + built.stderr);
    probeBuild = { dir, exe };
  }
  return (...args) => {
    const last = args[args.length - 1];
    const withEnv = last && typeof last === 'object' && last.env;
    const argv = withEnv ? args.slice(0, -1) : args;
    const r = spawnSync(probeBuild.exe, argv, { encoding: 'utf8', windowsHide: true, timeout: 30000, env: withEnv ? last.env : process.env });
    return { code: r.status, out: String(r.stdout || '').trim() + (r.stderr ? String(r.stderr).trim() : '') };
  };
}
test.after(() => { if (probeBuild) fs.rmSync(probeBuild.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
/** The compiled probe, for a test that runs it alongside another (after probe(t) built it). */
function probeExe() { return probeBuild.exe; }

/** `k=v` lines, as the duties and uninstall probes print them. */
function fields(out) {
  const got = {};
  for (const line of out.split(/\r?\n/)) { const at = line.indexOf('='); if (at > 0) got[line.slice(0, at)] = line.slice(at + 1); }
  return got;
}

/**
 * Round 1, finding 7: the suite runs with USERPROFILE, APPDATA and LOCALAPPDATA in scratch, and
 * PowerShell does not start from a scratch profile. The account's real profile comes from the
 * operating system (os.userInfo), not from this sandboxed environment; only reads are made with it.
 */
function realProfileEnv() {
  const home = os.userInfo().homedir;
  return {
    ...process.env, USERPROFILE: home, HOMEDRIVE: home.slice(0, 2), HOMEPATH: home.slice(2),
    APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    TEMP: path.join(home, 'AppData', 'Local', 'Temp'), TMP: path.join(home, 'AppData', 'Local', 'Temp'),
  };
}

function powershell(script) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { encoding: 'utf8', windowsHide: true, timeout: 60000, env: realProfileEnv() });
  return String(r.stdout || '').trim();
}

/* The real per-user places, read by Windows' own API, only ever LOOKED at. Null when they cannot be
   read, and then the control is reported as not asserted rather than failing the arm it guards. */
function realInstallFootprint() {
  const said = powershell([
    "$lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Kosmos.lnk'",
    "$key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kosmos'",
    'Write-Output ("{0}|{1}|{2}" -f (Test-Path -LiteralPath $lnk), (Test-Path -LiteralPath $key), (Get-Item -LiteralPath $lnk -ErrorAction SilentlyContinue).LastWriteTimeUtc.Ticks)',
  ].join('\r\n'));
  return /^(True|False)\|(True|False)\|\d*$/.test(said) ? said : null;
}

function assertFootprintUnchanged(t, before, after) {
  if (before === null || after === null) {
    t.diagnostic('CONTROL NOT ASSERTED: the real Start menu and Apps entry could not be read (before=' + before + ', after=' + after + ')');
    return;
  }
  assert.equal(after, before, 'CONTROL: the real Start menu shortcut or Apps entry changed while the probe ran');
}

function scratch() {
  return fs.mkdtempSync(path.join(scratchBase(), 'kosmos-installer-'));
}

test('W-20 probe: the shortcut is written into a temp Start Menu, points where it should, follows a new folder, and is removed', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const before = realInstallFootprint();
  const base = scratch();
  let after = null;
  try {
    const programs = path.join(base, 'Start Menu', 'Programs');
    const first = path.join(base, 'Downloads', 'kosmos-win-x64');
    const second = path.join(base, 'Programs', 'Kosmos');
    for (const folder of [first, second]) { fs.mkdirSync(folder, { recursive: true }); fs.copyFileSync(EXE_PATH, path.join(folder, 'Kosmos.exe')); }
    const lnk = path.join(programs, 'Kosmos.lnk');
    const readBack = () => powershell("$s = (New-Object -ComObject WScript.Shell).CreateShortcut('" + lnk.replace(/'/g, "''") + "'); Write-Output ($s.TargetPath + '|' + $s.WorkingDirectory + '|' + $s.IconLocation + '|' + $s.Description)");

    assert.deepEqual(run('shortcut', programs, path.join(first, 'Kosmos.exe'), first), { code: 0, out: 'OK' });
    assert.ok(fs.existsSync(lnk), 'no shortcut was written');
    assert.equal(readBack(), [path.join(first, 'Kosmos.exe'), first, path.join(first, 'Kosmos.exe') + ',0', 'Open Kosmos'].join('|'));

    // kosmos#11106: the same shortcut again is not rewritten: same bytes, and the old time it was set back to.
    const old = new Date('2020-01-02T03:04:05Z');
    fs.utimesSync(lnk, old, old);
    const bytes = fs.readFileSync(lnk);
    assert.deepEqual(run('shortcut', programs, path.join(first, 'Kosmos.exe'), first), { code: 0, out: 'OK' });
    assert.ok(fs.readFileSync(lnk).equals(bytes), 'an unchanged shortcut was rewritten with other bytes');
    assert.equal(fs.statSync(lnk).mtimeMs, old.getTime(), 'an unchanged shortcut was rewritten (its time moved)');

    // A shortcut someone changed in a field Refresh sets (here: run minimised) is still put back, so the compare's
    // window clause can fail: its time moves and the window is normal again.
    powershell("$s = (New-Object -ComObject WScript.Shell).CreateShortcut('" + lnk.replace(/'/g, "''") + "'); $s.WindowStyle = 7; $s.Save()");
    const style = () => powershell("Write-Output (New-Object -ComObject WScript.Shell).CreateShortcut('" + lnk.replace(/'/g, "''") + "').WindowStyle");
    assert.equal(style(), '7', 'sanity: the shortcut was not changed to run minimised');
    fs.utimesSync(lnk, old, old);
    assert.deepEqual(run('shortcut', programs, path.join(first, 'Kosmos.exe'), first), { code: 0, out: 'OK' });
    assert.equal(style(), '1', 'a shortcut changed to run minimised was not put back');
    assert.notEqual(fs.statSync(lnk).mtimeMs, old.getTime(), 'a changed shortcut was left as it was');

    // The control: a new folder is written, and its time moves.
    fs.utimesSync(lnk, old, old);   // so the time check below can fail: the run above already moved it
    assert.deepEqual(run('shortcut', programs, path.join(second, 'Kosmos.exe'), second), { code: 0, out: 'OK' });
    assert.notEqual(fs.statSync(lnk).mtimeMs, old.getTime(), 'a shortcut for a new folder kept its old time');
    assert.equal(readBack(), [path.join(second, 'Kosmos.exe'), second, path.join(second, 'Kosmos.exe') + ',0', 'Open Kosmos'].join('|'));

    assert.deepEqual(run('unshortcut', programs), { code: 0, out: 'OK' });
    assert.ok(!fs.existsSync(lnk), 'the shortcut is still there');
    assert.deepEqual(run('unshortcut', programs), { code: 0, out: 'OK' }, 'removing a shortcut that is already gone is not a success');
  } finally {
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    after = realInstallFootprint();
  }
  assertFootprintUnchanged(t, before, after);
});

test('W-27b probe: the Apps entry is written under HKCU\\Software\\KosmosTest, every value read back with reg, then removed', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const before = realInstallFootprint();
  const id = crypto.randomUUID();
  const parent = 'Software\\KosmosTest\\' + id;
  const regPath = 'HKCU\\' + parent + '\\Kosmos';
  const reg = (...args) => spawnSync('reg.exe', args, { encoding: 'utf8', windowsHide: true });
  const values = () => {
    const r = reg('query', regPath);
    if (r.status !== 0) return null;
    const got = {};
    for (const line of String(r.stdout).split(/\r?\n/)) {
      const m = /^\s{4}(\S+)\s{4}(REG_\w+)\s{4}(.*)$/.exec(line);
      if (m) got[m[1]] = m[2] + ' ' + m[3];
    }
    return got;
  };
  let after = null;
  try {
    assert.equal(run('register', 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'C:\\K\\Kosmos.exe', 'C:\\K', '1', '1').code, 3,
      'the probe would write the REAL Uninstall key');
    const root = 'C:\\Users\\sam\\AppData\\Local\\Programs\\Kosmos, the second';
    const exe = root + '\\Kosmos.exe';
    assert.deepEqual(run('register', parent, exe, root, '0.6.60', '98765'), { code: 0, out: 'OK' });
    assert.deepEqual(values(), {
      DisplayName: 'REG_SZ Kosmos',
      DisplayIcon: 'REG_SZ "' + exe + '",0',
      DisplayVersion: 'REG_SZ 0.6.60',
      InstallLocation: 'REG_SZ ' + root,
      UninstallString: 'REG_SZ "' + exe + '" --uninstall',
      QuietUninstallString: 'REG_SZ "' + exe + '" --uninstall',
      NoModify: 'REG_DWORD 0x1',
      NoRepair: 'REG_DWORD 0x1',
      EstimatedSize: 'REG_DWORD 0x181cd',
      Publisher: 'REG_SZ Kosmos Agent Manager, Inc.',
    }, 'the entry is not exactly what Settings > Apps needs (a quoted icon path with its index, and the legal company as Publisher)');

    assert.deepEqual(run('register', parent, exe, root, '-', '0'), { code: 0, out: 'OK' });
    const refreshed = values();
    assert.equal(refreshed.DisplayVersion, undefined, 'a stale version was kept');
    assert.equal(refreshed.EstimatedSize, undefined);

    assert.deepEqual(run('unregister', parent), { code: 0, out: 'OK' });
    assert.equal(values(), null, 'the entry is still there');
    assert.deepEqual(run('unregister', parent), { code: 0, out: 'OK' }, 'removing an entry that is already gone is not a success');
  } finally {
    reg('delete', 'HKCU\\' + parent, '/f');
    const rest = reg('query', 'HKCU\\Software\\KosmosTest');
    if (rest.status === 0 && !/HKEY_CURRENT_USER\\Software\\KosmosTest\\/.test(String(rest.stdout))) reg('delete', 'HKCU\\Software\\KosmosTest', '/f');
    after = realInstallFootprint();
  }
  assertFootprintUnchanged(t, before, after);
});

/* ---- #5358: a terminal the person opens finds `kosmos` -------------------------------------------------------- */

test('#5358 source: the Path is the user\'s, read unexpanded, written as the kind it was, never through setx, and a move or an uninstall takes off only Kosmos\'s entry', () => {
  const write = method('WriteUserPath');
  assert.match(write, /Registry\.CurrentUser\.CreateSubKey\(userEnvironmentKey\)/, 'not the user\'s own environment');
  assert.match(SOURCE, /internal static string userEnvironmentKey = "Environment";/);
  assert.match(write, /GetValue\("Path", null, RegistryValueOptions\.DoNotExpandEnvironmentNames\)/, 'the Path is read expanded, so %USERPROFILE% entries would be written back as one person\'s folder');
  assert.match(write, /env\.SetValue\("Path", after, kind\);/, 'the Path is not written back as the kind it was');
  assert.doesNotMatch(CODE, /\bsetx\b/i, 'setx cuts a Path at 1024 characters');
  assert.doesNotMatch(CODE, /SetEnvironmentVariable\("Path"/, 'SetEnvironmentVariable(User) expands nothing and rewrites the kind');
  // kosmos#10482: the steps live in RegisterHere, shared by a launch (RefreshWindowsRegistration) and the board's
  // --refresh-registration, so the order is read there and the launch must still go through it.
  assert.match(method('RefreshWindowsRegistration'), /RegisterHere\(root\)/, 'a launch no longer runs the registration steps');
  const refresh = method('RegisterHere');
  assert.ok(refresh.indexOf('AddBinToUserPath(root)') > refresh.indexOf('RegisterUninstallEntry('), 'the Path entry is not added after the Apps entry that remembers it');
  assert.ok(refresh.indexOf('RegisterUninstallEntry(') > -1, 'the refresh no longer writes the Apps entry');
  const uninstall = method('Uninstall');
  assert.ok(uninstall.indexOf('RemoveBinFromUserPath()') > -1, 'the uninstall leaves the kosmos command on the Path');
  assert.ok(uninstall.indexOf('RemoveBinFromUserPath()') < uninstall.indexOf('RemoveUninstallEntry()'), 'the Apps entry, which remembers the Path entry, goes first');
});

test('#10184 source: the Path names bin\\terminal, the build ships kosmos.exe alone there, and kosmos.exe finds its CLI from it', () => {
  assert.match(CODE, /string add = Path\.Combine\(root, "bin", "terminal"\);/, 'the Path entry is not bin\\terminal');
  const build = fs.readFileSync(path.join(REPO, 'tools', 'build-kosmos-windows.sh'), 'utf8');
  assert.match(build, /^cp "\$KOSMOS_CLI_EXE" "\$STAGE\/bin\/terminal\/kosmos\.exe"$/m, 'the build does not put kosmos.exe in bin\\terminal');
  const terminalLines = build.split('\n').filter((l) => /\$STAGE\/bin\/terminal\b/.test(l));
  assert.deepEqual(terminalLines, ['mkdir -p "$STAGE/bin/terminal"', 'cp "$KOSMOS_CLI_EXE" "$STAGE/bin/terminal/kosmos.exe"'], 'something besides kosmos.exe goes in bin\\terminal, and PowerShell may pick it');
  const cli = fs.readFileSync(path.join(REPO, 'tools', 'windows', 'cli', 'KosmosCli.cs'), 'utf8').replace(/\/\/[^\n]*/g, '');
  assert.match(cli, /if \(string\.Equals\(Path\.GetFileName\(bin\.TrimEnd\('\\\\'\)\), "terminal", StringComparison\.OrdinalIgnoreCase\)\) bin = Path\.GetFullPath\(Path\.Combine\(bin, "\.\."\)\);/,
    'kosmos.exe in bin\\terminal does not use the bin folder above it');
  assert.match(build, /\*" bin\/terminal\/kosmos\.exe"\$'\\n'\*\) ;;/, 'the build does not check that its zip holds bin/terminal/kosmos.exe');
});

/* A zip-shaped folder for a NEW terminal: bin\ with the shipped kosmos.exe and kosmos.ps1 and a stub kosmos-cli.js that
   says its words, bin\terminal\ with kosmos.exe alone (what a person's Path names, #10184), runtime\node.exe. */
function stageCliZip(base) {
  const root = path.join(base, 'Programs', 'Kosmos');
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(path.join(root, 'runtime'));
  fs.copyFileSync(path.join(REPO, 'tools', 'windows', 'cli', 'kosmos.exe'), path.join(bin, 'kosmos.exe'));
  fs.mkdirSync(path.join(bin, 'terminal'));
  fs.copyFileSync(path.join(REPO, 'tools', 'windows', 'cli', 'kosmos.exe'), path.join(bin, 'terminal', 'kosmos.exe'));
  fs.copyFileSync(path.join(REPO, 'tools', 'windows', 'kosmos.ps1'), path.join(bin, 'kosmos.ps1'));
  fs.writeFileSync(path.join(bin, 'kosmos-cli.js'), [
    "const a = process.argv.slice(2);",
    "const i = a.indexOf('--kosmos-argv-file');",
    "const words = i === -1 ? a : JSON.parse(require('fs').readFileSync(a[i + 1], 'utf8'));",
    "console.log('KOSMOS-STUB ' + JSON.stringify(words));",
  ].join('\n'));
  try { fs.linkSync(process.execPath, path.join(root, 'runtime', 'node.exe')); }
  catch { fs.copyFileSync(process.execPath, path.join(root, 'runtime', 'node.exe')); }
  return root;
}

test('#5358 probe: install adds bin\\terminal to the user\'s Path once and keeps everything else; a move swaps it; uninstall takes it off; a full Path is left alone; and a NEW terminal then finds kosmos', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const reg = (...args) => spawnSync('reg.exe', args, { encoding: 'utf8', windowsHide: true });
  const realPath = () => { const r = reg('query', 'HKCU\\Environment', '/v', 'Path'); return r.status + '|' + String(r.stdout); };
  const realBefore = realPath();
  let realAfter = null;
  const parent = 'Software\\KosmosTest\\' + crypto.randomUUID();
  const envKey = 'HKCU\\' + parent + '\\Env';
  const userPath = () => {
    const r = reg('query', envKey, '/v', 'Path');
    if (r.status !== 0) return null;
    const m = /^\s{4}Path\s{4}(REG_\w+)\s{4}(.*)$/m.exec(String(r.stdout));
    return m ? m[1] + ' ' + m[2] : 'REG? ' + r.stdout;
  };
  const remembered = () => {
    const r = reg('query', 'HKCU\\' + parent + '\\Kosmos', '/v', 'KosmosPathEntry');
    const m = /KosmosPathEntry\s{4}REG_SZ\s{4}(.*)$/m.exec(String(r.stdout));
    return m ? m[1].trim() : null;
  };
  const base = scratch();
  try {
    assert.equal(run('userpath', 'Environment', 'add', 'C:\\K', '0').code, 3, 'the probe would write the REAL environment');
    const first = stageCliZip(base);
    // Review 1: with no Apps entry to remember it in, the Path is not touched (a move or an uninstall could not find it).
    assert.match(fields(run('userpath', parent, 'add', first, '0').out).result, /Apps entry[^\n]*missing/);
    assert.equal(userPath(), null, 'the Path was written with nowhere to remember the entry');
    // Kept SHORTER than first's path: the "no room" arm moves from second to first, and only a Path that grows is
    // checked for room.
    const second = path.join(base, 'D', 'Kosmos');
    const exe = path.join(first, 'Kosmos.exe');
    assert.deepEqual(run('register', parent, exe, first, '1.0.0', '1'), { code: 0, out: 'OK' });
    // The person's own Path: an expandable entry, another folder, and a trailing semicolon, all of which must survive.
    const own = '%USERPROFILE%\\tools;C:\\Other Tools;';
    assert.equal(reg('add', envKey, '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', own, '/f').status, 0);
    assert.equal(userPath(), 'REG_EXPAND_SZ ' + own, 'CONTROL: the seeded Path is not what this arm starts from');

    // A NEW terminal's Path, as Windows builds one: the machine's, then the user's, expanded.
    const terminalEnv = () => {
      const user = (userPath() || '').replace(/^REG_\w+ /, '').replace(/%USERPROFILE%/gi, os.userInfo().homedir);
      // The runner's own variables, less every spelling of Path (so only this one is read) and PSModulePath (a PowerShell
      // 7 parent's stops 5.1 loading its Security module, measured for #5385).
      const env = {};
      for (const [k, v] of Object.entries(process.env)) if (!['PATH', 'PSMODULEPATH'].includes(k.toUpperCase())) env[k] = v;
      env.Path = path.join(process.env.SystemRoot, 'System32') + ';' + path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0') + ';' + user;
      return env;
    };
    const STUB = /KOSMOS-STUB \["--version"\]/;
    const cmd = () => spawnSync('cmd.exe', ['/d', '/c', 'kosmos --version'], { cwd: base, encoding: 'utf8', windowsHide: true, timeout: 30000, env: terminalEnv() });
    const ps = (policy) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', policy, '-Command', 'kosmos --version'],
      { cwd: base, encoding: 'utf8', windowsHide: true, timeout: 60000, env: terminalEnv() });
    // CONTROL: before the duty, a new terminal does not find it (the person's report, 11-24).
    assert.doesNotMatch(String(cmd().stdout), STUB, 'CONTROL: a new cmd found kosmos before Kosmos added it to the Path');

    assert.deepEqual(fields(run('userpath', parent, 'add', first, '0').out), { result: 'OK', broadcasts: '1' });
    assert.equal(userPath(), 'REG_EXPAND_SZ ' + own + path.join(first, 'bin', 'terminal') + ';', 'bin\\terminal is not added once before the trailing ";", or the person\'s entries or the value\'s kind changed');
    assert.equal(remembered(), path.join(first, 'bin', 'terminal'), 'the Apps entry does not remember which Path entry is Kosmos\'s');

    // The point of the card: a NEW terminal finds it. cmd runs kosmos.exe.
    const c = cmd();
    assert.match(String(c.stdout), STUB, 'a new cmd does not find kosmos: ' + c.stdout + c.stderr);
    // #10184: the Path names bin\terminal, where kosmos.exe is alone, so PowerShell runs the exe whatever its execution
    // policy, the stock Restricted one included (bin\ beside it holds kosmos.ps1, which Restricted refuses).
    for (const policy of ['RemoteSigned', 'Restricted']) {
      const r = ps(policy);
      assert.match(String(r.stdout), STUB, 'a new PowerShell (' + policy + ') does not run kosmos: ' + r.stdout + r.stderr);
    }

    // Once: a second launch writes nothing and tells nobody.
    assert.deepEqual(fields(run('userpath', parent, 'add', first, '0').out), { result: 'OK', broadcasts: '0' });
    assert.equal(userPath(), 'REG_EXPAND_SZ ' + own + path.join(first, 'bin', 'terminal') + ';');

    // #10184: an earlier build put bin\ itself on the Path and recorded it. The next launch swaps it for bin\terminal.
    assert.equal(reg('add', 'HKCU\\' + parent + '\\Kosmos', '/v', 'KosmosPathEntry', '/t', 'REG_SZ', '/d', path.join(first, 'bin'), '/f').status, 0);
    assert.equal(reg('add', envKey, '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', own + path.join(first, 'bin') + ';', '/f').status, 0);
    // CONTROL for the Restricted arm above: with bin\ on the Path, Restricted refuses kosmos.ps1. So the policy did take
    // effect on this machine, and it is bin\terminal that makes PowerShell work.
    const fromBin = ps('Restricted');
    assert.doesNotMatch(String(fromBin.stdout), STUB, 'CONTROL: Restricted ran kosmos from bin\\, so the policy is not in force here and the arm above proves nothing');
    assert.match(String(fromBin.stderr), /kosmos\.ps1/i, 'CONTROL: under Restricted with bin\\ on the Path, PowerShell did not even find kosmos.ps1: ' + fromBin.stderr);
    assert.deepEqual(fields(run('userpath', parent, 'add', first, '0').out), { result: 'OK', broadcasts: '1' });
    assert.equal(userPath(), 'REG_EXPAND_SZ ' + own + path.join(first, 'bin', 'terminal') + ';', 'an earlier build\'s bin\\ entry was not swapped for bin\\terminal');
    assert.equal(remembered(), path.join(first, 'bin', 'terminal'));

    // Kosmos moved: the old entry goes, the new one comes, nothing else changes.
    assert.deepEqual(fields(run('userpath', parent, 'add', second, '0').out), { result: 'OK', broadcasts: '1' });
    assert.equal(userPath(), 'REG_EXPAND_SZ ' + own + path.join(second, 'bin', 'terminal') + ';', 'a move left the old entry or lost the person\'s');
    assert.equal(remembered(), path.join(second, 'bin', 'terminal'));

    // A Path with no room: nothing is written, and it says why.
    const full = fields(run('userpath', parent, 'add', first, '32700').out);
    assert.match(full.result, /nearly full/, 'a full Path was written past its limit');
    // Review 8: the new entry is refused, but the old one still comes off, so a new terminal does not run the old copy.
    assert.equal(full.broadcasts, '1');
    assert.equal(userPath(), 'REG_EXPAND_SZ ' + own, 'a move refused for room left the old folder on the Path');
    assert.equal(remembered(), null, 'a record names an entry no longer on the Path');

    // Review 6: a first add with no room is refused with no record left behind; a folder whose name holds ";" is never
    // added (unquoted, it would be two entries).
    const before = userPath();
    reg('delete', 'HKCU\\' + parent + '\\Kosmos', '/v', 'KosmosPathEntry', '/f');
    const fresh = fields(run('userpath', parent, 'add', first, '32700').out);
    assert.match(fresh.result, /nearly full/);
    assert.equal(remembered(), null, 'a refused first add left a record');
    assert.equal(userPath(), before);
    const semi = fields(run('userpath', parent, 'add', path.join(base, 'Tools;x', 'Kosmos'), '0').out);
    assert.match(semi.result, /";"/, 'a folder with ";" in its name was added');
    assert.equal(userPath(), before);
    // Review 9: a move INTO such a folder still takes the old entry off, as a move with no room does.
    assert.equal(reg('add', 'HKCU\\' + parent + '\\Kosmos', '/v', 'KosmosPathEntry', '/t', 'REG_SZ', '/d', path.join(second, 'bin', 'terminal'), '/f').status, 0);
    assert.equal(reg('add', envKey, '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', own + path.join(second, 'bin', 'terminal') + ';', '/f').status, 0);
    assert.match(fields(run('userpath', parent, 'add', path.join(base, 'Tools;x', 'Kosmos'), '0').out).result, /";"/);
    assert.equal(userPath(), before, 'a move into a folder with ";" left the old folder on the Path');
    assert.equal(remembered(), null);
    assert.equal(reg('add', 'HKCU\\' + parent + '\\Kosmos', '/v', 'KosmosPathEntry', '/t', 'REG_SZ', '/d', path.join(second, 'bin', 'terminal'), '/f').status, 0);

    // Review 5: a move stopped after the record was written and before the Path was (a crash, a sign-out). The record
    // names both folders, so the next launch still finds the old entry and takes it off.
    assert.equal(reg('add', 'HKCU\\' + parent + '\\Kosmos', '/v', 'KosmosPathEntry', '/t', 'REG_SZ', '/d', path.join(second, 'bin', 'terminal') + ';' + path.join(first, 'bin', 'terminal'), '/f').status, 0);
    assert.equal(reg('add', envKey, '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', own + path.join(second, 'bin', 'terminal') + ';', '/f').status, 0);
    assert.deepEqual(fields(run('userpath', parent, 'add', first, '0').out), { result: 'OK', broadcasts: '1' });
    assert.equal(userPath(), 'REG_EXPAND_SZ ' + own + path.join(first, 'bin', 'terminal') + ';', 'a move interrupted before the Path write left the old entry');
    assert.equal(remembered(), path.join(first, 'bin', 'terminal'));

    // Uninstall: exactly the person's own Path again, trailing semicolon included.
    // Uninstall in the middle of a move (both recorded): both come off.
    assert.equal(reg('add', 'HKCU\\' + parent + '\\Kosmos', '/v', 'KosmosPathEntry', '/t', 'REG_SZ', '/d', path.join(second, 'bin', 'terminal') + ';' + path.join(first, 'bin', 'terminal'), '/f').status, 0);
    assert.equal(reg('add', envKey, '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', own + path.join(second, 'bin', 'terminal') + ';' + path.join(first, 'bin', 'terminal') + ';', '/f').status, 0);
    assert.deepEqual(fields(run('userpath', parent, 'remove', first, '0').out), { result: 'OK', broadcasts: '1' });
    assert.equal(userPath(), 'REG_EXPAND_SZ ' + own, 'the uninstall did not give back exactly the person\'s Path');
    assert.deepEqual(fields(run('userpath', parent, 'remove', first, '0').out), { result: 'OK', broadcasts: '0' }, 'a second removal wrote or broadcast');
    assert.doesNotMatch(String(cmd().stdout), STUB, 'a new cmd still finds kosmos after the uninstall');

    // A person with no Path of their own: Kosmos makes one, and the uninstall leaves none, not an empty one.
    assert.equal(reg('delete', envKey, '/v', 'Path', '/f').status, 0);
    assert.equal(userPath(), null, 'CONTROL: the Path value is still there');
    assert.deepEqual(fields(run('userpath', parent, 'add', first, '0').out), { result: 'OK', broadcasts: '1' });
    assert.equal(userPath(), 'REG_EXPAND_SZ ' + path.join(first, 'bin', 'terminal'), 'a new Path is not just the entry, expandable');
    assert.deepEqual(fields(run('userpath', parent, 'remove', first, '0').out), { result: 'OK', broadcasts: '1' });
    assert.equal(userPath(), null, 'the uninstall left an empty Path value where the person had none');

    // Review 3: bin\ the person typed in themselves is not Kosmos's: it is not remembered, so a move or an uninstall
    // leaves it.
    reg('delete', 'HKCU\\' + parent + '\\Kosmos', '/v', 'KosmosPathEntry', '/f');
    const typed = 'C:\\Mine;' + path.join(first, 'bin', 'terminal');
    assert.equal(reg('add', envKey, '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', typed, '/f').status, 0);
    assert.deepEqual(fields(run('userpath', parent, 'add', first, '0').out), { result: 'OK', broadcasts: '0' });
    assert.equal(remembered(), null, 'an entry the person typed was remembered as Kosmos\'s');
    assert.deepEqual(fields(run('userpath', parent, 'remove', first, '0').out), { result: 'OK', broadcasts: '0' });
    assert.equal(userPath(), 'REG_EXPAND_SZ ' + typed, 'the uninstall took off an entry the person typed');
    // Review 11: typed with a variable, it is still the same folder.
    const local = process.env.LOCALAPPDATA;
    if (local && path.join(first, 'bin', 'terminal').toLowerCase().startsWith(local.toLowerCase() + '\\')) {
      const viaVar = 'C:\\Mine;%LOCALAPPDATA%' + path.join(first, 'bin', 'terminal').slice(local.length);
      assert.equal(reg('add', envKey, '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', viaVar, '/f').status, 0);
      assert.deepEqual(fields(run('userpath', parent, 'add', first, '0').out), { result: 'OK', broadcasts: '0' }, 'an entry typed with %LOCALAPPDATA% got a second copy');
      assert.equal(remembered(), null);
    } else t.diagnostic('the test folder is not under LOCALAPPDATA, so the variable arm did not run');
    // Review 9: typed in quotes, it is still the same folder: no second copy.
    const quoted = 'C:\\Mine;"' + path.join(first, 'bin', 'terminal') + '"';
    assert.equal(reg('add', envKey, '/v', 'Path', '/t', 'REG_EXPAND_SZ', '/d', quoted, '/f').status, 0);
    assert.deepEqual(fields(run('userpath', parent, 'add', first, '0').out), { result: 'OK', broadcasts: '0' }, 'a quoted entry for the same folder got a second copy');
    assert.equal(remembered(), null);
  } finally {
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    reg('delete', 'HKCU\\' + parent, '/f');
    const rest = reg('query', 'HKCU\\Software\\KosmosTest');
    if (rest.status === 0 && !/HKEY_CURRENT_USER\\Software\\KosmosTest\\/.test(String(rest.stdout))) reg('delete', 'HKCU\\Software\\KosmosTest', '/f');
    realAfter = realPath();
    if (realAfter !== realBefore) t.diagnostic('CONTROL FAILED: the runner\'s REAL user Path changed while the probe ran');
  }
  assert.equal(realAfter, realBefore, 'CONTROL: the runner\'s REAL user Path changed while the probe ran');
});

/**
 * A copy in "Downloads" with a real manifest, and a per-user programs folder that holds a Kosmos.exe
 * (or not), for the duties probe.
 */
function dutiesRig(withInstalledLauncher) {
  const base = scratch();
  const here = path.join(base, 'Downloads', 'kosmos-win-x64');
  const programs = path.join(base, 'Programs');
  fs.mkdirSync(here, { recursive: true });
  fs.writeFileSync(path.join(here, 'manifest.json'), JSON.stringify({ product: 'kosmos', platform: 'win32', version: '0.6.60' }));
  if (withInstalledLauncher) {
    fs.mkdirSync(path.join(programs, 'Kosmos'), { recursive: true });
    fs.writeFileSync(path.join(programs, 'Kosmos', 'Kosmos.exe'), 'MZ');
  }
  return { base, here, programs, installed: path.join(programs, 'Kosmos', 'Kosmos.exe'), kept: path.join(base, 'kept-here.txt') };
}

const MOVE = 'win32relocate.js:--move+end-board';
const COMPARE = 'win32relocate.js:--compare';
const UPDATE = 'win32update.js:--apply+from+wait';

test('🛑 finding 4 probe: a stale or same-build copy in Downloads hands off to the installed Kosmos and re-points NOTHING', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const r = dutiesRig(true);
  try {
    const got = fields(run('duties', r.here, r.programs, 'HANDOFF', 'ok', r.kept, 'person', 'temp').out);
    assert.deepEqual(got, { exit: '0', refreshed: 'False', started: r.installed, helpers: COMPARE, working: '-', told: '-' },
      'a stale copy re-pointed the Start menu, the Apps entry or the pointer, or did not start the installed Kosmos');
    const console = fields(run('duties', r.here, r.programs, 'HANDOFF', 'ok', r.kept, 'nobody', 'temp').out);
    assert.equal(console.refreshed, 'False', 'with --console a stale copy re-pointed everything');
  } finally { fs.rmSync(r.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('🛑 #3286 probe: a NEWER copy updates the installed Kosmos through the updater and starts it, so there is only ever one install', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const r = dutiesRig(true);
  try {
    for (const where of ['temp', 'elsewhere']) {
      assert.deepEqual(fields(run('duties', r.here, r.programs, 'NEWER', 'ok', r.kept, 'person', where).out),
        { exit: '0', refreshed: 'False', started: r.installed, helpers: COMPARE + ',' + UPDATE, working: 'Updating the Kosmos installed on this computer. Your agents keep their work; Kosmos restarts in a moment.', told: '-' },
        'a newer copy in ' + where + ' did not update the installed Kosmos and start it');
    }
    /* The updater said no, and the installed copy is idle: the move installs over it (keeping it as the
       updater's previous build) and the installed copy starts. */
    const REPLACE = 'win32relocate.js:--move+end-board+replace-older';
    assert.deepEqual(fields(run('duties', r.here, r.programs, 'NEWER', 'update-refused', r.kept, 'person', 'temp').out),
      { exit: '0', refreshed: 'False', started: r.installed, helpers: COMPARE + ',' + UPDATE + ',' + REPLACE, working: 'Installing Kosmos on this computer. This takes a moment.', told: '-' },
      'a refused update did not fall back to replacing an idle install');
    /* Both said no: a plain note, and this newer copy runs from here and re-points, as before #3286. */
    const refused = fields(run('duties', r.here, r.programs, 'NEWER', 'refused', r.kept, 'person', 'temp').out);
    assert.equal(refused.exit, 'null');
    assert.equal(refused.refreshed, 'True');
    assert.equal(refused.started, '-');
    assert.equal(refused.helpers, COMPARE + ',' + UPDATE + ',' + REPLACE);
    assert.equal(refused.told, 'NOTICE This Kosmos is newer than the one installed in ' + path.join(r.programs, 'Kosmos') + ', but it could not update it (the helper said no.). This newer Kosmos runs from here for now, and tries again the next time you open it.');
    /* The same version from another commit (the compare says NEWER, the updater and the move both refuse
       it): the note must not call it newer. */
    fs.writeFileSync(path.join(r.programs, 'Kosmos', 'manifest.json'), JSON.stringify({ product: 'kosmos', platform: 'win32', version: '0.6.60', source_sha: 'another' }));
    const rebuilt = fields(run('duties', r.here, r.programs, 'NEWER', 'refused', r.kept, 'person', 'temp').out);
    assert.equal(rebuilt.exit, 'null');
    assert.equal(rebuilt.told, 'NOTICE Another copy of Kosmos 0.6.60 is already installed in ' + path.join(r.programs, 'Kosmos') + ', so this one runs from here.');
    assert.doesNotMatch(rebuilt.told, /newer/, 'a same-version rebuild was called newer');
    fs.rmSync(path.join(r.programs, 'Kosmos', 'manifest.json'));
    const noHelper = fields(run('duties', r.here, r.programs, 'NEWER', 'null', r.kept, 'person', 'temp').out);
    assert.match(noHelper.told, /^NOTICE This Kosmos is newer .* could not update it \(the update did not say what happened \(the runtime would not start\)\)\./);
    assert.equal(noHelper.refreshed, 'True');
  } finally { fs.rmSync(r.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('🛑 #3286 review probe: SAME is an update that finished; a board the replace ended always runs again; a copy Kosmos was not pointed at is not installed', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const REPLACE = 'win32relocate.js:--move+end-board+replace-older';
  const r = dutiesRig(true);
  try {
    /* Finding 2: the update's report said REFUSED (the wait ran out), but the swap had happened: the move
       then finds this build installed (SAME), and that is success, not a run from Downloads. */
    assert.deepEqual(fields(run('duties', r.here, r.programs, 'NEWER', 'update-refused-same', r.kept, 'person', 'temp').out),
      { exit: '0', refreshed: 'False', started: r.installed, helpers: COMPARE + ',' + UPDATE + ',' + REPLACE, working: 'Installing Kosmos on this computer. This takes a moment.', told: '-' });
    /* Finding 1: the replace ended the board; the installed copy will not start. This copy carries on from
       here (exit null: its own start runs the board), never exit 1 with no board until the next sign-in. */
    const blocked = fields(run('duties', r.here, r.programs, 'NEWER', 'update-refused', r.kept, 'person', 'temp', '-', 'startfails').out);
    assert.equal(blocked.exit, 'null', 'a board the replace ended was left off');
    assert.equal(blocked.refreshed, 'True');
    assert.match(blocked.told, /^ERROR Kosmos is updated in .*, but it would not start from there \(blocked by antivirus\)\. This copy runs Kosmos from here for now/);
  } finally { fs.rmSync(r.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  /* Finding 5: in place, but Kosmos could not be pointed at it: the plain note, and a run from here. */
  const empty = dutiesRig(false);
  try {
    const unanchored = fields(run('duties', empty.here, empty.programs, 'NONE', 'unanchored', empty.kept, 'person', 'temp').out);
    assert.equal(unanchored.exit, 'null');
    assert.equal(unanchored.started, '-', 'a copy Kosmos was not pointed at was started as if installed');
    assert.match(unanchored.told, /^NOTICE Kosmos could not install itself in .*\. Kosmos was copied to .*, but it could not be set to start from there \(disk full\)\./);
    /* The first install's own start failure already ran from here (StaysHere), before this review. */
    const firstBlocked = fields(run('duties', empty.here, empty.programs, 'NONE', 'ok', empty.kept, 'person', 'temp', '-', 'startfails').out);
    assert.equal(firstBlocked.exit, 'null');
  } finally { fs.rmSync(empty.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('🛑 #3286 review finding 2 probe: a second launch during an install WAITS for it, rather than racing it', WINDOWS_ONLY, async (t) => {
  const run = probe(t);
  if (!run) return;
  const lock = 'Local\\KosmosTest.InstallOrUpdate.' + process.pid;
  const r = dutiesRig(false);
  const ready = path.join(r.base, 'held.txt');
  const HOLD_MS = 3000;
  const holder = spawn(probeExe(), ['holdlock', lock, String(HOLD_MS), ready], { windowsHide: true, stdio: 'ignore' });
  try {
    for (let i = 0; i < 100 && !fs.existsSync(ready); i++) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(fs.existsSync(ready), 'the first launch never took the lock');
    const second = fields(run('duties', r.here, r.programs, 'NONE', 'ok', r.kept, 'person', 'temp', { env: { ...process.env, PROBE_INSTALL_LOCK: lock } }).out);
    assert.ok(Number(second.ms) >= HOLD_MS - 1000, 'the second launch did not wait for the first (' + second.ms + ' ms)');
    assert.equal(second.exit, '0', 'the second launch did not carry on once the first let go');
  } finally {
    try { holder.kill(); } catch { /* already gone */ }
    fs.rmSync(r.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('🛑 round 2 finding 4 probe: an old copy in a folder that is NOT cleaned up hands off and re-points nothing; with nothing installed it runs where it is', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const r = dutiesRig(true);
  try {
    assert.deepEqual(fields(run('duties', r.here, r.programs, 'HANDOFF', 'ok', r.kept, 'person', 'elsewhere').out),
      { exit: '0', refreshed: 'False', started: r.installed, helpers: COMPARE, working: '-', told: '-' },
      'a stale copy outside a temporary place re-pointed the Start menu, the Apps entry or the pointer');
    assert.deepEqual(fields(run('duties', r.here, r.programs, 'NONE', 'ok', r.kept, 'person', 'elsewhere').out),
      { exit: 'null', refreshed: 'True', started: '-', helpers: COMPARE, working: '-', told: '-' }, 'a folder somebody chose, not a cleaned-up one, was installed from');
  } finally { fs.rmSync(r.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('🛑 #3286 probe: from a cleaned-up place with nothing installed, Kosmos installs itself WITHOUT asking and starts the installed copy; a refusal is a plain note', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const empty = dutiesRig(false);
  try {
    const target = path.join(empty.programs, 'Kosmos');
    /* A person at the desktop, and nobody (--console): both install, neither is asked anything. */
    for (const who of ['person', 'nobody']) {
      assert.deepEqual(fields(run('duties', empty.here, empty.programs, 'NONE', 'ok', empty.kept, who, 'temp').out),
        { exit: '0', refreshed: 'False', started: empty.installed, helpers: MOVE, working: 'Installing Kosmos on this computer. This takes a moment.', told: '-' },
        'Kosmos did not install itself from Downloads (' + who + ')');
    }
    const refused = fields(run('duties', empty.here, empty.programs, 'NONE', 'refused', empty.kept, 'person', 'temp').out);
    assert.equal(refused.exit, 'null');
    assert.equal(refused.refreshed, 'True', 'a copy that could not install did not keep its Start menu entry pointing at itself');
    assert.equal(refused.told, 'NOTICE Kosmos could not install itself in ' + target + ', so it is running from your Downloads folder for now. the helper said no. /  / If that folder is cleaned up, Kosmos stops working. Kosmos tries again the next time you open it from here.');
    assert.doesNotMatch(refused.told, /\?/, 'the note asks a question');
    const noHelper = fields(run('duties', empty.here, empty.programs, 'NONE', 'null', empty.kept, 'person', 'temp').out);
    assert.match(noHelper.told, /^NOTICE Kosmos could not install itself .* The copy did not say what happened \(the runtime would not start\)\./);
    fs.rmSync(path.join(empty.here, 'manifest.json'));
    assert.deepEqual(fields(run('duties', empty.here, empty.programs, 'NONE', 'ok', empty.kept, 'person', 'temp').out),
      { exit: 'null', refreshed: 'False', started: '-', helpers: '', working: '-', told: '-' }, 'a folder that is not a real build did an installer\'s job');
  } finally { fs.rmSync(empty.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  /* A compare that could not run, with a Kosmos.exe installed: carries on as with nothing installed, and
     the install then meets whatever is in the target (the engine refuses a folder holding other files). */
  const r = dutiesRig(true);
  try {
    const failed = fields(run('duties', r.here, r.programs, 'fail', 'refused', r.kept, 'person', 'temp').out);
    assert.equal(failed.helpers, COMPARE + ',' + MOVE, 'a compare that could not run did not fall back to installing');
    assert.equal(failed.refreshed, 'True');
  } finally { fs.rmSync(r.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

/* ---- the round 3 review, fixed in round 4 ------------------------------------ */

test('round 3 finding 5 probe: a compare helper that hangs is stopped after compareTimeoutMs, and the launcher carries on as with no installed copy', WINDOWS_ONLY, async (t) => {
  const run = probe(t);
  if (!run) return;
  const r = dutiesRig(true);
  const pidFile = path.join(r.base, 'helper.pid');
  const helperPid = () => (fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : null);
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  try {
    const engine = path.join(r.here, 'app', 'engine');
    fs.mkdirSync(engine, { recursive: true });
    fs.writeFileSync(path.join(engine, 'win32relocate.js'),
      'require("node:fs").writeFileSync(' + JSON.stringify(pidFile) + ', String(process.pid));\nsetInterval(() => {}, 1000);\n');
    const hung = fields(run('comparetimeout', r.here, r.programs, process.execPath, '1500').out);
    assert.equal(hung.outcome, 'NoInstalledCopy', JSON.stringify(hung));
    assert.ok(Number(hung.elapsed) >= 1400 && Number(hung.elapsed) < 10000, 'the launcher did not wait its limit, then carry on: ' + hung.elapsed + 'ms');
    const pid = helperPid();
    assert.ok(pid, 'the stand-in never ran, so the limit was not what stopped the wait');
    for (let i = 0; i < 50 && alive(pid); i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(alive(pid), false, 'the helper that passed its limit was left running');

    /* The control: the same real runner, a stand-in that answers, is read. */
    fs.rmSync(pidFile, { force: true });
    fs.writeFileSync(path.join(engine, 'win32relocate.js'),
      'const a = process.argv;\nrequire("node:fs").writeFileSync(a[a.indexOf("--report") + 1], "NEWER x\\r\\n");\n');
    assert.equal(fields(run('comparetimeout', r.here, r.programs, process.execPath, '10000').out).outcome, 'NewerThanInstalledCopy');
  } finally {
    const pid = helperPid();
    if (pid && alive(pid)) { try { process.kill(pid); } catch { /* already gone */ } }
    fs.rmSync(r.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

/** The installed copy (Programs\Kosmos) and a newer-looking copy elsewhere for the pointer to name. */
function pointerRig() {
  const base = scratch();
  const programs = path.join(base, 'Programs');
  const here = path.join(programs, 'Kosmos');
  const pointed = path.join(base, 'Downloads', 'kosmos-win-x64-0.6.61');
  for (const dir of [here, pointed]) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ product: 'kosmos', platform: 'win32', version: '0.6.60' }));
    fs.writeFileSync(path.join(dir, 'Kosmos.exe'), 'MZ');
  }
  return { base, programs, here, pointed, kept: path.join(base, 'kept-here.txt') };
}

test('🛑 round 3 finding 6 probe: the installed copy hands off to a newer copy the pointer names and re-points nothing; otherwise it runs and re-points, never handing off to itself or to nothing', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const r = pointerRig();
  try {
    const duties = (verdict, pointedAt) => fields(run('duties', r.here, r.programs, verdict, 'ok', r.kept, 'person', 'elsewhere', pointedAt).out);
    /* #3286: running Kosmos.exe from the installed location does nothing new: no install, no update. */
    assert.deepEqual(duties('HANDOFF', r.pointed), { exit: '0', refreshed: 'False', started: path.join(r.pointed, 'Kosmos.exe'), helpers: 'win32relocate.js:--compare-pointer', working: '-', told: '-' },
      'the installed copy moved the pointer back from a newer copy, or did not start it');
    const runsHere = { exit: 'null', refreshed: 'True', started: '-', helpers: 'win32relocate.js:--compare-pointer', working: '-', told: '-' };
    assert.deepEqual(duties('NONE', r.pointed), runsHere, 'a pointer that names no newer copy did not run and re-point here');
    assert.deepEqual(duties('HANDOFF', r.here), runsHere, 'the installed copy handed off to itself');
    assert.deepEqual(duties('HANDOFF', path.join(r.base, 'gone')), runsHere, 'the installed copy handed off to a copy that is not there');
    assert.deepEqual(duties('fail', r.pointed), runsHere, 'a compare that could not run stopped the installed copy');
  } finally { fs.rmSync(r.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

/**
 * Holds a file open with FileShare.None from a PowerShell child, as a running node.exe or an editor
 * holds one. It lets go after `letGoAfterMs` when given (a Kosmos that is just closing), else holds for
 * two minutes. Resolves once the child says it holds it, or null when PowerShell could not.
 */
async function holdWithoutSharing(file, readyFile, letGoAfterMs) {
  const quote = (p) => "'" + p.replace(/'/g, "''") + "'";
  const script = [
    "$ErrorActionPreference = 'Stop'",
    '$held = [System.IO.File]::Open(' + quote(file) + ', [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)',
    '[System.IO.File]::WriteAllText(' + quote(readyFile) + ", 'held')",
    letGoAfterMs ? 'Start-Sleep -Milliseconds ' + Number(letGoAfterMs) : 'Start-Sleep -Seconds 120',
    '$held.Close()',
  ].join('\r\n');
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { windowsHide: true, stdio: 'ignore', env: realProfileEnv() });
  const release = () => new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) { resolve(); return; }
    child.once('exit', () => resolve());
    child.kill();
  });
  for (let waited = 0; waited < 30000; waited += 100) {
    if (fs.existsSync(readyFile)) return { release };
    if (child.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await release();
  return null;
}

test('🛑 round 3 finding 4: a file another process holds open (FileShare.None) defeats the REAL delete, is named, and the launcher keeps the Start menu and Apps entries', WINDOWS_ONLY, async (t) => {
  const run = probe(t);
  if (!run) return;
  const uninstaller = require('./engine/win32uninstall');
  const base = scratch();
  const parent = 'Software\\KosmosTest\\' + crypto.randomUUID();
  let holder = null;
  try {
    const rig = heldRuntimeRig(base);
    const { runtimeDir, locked } = rig;
    holder = await holdWithoutSharing(locked, path.join(base, 'holder-ready'));
    if (!holder) { t.skip('PowerShell could not start and hold a file open here'); return; }
    assert.throws(() => fs.readFileSync(locked), /EBUSY|EPERM/, 'CONTROL: the file is not actually held without sharing');

    const removalStartedAt = Date.now();
    const result = await removeWithNoKosmosTasks(rig);
    assert.equal(result.ok, false, 'a removal that could not delete a held file said it was clean: ' + JSON.stringify(result));
    const leftover = result.left.find((l) => l.startsWith('Kosmos\'s runtime folder (' + runtimeDir + ')'));
    assert.ok(leftover, 'the held runtime folder is not named: ' + JSON.stringify(result.left));
    const tookMs = Date.now() - removalStartedAt;
    t.diagnostic('the removal took ' + tookMs + 'ms; it said: ' + leftover);
    assert.ok(tookMs >= (uninstaller.FOLDER_DELETE_TRIES - 1) * uninstaller.FOLDER_DELETE_WAIT_MS * 0.9,
      'the delete gave up after ' + tookMs + 'ms instead of trying again while the file was held');
    assert.ok(fs.existsSync(locked), 'the held file is gone, so this did not test a lock');

    const exe = path.join(base, 'Programs', 'Kosmos', 'Kosmos.exe');
    fs.mkdirSync(path.dirname(exe), { recursive: true });
    fs.copyFileSync(EXE_PATH, exe);
    const lines = uninstaller.reportText(result).split('\r\n').filter(Boolean).join('|');
    const launcher = fields(run('uninstall', 'person', 'yes,no', lines, path.join(base, 'Start Menu', 'Programs'), parent, path.join(base, 'kept-here.txt'), exe).out);
    assert.equal(launcher.code, '1');
    assert.deepEqual([launcher.shortcut, launcher.key, launcher.kept], ['True', 'True', 'True'],
      'the launcher took away the Start menu entry, the Apps entry or its memory while a folder was left behind');
    assert.ok(launcher.told.includes(runtimeDir), 'the person is not told which folder was left: ' + launcher.told);
  } finally {
    if (holder) await holder.release();
    spawnSync('reg.exe', ['delete', 'HKCU\\' + parent, '/f'], { windowsHide: true });
    const rest = spawnSync('reg.exe', ['query', 'HKCU\\Software\\KosmosTest'], { encoding: 'utf8', windowsHide: true });
    if (rest.status === 0 && !/HKEY_CURRENT_USER\\Software\\KosmosTest\\/.test(String(rest.stdout))) spawnSync('reg.exe', ['delete', 'HKCU\\Software\\KosmosTest', '/f'], { windowsHide: true });
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

/** A scratch <LOCALAPPDATA>\Kosmos with runtime files in it, as a Kosmos that was just ended leaves it. */
function heldRuntimeRig(base) {
  const env = { APPDATA: path.join(base, 'Roaming'), LOCALAPPDATA: path.join(base, 'Local'), USERNAME: 'someone', USERDOMAIN: 'BOX' };
  const home = path.join(base, 'Users', 'someone');
  const runtimeDir = path.join(env.LOCALAPPDATA, 'Kosmos');
  const locked = path.join(runtimeDir, 'runtime', 'node.exe');
  fs.mkdirSync(path.dirname(locked), { recursive: true });
  fs.writeFileSync(locked, 'MZ held open');
  fs.writeFileSync(path.join(runtimeDir, 'runtime', 'engine-path'), 'C:\\somewhere\\app\\engine');
  return { env, home, runtimeDir, locked };
}

/** The real removal over that folder, its folder delete NOT replaced, with no Kosmos tasks and no board. */
async function removeWithNoKosmosTasks(rig) {
  const uninstaller = require('./engine/win32uninstall');
  const win32job = require('./engine/win32job');
  const win32board = require('./engine/win32board');
  const noKosmosTasks = (args) => (args[0] === '/Query' && !args.includes('/TN')
    ? { ok: true, out: '"\\Microsoft\\Windows\\Defrag\\ScheduledDefrag","N/A","Ready"\r\n' }
    : { ok: true, out: 'SUCCESS' });
  win32job.setRunner(noKosmosTasks);
  win32board.setRunner(noKosmosTasks);
  try {
    return await uninstaller.uninstall({
      platform: 'win32', env: rig.env, home: rig.home, projectsRoot: path.join(rig.home, 'Kosmos', 'Projects'), port: 16180,
      probe: async () => ({ answering: false, outcome: 'refused', identity: null, startedByTask: null }), sleep: async () => {},
      liveExecutionAllowed: () => true,
    });
  } finally { win32job.setRunner(null); win32board.setRunner(null); }
}

test('🛑 round 3 finding 4: a file let go of while the REAL delete tries again is deleted, so a Kosmos that is just closing is removed cleanly', WINDOWS_ONLY, async (t) => {
  const LET_GO_AFTER_MS = 1500;
  const base = scratch();
  let holder = null;
  try {
    const rig = heldRuntimeRig(base);
    holder = await holdWithoutSharing(rig.locked, path.join(base, 'holder-ready'), LET_GO_AFTER_MS);
    if (!holder) { t.skip('PowerShell could not start and hold a file open here'); return; }
    assert.throws(() => fs.readFileSync(rig.locked), /EBUSY|EPERM/, 'CONTROL: the file is not actually held without sharing');
    const startedAt = Date.now();
    const result = await removeWithNoKosmosTasks(rig);
    assert.equal(result.ok, true, 'the folder was not deleted once the file was let go of: ' + JSON.stringify(result.left));
    assert.ok(!fs.existsSync(rig.runtimeDir));
    t.diagnostic('deleted after ' + (Date.now() - startedAt) + 'ms, once the file was let go of');
  } finally {
    if (holder) await holder.release();
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('🛑 uninstall probe: nobody to ask, or a No, runs nothing and removes nothing', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const base = scratch();
  const parent = 'Software\\KosmosTest\\' + crypto.randomUUID();
  try {
    const exe = path.join(base, 'Programs', 'Kosmos', 'Kosmos.exe');
    fs.mkdirSync(path.dirname(exe), { recursive: true });
    fs.copyFileSync(EXE_PATH, exe);
    const programs = path.join(base, 'Start Menu', 'Programs');
    const kept = path.join(base, 'kept-here.txt');
    const nobody = fields(run('uninstall', 'nobody', 'yes,yes', 'DONE x', programs, parent, kept, exe).out);
    assert.deepEqual({ ...nobody, told: undefined }, { code: '2', asked: '0', helper: '-', shortcut: 'True', key: 'True', kept: 'True', window: '-', path: '(none)', told: undefined });
    const no = fields(run('uninstall', 'person', 'no', 'DONE x', programs, parent, kept, exe).out);
    assert.deepEqual({ ...no, told: undefined }, { code: '0', asked: '1', helper: '-', shortcut: 'True', key: 'True', kept: 'True', window: '-', path: '(none)', told: undefined },
      'something ran after a No to the first question');
  } finally {
    spawnSync('reg.exe', ['delete', 'HKCU\\' + parent, '/f'], { windowsHide: true });
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('🛑 uninstall probe: a clean removal takes the shortcut, the Apps entry and the kept-here memory; anything left keeps all three', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const base = scratch();
  const parent = 'Software\\KosmosTest\\' + crypto.randomUUID();
  try {
    const exe = path.join(base, 'Programs', 'Kosmos', 'Kosmos.exe');
    fs.mkdirSync(path.dirname(exe), { recursive: true });
    fs.copyFileSync(EXE_PATH, exe);
    const programs = path.join(base, 'Start Menu', 'Programs');
    const kept = path.join(base, 'kept-here.txt');

    const clean = fields(run('uninstall', 'person', 'yes,no', 'DONE removed x|NOTE Your projects were kept in P.', programs, parent, kept, exe).out);
    assert.equal(clean.code, '0');
    assert.equal(clean.asked, '2');
    assert.equal(clean.window, 'closed-before-removal', '#1118: an open Kosmos window was not closed before the removal deleted its web profile');
    assert.match(clean.helper, new RegExp('^win32uninstall\\.js --uninstall --root "' + path.dirname(exe).replace(/[\\^$.*+?()[\]{}|]/g, '\\$&') + '" --port \\d+$'),
      'a No to the chats question still asked for them to be deleted, or the helper was not told the board\'s port');
    assert.deepEqual([clean.shortcut, clean.key, clean.kept], ['False', 'False', 'False'], 'a clean removal left the Start menu entry, the Apps entry or the memory');
    assert.ok(clean.told.startsWith('NOTICE Kosmos is removed. You can now delete the folder ' + path.dirname(exe) + '.'), clean.told);
    assert.ok(clean.told.includes('Your projects were kept in P.'), clean.told);

    const partial = fields(run('uninstall', 'person', 'yes,yes', 'LEFT the startup job for the agent "ava" (Kosmos\\agent-ava), which is still in Task Scheduler', programs, parent, kept, exe,
      { env: { ...process.env, PROBE_SEED_PATH: 'C:\\Other;BIN' } }).out);
    assert.equal(partial.path, 'C:\\Other;BIN', '#5358: an uninstall that could not finish took Kosmos\'s Path entry off');
    assert.equal(partial.code, '1');
    assert.match(partial.helper, / --delete-data /, 'a yes to the chats question was not passed on');
    assert.deepEqual([partial.shortcut, partial.key, partial.kept], ['True', 'True', 'True'],
      'an uninstall that could not finish removed the Start menu entry, the Apps entry or the memory, so it cannot be run again');
    assert.ok(partial.told.startsWith('ERROR Kosmos could not remove everything.'), partial.told);
    assert.ok(partial.told.includes('Kosmos\\agent-ava') && partial.told.includes('still in the Start menu and in Settings > Apps'), partial.told);
    spawnSync('reg.exe', ['delete', 'HKCU\\' + parent + '\\Env', '/f'], { windowsHide: true });

    // #5358: a clean removal takes Kosmos's Path entry off and leaves the person's; a Path that is not text holds nothing
    // of Kosmos's and does not hold the uninstall up; a Path it cannot open keeps the shortcut and the Apps entry
    // (which remembers the entry), so the uninstall can be run again.
    const withPath = fields(run('uninstall', 'person', 'yes,no', 'DONE removed x', programs, parent, kept, exe,
      { env: { ...process.env, PROBE_SEED_PATH: '%USERPROFILE%\\tools;BIN;C:\\Other;' } }).out);
    assert.equal(withPath.code, '0', withPath.told);
    assert.equal(withPath.path, '%USERPROFILE%\\tools;C:\\Other;', 'the uninstall did not take exactly Kosmos\'s entry off the Path');
    assert.deepEqual([withPath.shortcut, withPath.key, withPath.kept], ['False', 'False', 'False']);
    const binaryPath = fields(run('uninstall', 'person', 'yes,no', 'DONE removed x', programs, parent, kept, exe,
      { env: { ...process.env, PROBE_SEED_PATH: 'binary' } }).out);
    assert.equal(binaryPath.code, '0', 'a Path that is not text (Kosmos never added to it) held the uninstall up: ' + binaryPath.told);
    assert.equal(binaryPath.path, 'binary', 'a Path that is not text was rewritten');
    assert.deepEqual([binaryPath.shortcut, binaryPath.key, binaryPath.kept], ['False', 'False', 'False']);
    const stuckPath = fields(run('uninstall', 'person', 'yes,no', 'DONE removed x', programs, parent, kept, exe,
      { env: { ...process.env, PROBE_SEED_PATH: 'unwritable' } }).out);
    assert.equal(stuckPath.code, '1');
    assert.deepEqual([stuckPath.shortcut, stuckPath.key], ['True', 'True'],
      'a Path entry that could not be taken off still removed the Start menu entry or the Apps entry that remembers it');
    assert.ok(stuckPath.told.includes('in your Path') && stuckPath.told.includes('still in the Start menu and in Settings > Apps'), stuckPath.told);
    spawnSync('reg.exe', ['delete', 'HKCU\\' + parent + '\\Env', '/f'], { windowsHide: true });

    const broken = fields(run('uninstall', 'person', 'yes,no', 'null', programs, parent, kept, exe).out);
    assert.equal(broken.code, '1');
    assert.deepEqual([broken.shortcut, broken.key, broken.kept], ['True', 'True', 'True']);
    assert.ok(broken.told.includes('because the removal could not run (the removal helper would not start)'), broken.told);
  } finally {
    spawnSync('reg.exe', ['delete', 'HKCU\\' + parent, '/f'], { windowsHide: true });
    const rest = spawnSync('reg.exe', ['query', 'HKCU\\Software\\KosmosTest'], { encoding: 'utf8', windowsHide: true });
    if (rest.status === 0 && !/HKEY_CURRENT_USER\\Software\\KosmosTest\\/.test(String(rest.stdout))) spawnSync('reg.exe', ['delete', 'HKCU\\Software\\KosmosTest', '/f'], { windowsHide: true });
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test('W-06 probe: Downloads, a redirected Desktop, OneDrive and a temporary folder are each named; anywhere else is not', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const profile = 'C:\\ProbeUsers\\sam';
  const places = [
    'D:\\Moved\\Downloads', profile + '\\OneDrive\\Desktop', profile, profile + '\\OneDrive', 'E:\\OneDrive - Contoso', profile + '\\AppData\\Local\\Temp',
  ];
  const placeOf = (folder) => run('place', folder, ...places).out;
  assert.equal(placeOf(profile + '\\Downloads\\kosmos-win-x64'), 'your Downloads folder', '%USERPROFILE%\\Downloads is not caught');
  assert.equal(placeOf('D:\\Moved\\Downloads\\kosmos-win-x64'), 'your Downloads folder', 'a Downloads folder moved elsewhere is not caught');
  assert.equal(placeOf(profile + '\\Downloads'), 'your Downloads folder');
  assert.equal(placeOf(profile + '\\OneDrive\\Desktop\\Kosmos'), 'your Desktop', 'a OneDrive-redirected Desktop is not named as the Desktop');
  assert.equal(placeOf(profile + '\\OneDrive\\Documents\\Kosmos'), 'your OneDrive folder');
  assert.equal(placeOf('E:\\OneDrive - Contoso\\Apps\\Kosmos'), 'your OneDrive folder', '%OneDriveCommercial% is not caught');
  assert.equal(placeOf(profile + '\\AppData\\Local\\Temp\\7zO1A2B\\Kosmos'), 'a temporary folder');
  assert.equal(placeOf(profile + '\\AppData\\Local\\Programs\\Kosmos'), '(none)');
  assert.equal(placeOf(profile + '\\DownloadsArchive\\Kosmos'), '(none)', 'a sibling that merely starts with Downloads was caught');
  assert.equal(run('place', 'C:\\Tools\\Kosmos', '-', '-', '-', 'C:\\', '-', '-').out, '(none)', 'OneDrive set to a whole drive claimed every folder on it');
});

test('W-06 probe: the real Known Folder Desktop is the one Windows reports, redirected or not, and the move goes to Programs\\Kosmos', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const [desktop, downloads, target] = run('knownfolders', { env: realProfileEnv() }).out.split('|');
  const windowsSays = powershell("Write-Output ([Environment]::GetFolderPath('Desktop') + '|' + [Environment]::GetFolderPath('LocalApplicationData'))").split('|');
  if (windowsSays.length !== 2 || !windowsSays[0]) { t.skip('PowerShell could not read the real Known Folders here: ' + JSON.stringify(windowsSays)); return; }
  assert.equal(desktop.toLowerCase(), windowsSays[0].toLowerCase(), 'the launcher reads a different Desktop than Windows reports');
  assert.ok(downloads && path.win32.isAbsolute(downloads), 'no Downloads folder: ' + downloads);
  assert.equal(target.toLowerCase(), path.win32.join(windowsSays[1], 'Programs', 'Kosmos').toLowerCase());
  t.diagnostic('Desktop on this machine: ' + desktop + (/OneDrive/i.test(desktop) ? ' (redirected by OneDrive)' : ''));
});

test('probe: a real build names kosmos and win32 at the top of its manifest, and its version is Kosmos\'s, not Node\'s', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const base = scratch();
  try {
    const write = (name, text) => { const dir = path.join(base, name); fs.mkdirSync(dir); if (text !== null) fs.writeFileSync(path.join(dir, 'manifest.json'), text); return dir; };
    assert.equal(run('manifest', write('nodeFirst', '{ "node": { "version": "v26.1.0" }, "product": "kosmos", "platform": "win32", "version": "0.6.60" }')).out, 'True|0.6.60');
    const built = fs.readFileSync(path.join(REPO, 'tools', 'build-kosmos-windows.sh'), 'utf8').match(/cat > "\$STAGE\/manifest\.json" <<JSON\n([\s\S]*?)\nJSON/)[1]
      .replace('$ARCH', 'x64').replace('$_ver', '0.6.61').replace('$SOURCE_SHA', 'abc').replace('$SOURCE_DIRTY', 'false').replace('$NODE_VERSION', '26.1.0').replace('$NODE_SHA', 'def');
    assert.equal(run('manifest', write('buildScript', built)).out, 'True|0.6.61', 'the build script\'s manifest is not read as a real build with its version');
    assert.equal(run('manifest', write('none', null)).out, 'False|', 'a folder with no manifest is a real build');
    assert.equal(run('manifest', write('mac', '{"product":"kosmos","platform":"darwin","version":"1"}')).out, 'False|1');
    assert.equal(run('manifest', write('nested', '{"x":{"product":"kosmos","platform":"win32"}}')).out, 'False|', 'nested keys were read as the manifest\'s own');
    assert.equal(run('manifest', write('escaped', '{"product":"kos\\u006dos","platform":"win32","version":"0.6.\\"60"}')).out, 'True|0.6."60');
    assert.equal(run('manifest', write('broken', '{"product":"kosmos","platform":"win')).out, 'False|');
  } finally { fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('probe: the size Settings > Apps shows counts the build\'s folders and the exe, never the rest of the folder', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  const base = scratch();
  try {
    const put = (rel, bytes) => { fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true }); fs.writeFileSync(path.join(base, rel), Buffer.alloc(bytes)); };
    put('app\\server.js', 3000);
    put('app\\engine\\deep\\x.js', 5000);
    put('bin\\kosmos-cli.js', 1024);
    put('runtime\\node.exe', 8192);
    put('Kosmos.exe', 2048);
    put('Downloads-junk.iso', 10 * 1024 * 1024);
    put('Projects\\garden\\big.bin', 1024 * 1024);
    assert.equal(run('size', base, path.join(base, 'Kosmos.exe')).out, String(Math.ceil((3000 + 5000 + 1024 + 8192 + 2048) / 1024)));
  } finally { fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('probe: an argument that ends in a backslash cannot escape its closing quote', WINDOWS_ONLY, (t) => {
  const run = probe(t);
  if (!run) return;
  assert.equal(run('quote', 'C:\\').out, '"C:\\\\"');
  assert.equal(run('quote', 'C:\\Users\\sam\\Kosmos').out, '"C:\\Users\\sam\\Kosmos"');
});

/* ---- the shipped exe, where it provably does nothing -------------------------- */

test('🛑 Kosmos.exe --uninstall with nobody to confirm does nothing at all, and says why', WINDOWS_ONLY, (t) => {
  const before = realInstallFootprint();
  const base = scratch();
  let after = null;
  try {
    const folder = path.join(base, 'Kosmos');
    const marker = path.join(base, 'the-helper-ran');
    fs.mkdirSync(path.join(folder, 'runtime'), { recursive: true });
    fs.mkdirSync(path.join(folder, 'app', 'engine'), { recursive: true });
    fs.copyFileSync(EXE_PATH, path.join(folder, 'Kosmos.exe'));
    /* A real node and a stand-in helper that leaves a marker, so a launcher that ran it anyway
       would be caught rather than failing to start an empty file. */
    fs.copyFileSync(process.execPath, path.join(folder, 'runtime', 'node.exe'));
    fs.writeFileSync(path.join(folder, 'app', 'engine', 'win32uninstall.js'), "require('node:fs').writeFileSync(" + JSON.stringify(marker) + ", process.argv.join(' '));\n");
    const env = { ...process.env };
    delete env.PORT;
    const r = spawnSync(path.join(folder, 'Kosmos.exe'), ['--uninstall', '--console'], { env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000, windowsHide: true, encoding: 'utf8' });
    assert.equal(r.error, undefined, 'Kosmos.exe did not run: ' + (r.error && r.error.message));
    const said = (r.stdout || '') + (r.stderr || '');
    assert.equal(r.status, 2, said);
    assert.ok(said.includes(constant('UninstallNeedsAPersonMessage').slice(0, 60)), said);
    assert.ok(!fs.existsSync(marker), 'the uninstall helper ran with nobody to confirm it');
    assert.ok(!said.includes('Starting Kosmos'), '--uninstall went on to launch Kosmos');
  } finally {
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    after = realInstallFootprint();
  }
  assertFootprintUnchanged(t, before, after);
});

test('#5645: the scratch base is the LONG form even when TEMP is spelled as an 8.3 short name', WINDOWS_ONLY, (t) => {
  const long = scratchBase();
  // The base is already in its expanded form. On a runner whose TEMP is short this fails if scratchBase() ever goes back
  // to plain os.tmpdir() (the short-form arm below would then only skip); a real folder named with ~1 still passes.
  assert.strictEqual(fs.realpathSync.native(long), long, 'scratchBase() is not in its expanded (long) form');
  // cmd's %~sI prints the 8.3 short form of a path (the same text as the long form where the volume keeps none).
  const r = spawnSync('cmd.exe', ['/d', '/c', `for %I in ("${long}") do @echo %~sI`],
    { encoding: 'utf8', windowsVerbatimArguments: true, windowsHide: true });  // verbatim: node would escape the inner quotes and cmd would read another command
  const short = String(r.stdout || '').trim();
  assert.ok(short, 'cmd did not print a short form: ' + (r.error ? r.error.message : (r.stderr || 'status ' + r.status)));
  if (short.toLowerCase() === long.toLowerCase()) { t.skip('this volume keeps no 8.3 names, so there is no short form to expand'); return; }
  // The arm that broke CI: a short-form base must expand to exactly the long form the product reports.
  assert.strictEqual(fs.realpathSync.native(short), long);  // exact: the other tests compare the product's text exactly
});
