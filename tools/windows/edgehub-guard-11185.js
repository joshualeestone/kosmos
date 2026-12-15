#!/usr/bin/env node
'use strict';
/*
 * kosmos#11185 (split from #11182 part 2): Edge must not open its downloads hub after an agent's download.
 *
 * #10970 stopped the hub with one launch switch (`--disable-features=...msDownloadsHub`, engine/agentbrowser.js
 * EDGE_FEATURES). The switch names an Edge feature, so an Edge update can bring the hub back with no sign, and closing
 * that tab hung the agent's browser for its whole idle limit. This starts the pinned browser server with Kosmos's own
 * launch (installed by agentbrowser.ensureInstalled into a scratch folder, launched with agentbrowser.configFor and the
 * edgeLaunchFor file). How the board writes that file and hands it to an agent is not checked here; the engine tests do.
 * serves a page with one download, clicks it, and lists the tabs, twice:
 *   OURS     with Kosmos's launch file: exactly one tab, no hub, the file landed, and a second tab closes by index.
 *   CONTROL  without it: the hub tab must appear, or this check could not see the hub come back (it is then red too).
 * Run by .github/workflows/windows-edgehub-11185.yml on a GitHub-hosted Windows runner. On a Windows computer that is not
 * a hosted runner it refuses unless EDGEHUB_GUARD_FORCE=1; off Windows it always refuses. Exit 0 green, 1 red, 2 refused.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const cp = require('node:child_process');

const CALL_CAP_MS = 30000;   // per call
const CLOSE_PROMPT_MS = 10000;   // the #10970 hang was a close that never returned; slower than this is red too
const SETTLE_POLL_MS = 1000;   // the tab list is read until it holds still: the same count for SETTLE_STABLE reads
const SETTLE_STABLE = 4;
const SETTLE_MIN_MS = 8000;   // and never before this, so one tab is trusted only after 8 s
const SETTLE_MAX_MS = 20000;   // or the hub shows, or this passes; the same wait for both runs
const HUB = /downloads-hub/;

/* The tab lines of a browser_tabs list answer ("- 1: [Downloads](edge://downloads-hub/)" from the pinned server). */
function tabLines(text) {
  return String(text || '').split('\n').filter((l) => /^\s*-\s*\d+:/.test(l));
}

/* The pinned server answers a refused call as a result, not a JSON-RPC error: isError, or text that opens "### Error". */
function toolRefused(result, text) {
  return !!(result && result.isError) || /^### Error\b/.test(String(text || ''));
}

/* The snapshot file the pinned server names instead of printing it ("- [Snapshot](C:\\...\\page-1.yml)"), or null. */
function snapshotPath(text) {
  const m = String(text || '').match(/\[Snapshot\]\(([^)\n]+)\)/);
  return m ? m[1] : null;
}

/* The ref of the page's download link in a snapshot ('- link "download" [ref=e2]'), or null. */
function downloadRef(text) {
  const m = String(text || '').match(/link "download"[^\n]*\[ref=(e\d+)\]/);
  return m ? m[1] : null;
}

/*
 * PURE verdict over what the two runs saw. Each run: { clickText, tabsText, files, error }; OURS also carries closeMs and
 * closeError.
 * Also OURS only: preCloseTabsText is the list read again before a second tab opens, finalTabsText after it came and went
 * (null with finalError when that read failed).
 * Returns { ok, lines }: every line says one thing a person reads in the job log or on the card.
 */
function judge(ours, control) {
  const lines = [];
  let ok = true;
  const bad = (s) => { ok = false; lines.push('RED: ' + s); };
  if (ours.error) bad('with our launch file the run did not finish: ' + ours.error);
  else {
    if (HUB.test(ours.clickText || '')) bad('with our launch file the downloads hub opened as the download started (the click\'s own answer listed it)');
    const tabs = tabLines(ours.tabsText);
    if (!tabs.length) bad('with our launch file the tab list could not be read: ' + JSON.stringify(String(ours.tabsText || '').slice(0, 300)));
    else if (HUB.test(ours.tabsText)) bad('with our launch file Edge opened its downloads hub again (the #10970 switch no longer stops it)');
    else if (tabs.length !== 1) bad('with our launch file one download left ' + tabs.length + ' tabs open, not 1');
    else lines.push('ok: with our launch file one download left exactly one tab, and no hub');
    for (const [when, text] of [['before the second tab opened', ours.preCloseTabsText], ['after it closed', ours.finalTabsText]]) {
      if (text == null) continue;
      if (HUB.test(text)) bad('with our launch file the downloads hub opened late, by the tab list ' + when);
      else if (tabLines(text).length !== 1) bad('with our launch file ' + tabLines(text).length + ' tabs were open ' + when + ', not 1');
    }
    if (ours.finalError) bad('with our launch file the last tab list failed: ' + ours.finalError);
    if (!(ours.files || []).length) bad('with our launch file the download did not land in the output folder');
    else lines.push('ok: the download landed (' + ours.files.join(', ') + ')');
    if (ours.closeError) bad('with our launch file closing a second tab by index failed: ' + ours.closeError);
    else if (ours.closeMs == null) bad('with our launch file closing a second tab by index gave no answer');
    else if (ours.closeMs > CLOSE_PROMPT_MS) bad('with our launch file closing a second tab by index took ' + ours.closeMs + ' ms, over ' + CLOSE_PROMPT_MS + ' ms');
    else lines.push('ok: closing a second tab by index returned in ' + ours.closeMs + ' ms');
  }
  if (control.error) bad('the control run (no launch file) did not finish: ' + control.error);
  else if (!HUB.test(control.tabsText)) bad('CONTROL: without our launch file Edge opened no downloads hub, so this check cannot see the hub come back. If Edge dropped the hub for good, the switch may be unneeded; read #10970 before changing anything');
  else lines.push('ok: CONTROL: without our launch file the hub tab opened, so this check can go red');
  return { ok, lines };
}

