'use strict';
/* kosmos#11185: the verdict and launch of tools/windows/edgehub-guard-11185.js, which runs the real check on a hosted
   Windows runner (.github/workflows/windows-edgehub-11185.yml). Here only what is PURE: each red the job must give,
   that the control decides whether the check is armed, and that the launch is Kosmos's own (configFor), with our
   Edge launch file on one run only. */
const test = require('node:test');
const assert = require('node:assert/strict');
const g = require('./tools/windows/edgehub-guard-11185.js');
const ab = require('./engine/agentbrowser');

const ONE = '### Result\n- 0: (current) [](http://127.0.0.1:50553/)';   // as the pinned server printed it on a hosted runner, 12-15
const TWO_HUB = '### Result\n- 0: (current) [](http://127.0.0.1:50553/)\n- 1: [Downloads](edge://downloads-hub/)';
const TWO = '### Result\n- 0: (current) [](http://127.0.0.1:50553/)\n- 1: [](about:blank)';
const good = { tabsText: ONE, files: ['file.csv'], closeMs: 20 };
const armed = { tabsText: TWO_HUB, files: ['file.csv'] };

test('#11185: one tab, no hub, the file landed, a close returned, and the control saw the hub: green', () => {
  const v = g.judge(good, armed);
  assert.equal(v.ok, true, v.lines.join('\n'));
  assert.ok(v.lines.some((l) => /CONTROL: without our launch file the hub tab opened/.test(l)));
});

test('#11185: each way the fix can fail is red, and says which', () => {
  const cases = [
    [{ ...good, tabsText: TWO_HUB }, /opened its downloads hub again/],
    [{ ...good, tabsText: TWO }, /left 2 tabs open, not 1/],
    [{ ...good, tabsText: 'no list here' }, /tab list could not be read/],
    [{ ...good, files: [] }, /did not land/],
    [{ ...good, closeMs: null }, /did not return within 60 s/],
    [{ error: 'browser_click did not answer within 60 s' }, /run did not finish: browser_click/],
  ];
  for (const [ours, why] of cases) {
    const v = g.judge(ours, armed);
    assert.equal(v.ok, false, 'green for ' + JSON.stringify(ours));
    assert.ok(v.lines.some((l) => l.startsWith('RED: ') && why.test(l)), v.lines.join('\n'));
  }
});

test('#11185: a control that sees no hub is red, so an unarmed check never reads green', () => {
  const v = g.judge(good, { tabsText: ONE, files: ['file.csv'] });
  assert.equal(v.ok, false);
  assert.ok(v.lines.some((l) => /^RED: CONTROL: without our launch file Edge opened no downloads hub/.test(l)), v.lines.join('\n'));
  const failed = g.judge(good, { error: 'the browser server did not start' });
  assert.equal(failed.ok, false);
});

test('#11185: tab lines and the download ref are read from the pinned server\'s text', () => {
  assert.equal(g.tabLines(TWO_HUB).length, 2);
  assert.equal(g.tabLines('### Open tabs').length, 0);
  assert.equal(g.downloadRef('- generic [ref=e1]:\n  - link "download" [ref=e2] [cursor=pointer]'), 'e2');
  assert.equal(g.downloadRef('- link "other" [ref=e2]'), null);
  assert.equal(g.snapshotPath('### Snapshot\n- [Snapshot](C:\\T\\page-1.yml)'), 'C:\\T\\page-1.yml');
  assert.equal(g.snapshotPath('### Snapshot\n- link "download" [ref=e2]'), null);
  assert.equal(g.toolRefused({}, '### Error\nInvalid arguments for tool "browser_click"'), true);
  assert.equal(g.toolRefused({ isError: true }, ''), true);
  assert.equal(g.toolRefused({}, '### Result\n- 0: (current) [](http://127.0.0.1:1/)'), false);
});

test('#11185: the launch is configFor\'s Windows launch, our Edge file on the one run only', () => {
  const o = { node: 'C:\\k\\node.exe', cli: 'C:\\k\\cli.js', outputDir: 'C:\\k\\out' };
  const ours = g.launchFor(ab, { ...o, edgeLaunch: 'C:\\k\\edge-launch.json' });
  const control = g.launchFor(ab, o);
  assert.equal(ours.command, o.node);
  assert.deepEqual(ours.args.slice(0, 5), [o.cli, '--browser', 'msedge', '--config', 'C:\\k\\edge-launch.json']);
  assert.ok(!control.args.includes('--config'), 'the control run must not carry the launch file');
  for (const a of ['--headless', '--isolated', '--output-dir']) assert.ok(ours.args.includes(a) && control.args.includes(a), a);
  assert.match(JSON.stringify(ab.edgeLaunchFor()), /msDownloadsHub/);
});
