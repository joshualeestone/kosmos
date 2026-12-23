'use strict';
// Browser-check-surface: dmbadge st-dm detail-back panel-detail
/**
 * kosmos#11757: open an agent's chat, go back to the board, and that agent's next messages used to show no red count
 * on its card, row or the Messages total, until another agent was opened. The board hid the count for CURRENT, the
 * last agent opened, which stays set after the chat is left. Now it hides it only while that chat is on screen.
 *
 * A real board (sandboxed, fake tmux), real replies posted to POST /api/reply as the agent with a token minted in the
 * board's own store, and the person's own clicks. In light and dark:
 *   C   CONTROL: no chat opened yet, one reply shows "1" on ada's card and in the Messages total.
 *   O   opening ada's chat clears it (the count is read), and a reply while the chat is on screen shows no badge.
 *   T   back to the board by the Agents tab, one reply: ada's card shows "1" and the Messages total says 1.
 *   B   the same after leaving by the back button (#detail-back, which the round Back button presses too).
 *   R   opening ada's chat again still clears it (the fix did not stop the open chat reading its count).
 * Arms T and B are the bug: on main they read no badge and a Messages total of 0.
 *
 *   NODE_PATH=$HOME/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-dmbadge-left-11757.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const REPO = path.resolve(__dirname, '..', '..');
const freePort = () => Number(require('node:child_process').execFileSync(process.execPath, ['-e', "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close();})"], { encoding: 'utf8' }));
const PORT = freePort();

let failures = 0, ran = 0;
const check = (cond, n, why) => { ran++; if (cond) console.log('PASS  ' + n); else { failures++; console.log('FAIL  ' + n + '  --  ' + why); } };

(async () => {
  const roots = {};
  for (const k of ['DATA', 'WORKERS', 'LAUNCH', 'PROJECTS']) roots[k] = fs.mkdtempSync(path.join(os.tmpdir(), 'dml-' + k.toLowerCase() + '-'));
  // Before anything loads engine/store, so the token minted here lands in the spawned board's own store.
  process.env.AGENT_WORKFORCE_DATA = roots.DATA;
  const fleet = require('../../test-support/fleet');
  fs.writeFileSync(roots.DATA + '/fake-panes',
    fleet.line({ session: 'ada-discord', claim: 'ada', title: '✳ idle' }) + '\n'
    + fleet.line({ session: 'bram-discord', claim: 'bram', title: '✳ idle' }) + '\n');
  fs.writeFileSync(roots.DATA + '/fake-sessions', 'ada-discord\nbram-discord\n');
  fs.writeFileSync(roots.DATA + '/fake-screen', '❯ \n  ⏵⏵ bypass permissions on (shift+tab to cycle)\n');
  const TOKEN = require('../../engine/sendertoken').mint('ada').token;
  if (!TOKEN || !fs.existsSync(path.join(roots.DATA, 'Kosmos', 'sendertokens'))) throw new Error('the agent token is not in the board\'s store');
  const srv = spawn('node', ['server.js'], {
    cwd: REPO,
    env: { ...process.env, PORT: String(PORT), AGENT_WORKFORCE_RELEASE_BASE: 'http://127.0.0.1:9/dist',
      AGENT_WORKFORCE_DATA: roots.DATA, AGENT_WORKFORCE_WORKERS: roots.WORKERS,
      AGENT_WORKFORCE_LAUNCH: roots.LAUNCH, AGENT_WORKFORCE_PROJECTS: roots.PROJECTS,
      AGENT_WORKFORCE_TMUX_BIN: path.join(REPO, 'test-support', 'fake-tmux.sh'),
      AGENT_WORKFORCE_FAKE_PANES: roots.DATA + '/fake-panes',
      AGENT_WORKFORCE_FAKE_SESSIONS: roots.DATA + '/fake-sessions',
      AGENT_WORKFORCE_FAKE_SCREEN: roots.DATA + '/fake-screen' },
    stdio: 'ignore',
  });
  let up = false;
  for (let i = 0; i < 50 && !up; i++) {   // wait for the board to answer, not a fixed sleep
    try { up = (await fetch('http://127.0.0.1:' + PORT + '/api/projects')).ok; } catch { /* not up yet */ }
    if (!up) await new Promise((r) => setTimeout(r, 200));
  }
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    if (!up) throw new Error('the board never answered');
    for (const scheme of ['light', 'dark']) {
      const p = await browser.newPage({ viewport: { width: 1200, height: 900 }, colorScheme: scheme });
      const errs = [];
      p.on('pageerror', (e) => errs.push(String(e)));
      const t = (n) => scheme + ' ' + n;
      await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
      await pastFirstRun(p);

      let said = 0;
      const agentSays = async () => {
        said++;
        const r = await fetch('http://127.0.0.1:' + PORT + '/api/reply', { method: 'POST',
          headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': TOKEN },
          body: JSON.stringify({ from_pane: '', text: 'note ' + said + ' (' + scheme + ')' }) });
        const j = await r.json().catch(() => null);
        if (!(r.status === 200 && j && j.kept === true)) throw new Error('the board did not keep the reply: ' + r.status + ' ' + JSON.stringify(j));
      };
      // What the person sees on the board: ada's visible badge (card or row) and the Messages total.
      const seen = () => p.evaluate(() => {
        const vis = (x) => !!x && x.offsetParent !== null;
        const b = [...document.querySelectorAll('[data-agent="ada"] .dmbadge')].find(vis);
        const cur = typeof CURRENT !== 'undefined' && CURRENT ? CURRENT.sessionName : null;
        return { badge: b ? b.textContent.trim() : null, total: document.getElementById('st-dm').textContent.trim(),
          chatOnScreen: !document.getElementById('panel-detail').hidden, current: cur };
      });
      // Wait for the poll to paint the count the server already holds, then read it.
      const settle = async (want) => {
        await p.waitForFunction((w) => {
          const b = [...document.querySelectorAll('[data-agent="ada"] .dmbadge')].find((x) => x.offsetParent !== null);
          return w === null ? !b : !!b && b.textContent.trim() === w;
        }, want, { timeout: 20000 }).catch(() => {});
        return seen();
      };
      const serverUnread = () => p.evaluate(async () => {
        const j = await (await fetch('/api/status', { cache: 'no-store' })).json();
        const a = (j.agents || []).find((x) => x.sessionName === 'ada');
        return a ? a.dmUnread : 'missing';
      });
      const openChat = async () => {
        await p.click('[data-tab="agents"]').catch(() => {});
        await p.click('.acard[data-agent="ada"]');
        await p.waitForSelector('#panel-detail:not([hidden])', { timeout: 8000 });
      };
      // Polled from here, not with waitForFunction: an async predicate returns a Promise, which is always truthy, so
      // waitForFunction would never wait. Then the board's own repaint of the Messages total, a plain predicate.
      const waitRead = async () => {
        for (let i = 0; i < 40 && (await serverUnread()) !== 0; i++) await new Promise((r) => setTimeout(r, 500));
        await p.waitForFunction(() => document.getElementById('st-dm').textContent.trim() === '0', null, { timeout: 20000 }).catch(() => {});
      };

      // A clean start in each scheme.
      await p.click('[data-tab="agents"]').catch(() => {});
      await p.evaluate(() => fetch('/api/agent/ada/seen', { method: 'POST' }).then((r) => r.text()));
      await settle(null);

      // C: no chat opened yet.
      await agentSays();
      const c = await settle('1');
      check(c.badge === '1' && c.total === '1' && c.current === null, t('C CONTROL: no chat opened, one reply shows "1" on the card and in Messages'), JSON.stringify(c));

      // O: open the chat. It reads the count; a reply while it is on screen shows no badge.
      await openChat();
      await waitRead();
      await agentSays();
      await waitRead();
      const o = await seen();
      const oUnread = await serverUnread();
      check(oUnread === 0 && o.chatOnScreen && o.current === 'ada' && o.badge === null && o.total === '0',
        t('O: with ada\'s chat on screen her replies are read (server 0), no badge and Messages 0'), JSON.stringify({ ...o, server: oUnread }));

      // T: back to the board by the Agents tab, one reply.
      await p.click('[data-tab="agents"]');
      await p.waitForSelector('#panel-detail', { state: 'hidden', timeout: 8000 });
      await agentSays();
      const tt = await settle('1');
      const tUnread = await serverUnread();
      check(tUnread === 1 && !tt.chatOnScreen && tt.current === 'ada' && tt.badge === '1' && tt.total === '1',
        t('T: left by the Agents tab (CURRENT still ada), her reply shows "1" on the card and Messages 1'), JSON.stringify({ ...tt, server: tUnread }));

      // B: read it again, then leave by the back link instead.
      await openChat();
      await waitRead();
      // Which back control shows depends on the look and the layout (the round #d-crumb-back, the small #detail-back
      // link, or neither when the board sits beside the page). Every one of them presses #detail-back, so press it.
      await p.evaluate(() => document.getElementById('detail-back').click());
      await p.waitForSelector('#panel-detail', { state: 'hidden', timeout: 8000 });
      await agentSays();
      const bb = await settle('1');
      const bUnread = await serverUnread();
      check(bUnread === 1 && !bb.chatOnScreen && bb.current === 'ada' && bb.badge === '1' && bb.total === '1',
        t('B: left by the back button (#detail-back), her reply shows "1" on the card and Messages 1'), JSON.stringify({ ...bb, server: bUnread }));

      // R: opening the chat again still reads it.
      await openChat();
      await waitRead();
      const rr = await seen();
      const rUnread = await serverUnread();
      check(rr.chatOnScreen && rUnread === 0 && rr.badge === null && rr.total === '0',
        t('R: opening her chat again reads the count (server 0, no badge, Messages 0)'), JSON.stringify({ ...rr, server: rUnread }));

      check(errs.length === 0, t('no page errors'), errs.join(' | '));
      await p.close();
    }
  } catch (e) {
    failures++;
    console.log('FAIL  the check could not finish  --  ' + (e && e.stack || e));
  } finally {
    await browser.close().catch(() => {});
    srv.kill();
    for (const d of Object.values(roots)) fs.rmSync(d, { recursive: true, force: true });
  }
  const want = 12;
  if (ran !== want && failures === 0) { failures++; console.log('FAIL  ran ' + ran + ' checks, expected ' + want); }
  console.log(failures ? failures + ' FAILED' : 'ALL PASS (' + ran + ')');
  process.exit(failures ? 1 : 0);
})();