/* The server's launch, from Kosmos's own configFor, so this runs what an agent's browser runs. */
function launchFor(ab, o) {
  const cfg = ab.configFor({ platform: 'win32', node: o.node, cli: o.cli, edgeLaunch: o.edgeLaunch, outputDir: o.outputDir });
  const s = cfg.mcpServers[ab.SERVER_NAME];
  return { command: s.command, args: s.args };
}

function edgeVersion() {
  try {
    const out = cp.execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{56EB18F8-B008-4CBD-B6D2-8C97FE7E9062}', '/v', 'pv'], { encoding: 'utf8', windowsHide: true });
    const m = out.match(/pv\s+REG_SZ\s+(\S+)/);
    return m ? m[1] : 'unknown';
  } catch { return 'unknown'; }
}

/* Reads the tab list until it holds still (SETTLE_STABLE reads with one count, after SETTLE_MIN_MS), the hub shows, or SETTLE_MAX_MS passes,
   and returns the last read. `list` gives { text }; `sleep` and `now` are injectable for the tests. */
async function settledTabs(list, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now) {
  const t0 = now();
  const counts = [];
  let last;
  for (;;) {
    await sleep(SETTLE_POLL_MS);
    last = await list();
    if (HUB.test(last.text)) return last;
    counts.push(tabLines(last.text).length);
    const tail = counts.slice(-SETTLE_STABLE);
    if (now() - t0 >= SETTLE_MIN_MS && tail.length === SETTLE_STABLE && tail.every((n) => n === tail[0])) return last;
    if (now() - t0 >= SETTLE_MAX_MS) return last;
  }
}

/* One run: start the server, download once, list the tabs, then (OURS only) open and close a second tab by index. */
function drive(launch, base, outputDir, withClose) {
  return new Promise((resolve) => {
    const child = cp.spawn(launch.command, launch.args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let buf = '';
    let id = 0;
    const waiting = new Map();
    let stderr = '';
    let died = null;
    const dieAll = (why) => {
      if (died) return;
      died = why;
      for (const [k, cb] of waiting) { waiting.delete(k); cb(null); }
    };
    child.on('error', (e) => dieAll('the browser server could not run: ' + e.message));
    child.on('exit', (code, sig) => dieAll('the browser server exited (' + (sig || code) + '): ' + stderr.trim().slice(-300)));
    child.stdin.on('error', () => { /* the exit or error handler above says why */ });
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m && m.method && m.id != null) {   // a request from the server: refused, so it never waits on us
          child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'not supported by this check' } }) + '\n');
          continue;
        }
        if (m && m.id && !m.method && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
      }
    });
    const call = (method, params) => new Promise((done) => {
      const my = ++id;
      const t0 = Date.now();
      const timer = setTimeout(() => { waiting.delete(my); done({ timedOut: true, ms: Date.now() - t0 }); }, CALL_CAP_MS);
      waiting.set(my, (m) => { clearTimeout(timer); done(m ? { m, ms: Date.now() - t0 } : { died: died || 'the browser server stopped' }); });
      if (died) { waiting.get(my)(null); return; }
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: my, method, params }) + '\n');
    });
    const textOf = (r) => (r.m && r.m.result && r.m.result.content || []).map((c) => c.text || '').join('\n');
    const tool = async (name, args) => {
      const r = await call('tools/call', { name, arguments: args || {} });
      if (r.died) throw new Error(name + ': ' + r.died);
      if (r.timedOut) throw new Error(name + ' did not answer within ' + CALL_CAP_MS / 1000 + ' s');
      if (r.m.error) throw new Error(name + ': ' + JSON.stringify(r.m.error).slice(0, 300));
      if (toolRefused(r.m.result, textOf(r))) throw new Error(name + ' was refused: ' + textOf(r).slice(0, 300));
      return { text: textOf(r), ms: r.ms };
    };
    const finish = (res) => {
      // Edge runs under the server, and killing the server alone can leave it running (a run where browser_close failed).
      if (os.platform() === 'win32' && child.pid) {   // also after the server died: its Edge can outlive it
        try { cp.execFileSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore', windowsHide: true }); } catch { /* already gone */ }
      }
      try { child.kill(); } catch { /* already gone */ }
      let all = [];
      try { all = fs.readdirSync(outputDir, { recursive: true }).map(String); } catch { /* none */ }
      console.log('  output folder: ' + JSON.stringify(all));
      const files = all.filter((f) => f.endsWith('.csv'));
      resolve(Object.assign({ files }, res));
    };
    (async () => {
      const init = await call('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'edgehub-guard-11185', version: '1' } });
      if (init.died) throw new Error(init.died);
      if (init.timedOut) throw new Error('the browser server did not start (' + stderr.trim().slice(-300) + ')');
      if (init.m.error) throw new Error('the browser server refused to start: ' + JSON.stringify(init.m.error).slice(0, 300));
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
      const page = await tool('browser_navigate', { url: base + '/' });
      const snap = snapshotPath(page.text);
      const ref = downloadRef(snap ? fs.readFileSync(snap, 'utf8') : page.text);
      if (!ref) throw new Error('the page snapshot named no download link: ' + JSON.stringify(page.text.slice(0, 300)));
      const clicked = await tool('browser_click', { element: 'download link', target: ref });
      console.log('  click: ' + JSON.stringify(clicked.text.slice(0, 600)));
      const tabs = await settledTabs(() => tool('browser_tabs', { action: 'list' }));
      let closeMs = null;
      let closeError = null;
      let preCloseTabsText = null;
      let finalTabsText = null;
      let finalError = null;
      if (withClose) {
        preCloseTabsText = (await tool('browser_tabs', { action: 'list' })).text;
        await tool('browser_tabs', { action: 'new' });
        try { closeMs = (await tool('browser_tabs', { action: 'close', index: 1 })).ms; } catch (e) { closeError = String((e && e.message) || e); }
        try { finalTabsText = (await tool('browser_tabs', { action: 'list' })).text; } catch (e) { finalError = String((e && e.message) || e); }
      }
      try { await tool('browser_close', {}); } catch { /* the verdict does not depend on it */ }
      finish({ clickText: clicked.text, tabsText: tabs.text, preCloseTabsText, finalTabsText, finalError, closeMs, closeError });
    })().catch((e) => finish({ error: String((e && e.message) || e) }));
  });
}

