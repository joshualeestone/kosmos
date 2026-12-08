'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10448, the Windows half (the Mac's is native-app.ownhome-10448.test.js): when the Kosmos window shows another
 * of the person's computers, it tells that page which computer the person sits at, by writing this computer's own
 * Kosmos Plus host into the page's sessionStorage under kosmos-home-computer (web/index.html computersHomeHost). A
 * window in connect mode starts on Kosmos Plus and never passes its own board, so before this the far board could not
 * say which row is the person's own.
 *   - source: the names the window writes are the names the page reads; the script runs at the commit and again at the
 *     finish; ExecuteScript is a real slot with WebView2.h's completion handler (the slot order itself is
 *     tools.win-launcher-native.test.js's registry).
 *   - a PROBE compiled beside KosmosLauncher.cs (Windows only) drives the pure parts: which pages are told, which own
 *     addresses are, where the address is read from, and that what is written is what the page accepts.
 * Not here: the window in the app, which needs a second Kosmos Plus computer on the same account (the card's check).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

const REPO = __dirname;
const LAUNCHER = path.join(REPO, 'tools', 'windows', 'KosmosLauncher.cs');
const SOURCE = fs.readFileSync(LAUNCHER, 'utf8');
const PAGE = fs.readFileSync(path.join(REPO, 'web', 'index.html'), 'utf8');
const WINDOWS_ONLY = { skip: process.platform !== 'win32' && 'the probe needs the Windows C# compiler' };

function block(start, end) {
  const at = SOURCE.indexOf(start);
  assert.notEqual(at, -1, start + ' is gone from KosmosLauncher.cs');
  const stop = SOURCE.indexOf(end, at);
  assert.notEqual(stop, -1, 'the end of ' + start + ' is gone');
  return SOURCE.slice(at, stop);
}

/* ---- the source ---------------------------------------------------------- */

test('#10448: the window writes the key the page reads, and only that key', () => {
  const key = (PAGE.match(/const COMPUTERS_HOME_KEY = '([^']+)';/) || [])[1];
  assert.equal(key, 'kosmos-home-computer', 'the page no longer reads its home from kosmos-home-computer');
  assert.match(PAGE, /sessionStorage\.getItem\(COMPUTERS_HOME_KEY\)/, 'the page no longer reads the home from sessionStorage');
  const fn = block('internal static string HomeComputerScript(', '\n    }\n');
  assert.ok(fn.includes(`"try{sessionStorage.setItem('${key}','" + own + "')}catch(e){}"`), 'the script no longer writes ' + key);
  assert.ok(!/kosmos-home-stays/.test(fn), 'the Mac-only mark reached the Windows script (the page reads it only in the Mac app)');
});

test('#10448: the script runs at the commit (not on an error page) and again when the load finishes well', () => {
  const commit = block('internal void OnContentLoading(', '\n    }\n');
  assert.match(commit, /if \(isErrorPage == 0\) TellHomeComputer\(\);/, 'the commit no longer tells the page, or tells an error page');
  const done = block('internal void OnNavigationCompleted(', '\n    }\n');
  assert.match(done, /if \(success != 0\) TellHomeComputer\(\);/, 'the finish no longer tells the page again, or tells a failed load');
  const tell = block('void TellHomeComputer()', '\n    }\n');
  for (const part of ['webView.get_Source(out onScreen);', 'KosmosLauncher.HomeComputerScript(onScreen,', 'KosmosLauncher.OwnKosmosPlusHost(Environment.GetEnvironmentVariable',
    'if (script == null) return;', 'webView.ExecuteScript(script, new ExecuteScriptDone());', 'catch {']) {
    assert.ok(tell.includes(part), 'TellHomeComputer lost: ' + part);
  }
});

test('#10448: ExecuteScript is a real ICoreWebView2 slot with WebView2.h\'s completion handler', () => {
  const iface = block('public interface ICoreWebView2\n', '\n}\n');
  assert.match(iface, /\n    \[PreserveSig\] int ExecuteScript\(\[MarshalAs\(UnmanagedType\.LPWStr\)\] string javaScript, ICoreWebView2ExecuteScriptCompletedHandler handler\);/);
  assert.match(SOURCE, /\[ComImport, Guid\("49511172-cc67-4bca-9923-137112f4c4cc"\), InterfaceType\(ComInterfaceType\.InterfaceIsIUnknown\)\]\npublic interface ICoreWebView2ExecuteScriptCompletedHandler\n\{\n    \[PreserveSig\] int Invoke\(int errorCode, \[MarshalAs\(UnmanagedType\.LPWStr\)\] string resultObjectAsJson\);\n\}/);
  assert.match(SOURCE, /public class ExecuteScriptDone : ICoreWebView2ExecuteScriptCompletedHandler/);
});

test('#10448 (review 1): the reserved Kosmos Plus labels are the Mac\'s list, name for name', () => {
  const mac = fs.readFileSync(path.join(REPO, 'native-app', 'main.swift'), 'utf8');
  const macList = (mac.match(/let kosmosPlusReservedLabels: Set<String> = \[([\s\S]*?)\]/) || [])[1];
  assert.ok(macList, 'the Mac\'s kosmosPlusReservedLabels is gone from native-app/main.swift');
  const macNames = [...macList.matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]).sort();
  const decl = block('internal const string KosmosPlusReservedLabels =', ';');
  const winText = [...decl.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join('');
  assert.ok(winText.startsWith(' ') && winText.endsWith(' '), 'the spaced list must start and end with a space, or its first and last names never match');
  const winNames = winText.trim().split(/ +/).sort();
  assert.deepEqual(winNames, macNames, 'the Windows list and the Mac\'s list differ');
  assert.ok(macNames.length >= 40, 'the Mac\'s list came back short: the match read the wrong text');
});

/* ---- the probe ----------------------------------------------------------- */

const PROBE = `
using System;
class HomeProbe {
  static int Main(string[] a) {
    switch (a[0]) {
      case "script": Console.Write(KosmosLauncher.HomeComputerScript(a[1] == "null" ? null : a[1], a[2] == "null" ? null : a[2]) ?? "null"); break;
      case "own": Console.Write(KosmosLauncher.OwnKosmosPlusHost(Environment.GetEnvironmentVariable, a[1]) ?? "null"); break;
    }
    return 0;
  }
}
`;

let probeExe = null;
let probeDir = null;
function probe(args, env) {
  const r = spawnSync(probeExe, args, { encoding: 'utf8', windowsHide: true, env: env || process.env });
  assert.equal(r.status, 0, 'the probe failed: ' + r.stdout + r.stderr);
  return r.stdout;
}
const needsProbe = (t) => { if (!probeExe) { t.skip('no probe (not Windows, or no compiler)'); return false; } return true; };

test('#10448: the probe compiles beside the launcher', WINDOWS_ONLY, (t) => {
  const csc = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  if (!fs.existsSync(csc)) { t.skip('no .NET Framework compiler on this machine'); return; }
  probeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-home-probe-'));
  fs.writeFileSync(path.join(probeDir, 'HomeProbe.cs'), PROBE);
  const out = path.join(probeDir, 'probe.exe');
  const built = spawnSync(csc, ['/nologo', '/target:exe', '/main:HomeProbe', '/out:' + out, LAUNCHER, path.join(probeDir, 'HomeProbe.cs')], { encoding: 'utf8', windowsHide: true });
  assert.equal(built.status, 0, 'the probe did not compile: ' + built.stdout + built.stderr);
  probeExe = out;
});

const TOLD = "try{sessionStorage.setItem('kosmos-home-computer','home.kosmosplus.com')}catch(e){}";

test('#10448: another computer\'s page is told this computer\'s address (and the control: the same page with no address is not)', WINDOWS_ONLY, (t) => {
  if (!needsProbe(t)) return;
  assert.equal(probe(['script', 'https://far.kosmosplus.com/', 'home.kosmosplus.com']), TOLD);
  assert.equal(probe(['script', 'https://far.kosmosplus.com/#kpt=abc&kfrom=other.kosmosplus.com', 'home.kosmosplus.com']), TOLD, 'a link\'s kfrom does not win over the window\'s word');
  assert.equal(probe(['script', 'https://FAR.kosmosplus.com/agents', '  Home.KosmosPlus.com\n']), TOLD, 'the address is read trimmed and lowercased');
  assert.equal(probe(['script', 'https://far.kosmosplus.com/', 'null']), 'null', 'CONTROL: no address of its own, nothing told');
});

test('#10448: never a page that is not another Kosmos Plus computer', WINDOWS_ONLY, (t) => {
  if (!needsProbe(t)) return;
  for (const page of ['https://home.kosmosplus.com/', 'https://HOME.kosmosplus.com/x', 'https://login.kosmosplus.com/', 'https://kosmosplus.com/',
    'http://127.0.0.1:16180/', 'http://far.kosmosplus.com/', 'https://far.kosmosplus.com:8443/', 'https://a.far.kosmosplus.com/',
    'https://far.kosmosplus.com.evil.com/', 'https://evil.com/', 'about:blank', 'null',
    // Review 1: Kosmos Plus's own service sites are not computers (the Mac's kosmosPlusReservedLabels).
    'https://community.kosmosplus.com/', 'https://docs.kosmosplus.com/x', 'https://api.kosmosplus.com/', 'https://checkout.kosmosplus.com/',
    'https://www.kosmosplus.com/', 'https://sign-in.kosmosplus.com/', 'https://verify.kosmosplus.com/']) {
    assert.equal(probe(['script', page, 'home.kosmosplus.com']), 'null', page + ' was told');
  }
});

test('#10448: never an own address that could end the quotes or is not a Kosmos Plus computer', WINDOWS_ONLY, (t) => {
  if (!needsProbe(t)) return;
  for (const own of ["home.kosmosplus.com')+alert(1)+('", "home'.kosmosplus.com", 'home.kosmosplus.com/x', 'home.kosmosplus.com:444',
    'login.kosmosplus.com', 'kosmosplus.com', 'a.home.kosmosplus.com', 'evil.com', 'xn--hme-0na.kosmosplus.com', 'hóme.kosmosplus.com', '', 'null',
    'community.kosmosplus.com', 'api.kosmosplus.com', 'www.kosmosplus.com']) {
    assert.equal(probe(['script', 'https://far.kosmosplus.com/', own]), 'null', JSON.stringify(own) + ' was written');
  }
});

test('#10448: what is written is a host the page accepts (computersHomeHost\'s shape), run in a stand-in sessionStorage', WINDOWS_ONLY, (t) => {
  if (!needsProbe(t)) return;
  const shape = new RegExp((PAGE.match(/const COMPUTERS_HOST_SHAPE = \/(.+)\/;/) || [])[1]);
  const store = new Map();
  const sessionStorage = { setItem: (k, v) => store.set(k, String(v)) };
  new Function('sessionStorage', probe(['script', 'https://far.kosmosplus.com/', 'home.kosmosplus.com']))(sessionStorage);
  assert.equal(store.get('kosmos-home-computer'), 'home.kosmosplus.com');
  assert.ok(shape.test(store.get('kosmos-home-computer')), 'the page would refuse what the window writes');
  assert.equal(store.size, 1, 'the script wrote more than the one key');
});

test('#10448: the address is read from the board\'s tunnel state folder: its override, else <data root>\\remote; missing is none', WINDOWS_ONLY, (t) => {
  if (!needsProbe(t)) return;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-home-addr-'));
  const data = path.join(root, 'data');
  fs.mkdirSync(path.join(data, 'Kosmos', 'remote'), { recursive: true });
  fs.writeFileSync(path.join(data, 'Kosmos', 'remote', 'address'), 'Home.KosmosPlus.com\n');
  const env = (extra) => Object.assign({}, process.env, { AGENT_WORKFORCE_DATA: data, AGENT_WORKFORCE_TUNNEL_STATE: '' }, extra);
  assert.equal(probe(['own', root], env()), 'home.kosmosplus.com', 'the data root\'s remote\\address');
  const state = path.join(root, 'state');
  fs.mkdirSync(state);
  fs.writeFileSync(path.join(state, 'address'), 'other.kosmosplus.com');
  assert.equal(probe(['own', root], env({ AGENT_WORKFORCE_TUNNEL_STATE: state })), 'other.kosmosplus.com', 'the tunnel state override wins, as engine/tunnelstate.js pick');
  assert.equal(probe(['own', root], env({ AGENT_WORKFORCE_DATA: path.join(root, 'none') })), 'null', 'no file: no address, nothing told');
  fs.writeFileSync(path.join(data, 'Kosmos', 'remote', 'address'), '  \n');
  assert.equal(probe(['own', root], env()), 'null', 'an empty file is no address');
});

test.after(() => { if (probeDir) fs.rmSync(probeDir, { recursive: true, force: true }); });
