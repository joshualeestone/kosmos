# edgehub-10970: Edge does not open its downloads hub, so closing a tab cannot hang the agent's browser

Card: kosmos#10970 (Homer). Diagnosis from the Mac by PigeonPete; reproduction and decision on the Windows box, on the card.

## Problem (measured on the Windows box, 12-12)

The pinned server launched exactly as Kosmos does on Windows (`@playwright/mcp` 0.0.82, `--browser msedge --headless
--isolated --output-dir`, Edge 159.0.4402.55). After a real download Edge opens `edge://downloads-hub/` in a new tab;
closing it by index hangs (no answer at a 60 s cap). `browser_close` after it works (256 ms). Control: `edge://downloads/`
opened by navigation closes in 16 ms.

## Change

- `engine/agentbrowser.js`: on Windows, `launchConfig` writes `edge-launch.json` in the pinned tree's folder (per pin), and the server
  gets `--config <it>`. One launch argument: `--disable-features=` Playwright's own `disabledFeatures` (copied for the
  pinned version, `EDGE_FEATURES.forPin`) plus `msDownloadsHub`. A failed write leaves the browser as before.
- `engine/agentbrowser.test.js`: five tests (see Validation).

## Decisions

- Option 1 of the card (stop the tab), not option 2 (tell agents not to close it): the report shows an agent did.
  Not an Edge registry policy: it would change the person's own Edge.
- One switch carrying Playwright's list: Playwright appends user args after its own `--disable-features`, and Chromium
  reads one value. Whether Edge would keep both could not be observed (its automatic HTTPS makes the HttpsUpgrades
  probe useless), so the union is used, which is right either way.
- Weakest part: the list is copied. `forPin` makes moving the pin fail a test, and a test compares the list with the
  real pinned tree wherever that tree is installed (the Windows box).
- Feature names tried that did NOT stop the tab: msEdgeDownloadsHub, DownloadBubble/DownloadBubbleV2,
  msDownloadsHubAutoOpen, msShowDownloadsHubOnStart.

## Done means

1. After a download, the agent's browser has no downloads hub tab, and closing tabs by index returns.
2. Downloads still land in the output folder.

## Validation

- Real browser on the Windows box with this exact launch file (`edgeLaunchFor()` output, byte-identical): 3 of 3 runs,
  no hub tab, file downloaded, close by index 16 to 21 ms. Without it, at the same time: hub tab 2 of 2.
- `engine/agentbrowser.test.js`: 56 tests, 0 fail (9 skipped: other platforms or no tree). Removing the `--config`
  argument fails the config test (seen red).
- Related and policy tests (agentbrowser users, win32launch, win32supervisor, fixture-discipline, no-name-refs,
  windows-tests-1777, separator guard, coupling audit, engine.reachable, tmpscope-first, check-frozen-roots): 0 fail.

- Review: 2 blind rounds, Claude Opus 5.5. Round 1: no blocker, 3 nits (launch file now per pin under the tree folder;
  the write-failure test installs for itself, so it no longer skips when run alone; an always-true control removed).
  Round 2: nothing real. The reviewer confirmed from the pinned server that `--config` merges with the CLI flags and that
  the launch args reach Edge after Playwright's own.

## Reproduction script (run on Windows, sandbox off; NODE and CLI are this box's paths)

```js
// drive.js [extraArgs...]: kosmos#10970 reproduction. Starts the pinned @playwright/mcp exactly as Kosmos does on
// Windows (msedge, headless, isolated, own output dir), plus any extra args, serves a local page with a download,
// and times each tool call with a hard cap so a hang cannot hold anything for 30 minutes.
'use strict';
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');

const NODE = process.env.KOSMOS_NODE;   // the bundled runtime\node.exe
const CLI = process.env.PW_MCP_CLI;     // <runners>\playwright-mcp\0.0.82\node_modules\@playwright\mcp\cli.js
const OUT = path.join(__dirname, 'out-' + Date.now());
const CAP = 60000;
const extra = process.argv.slice(2);

const server = http.createServer((req, res) => {
  if (req.url === '/file.csv') {
    res.writeHead(200, { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="file.csv"' });
    res.end('a,b\n1,2\n');
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<html><body><a id="dl" href="/file.csv">download</a></body></html>');
});

function log(...a) { console.log(new Date().toISOString().slice(11, 23), ...a); }

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;
  const args = [CLI, '--browser', 'msedge', '--headless', '--isolated', '--output-dir', OUT, ...extra];
  log('start', args.slice(1).join(' '));
  const child = spawn(NODE, args, { stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '';
  const waiting = new Map();
  let id = 0;
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      try { const m = JSON.parse(line); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } } catch { /* not ours */ }
    }
  });
  child.stderr.on('data', () => {});
  const call = (method, params) => new Promise((resolve) => {
    const my = ++id;
    const t0 = Date.now();
    const timer = setTimeout(() => { waiting.delete(my); resolve({ timedOut: true, ms: Date.now() - t0 }); }, CAP);
    waiting.set(my, (m) => { clearTimeout(timer); resolve({ m, ms: Date.now() - t0 }); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: my, method, params }) + '\n');
  });
  const text = (r) => r.timedOut ? 'TIMED OUT after ' + r.ms + ' ms' : (r.m.error ? 'ERROR ' + JSON.stringify(r.m.error) : ((r.m.result.content || []).map((c) => c.text || '').join(' ').replace(/\s+/g, ' ').slice(0, 400)));
  const tool = async (name, a) => { const r = await call('tools/call', { name, arguments: a || {} }); log(name, JSON.stringify(a || {}), r.ms + ' ms |', text(r)); return r; };

  await call('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't10970', version: '1' } });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

  await tool('browser_navigate', { url: base + '/' });
  await tool('browser_click', { element: 'download link', target: process.env.REF || 'e2' });
  await new Promise((r) => setTimeout(r, 3000));
  const after = await tool('browser_tabs', { action: 'list' });
  log('HUB TAB AFTER DOWNLOAD:', /downloads-hub/.test(JSON.stringify(after.m||'')) ? 'YES' : 'no');
  if (process.env.ONLY_HUB) { await tool('browser_close', {}); child.kill(); server.close(); setTimeout(() => process.exit(0), 500); return; }
  // Open Edge's own downloads page in a new tab, then close it by index: the reported hang.
  await tool('browser_tabs', { action: 'new' });
  await tool('browser_navigate', { url: 'edge://downloads/' });
  await tool('browser_tabs', { action: 'list' });
  const closeRes = await tool('browser_tabs', { action: 'close', index: 1 });
  await tool('browser_tabs', { action: 'list' });
  await tool('browser_close', {});
  log('RESULT close-by-index of the downloads tab:', closeRes.timedOut ? 'HUNG (capped at ' + CAP + ' ms)' : 'returned in ' + closeRes.ms + ' ms');
  try { fs.readdirSync(OUT).forEach((f) => log('output file:', f)); } catch {}
  child.kill();
  server.close();
  setTimeout(() => process.exit(0), 500);
});
```