async function main() {
  const hosted = process.env.RUNNER_ENVIRONMENT === 'github-hosted';
  if (os.platform() !== 'win32' || !(hosted || process.env.EDGEHUB_GUARD_FORCE === '1')) {
    console.log('edgehub-guard-11185: refused: this runs only on a GitHub-hosted Windows runner (EDGEHUB_GUARD_FORCE=1 on a Windows computer you chose)');
    return 2;
  }
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'edgehub-11185-'));
  process.env.AGENT_WORKFORCE_RUNNERS_DIR = path.join(scratch, 'runners');   // read at call time by runners.managedRoot
  const ab = require('../../engine/agentbrowser');
  console.log('Edge ' + edgeVersion() + ', browser server ' + ab.PIN.version + ', node ' + process.version);
  const inst = await ab.ensureInstalled({ node: process.execPath });
  if (!inst.ok) { console.log('RED: the pinned browser server did not install: ' + inst.because); return 1; }
  const edgeLaunch = path.join(scratch, 'edge-launch.json');
  fs.writeFileSync(edgeLaunch, JSON.stringify(ab.edgeLaunchFor(), null, 2) + '\n');

  const server = http.createServer((req, res) => {
    if (req.url === '/file.csv') {
      res.writeHead(200, { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="file.csv"' });
      res.end('a,b\n1,2\n');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html><body><a id="dl" href="/file.csv">download</a></body></html>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const run = async (name, withLaunch) => {
    const outputDir = path.join(scratch, 'out-' + name);
    fs.mkdirSync(outputDir, { recursive: true });
    const launch = launchFor(ab, { node: process.execPath, cli: ab.cliPath(), edgeLaunch: withLaunch ? edgeLaunch : undefined, outputDir });
    console.log(name + ': ' + launch.args.slice(1).join(' '));
    const r = await drive(launch, base, outputDir, withLaunch);
    console.log(name + ' tabs: ' + JSON.stringify(r.tabsText || r.error || ''));
    return r;
  };
  const ours = await run('ours', true);
  const control = await run('control', false);
  server.close();
  try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* a file Edge still holds; the runner is thrown away */ }
  const v = judge(ours, control);
  v.lines.forEach((l) => console.log(l));
  console.log(v.ok ? 'GREEN' : 'RED');
  return v.ok ? 0 : 1;
}

module.exports = { judge, settledTabs, tabLines, downloadRef, snapshotPath, toolRefused, launchFor, CALL_CAP_MS, CLOSE_PROMPT_MS };

if (require.main === module) {
  main().then((code) => process.exit(code), (e) => { console.log('RED: ' + ((e && e.stack) || e)); process.exit(1); });
}
