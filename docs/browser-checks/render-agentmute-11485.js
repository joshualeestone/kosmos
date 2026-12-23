// Browser-check-surface: d-mute mutebtn
// Browser-check-functions: dmBadge mutedMark
'use strict';
/* kosmos#11485 (Josh, 2026-12-18: "It would be cool if I could mute particular agents so I didn't get notifications
 * from them"): the mute button in an agent's chat header, on the shipped page against a real, sandboxed board with one
 * (fake-tmux) agent.
 *
 * ASSERTS (light and dark):
 *   M1  the button is in the chat header beside read-aloud, unpressed, and the board stores nobody muted.
 *   M2  pressing it saves the agent as muted on the board (GET /api/agent-notify), presses the button, and the agents
 *       list carries notify: 'muted' on that agent's row.
 *   M3  a reload keeps it (the board's record, not the browser's).
 *   M4  on the shipped page, a muted agent's unread count rising plays no pop and makes no Mac notice; the same rise
 *       for an agent that is not muted does both (the control).
 *   M5  pressing it again unmutes: the board stores nobody, the row carries no notify, the button is unpressed.
 *   M6  the agent list shows a bell-slash after a muted agent's name, at once, after a reload, and not once unmuted.
 *   M7  a mute or unmute made from another device shows on the open chat's button at the next poll, with no reopen.
 *   M8  muting quiets the alerts, not the count: a muted agent's card on the board still shows its unread count beside the
 *       bell-slash, on the same element (Baron, m17571). CONTROL: unmuted, it shows its count, so the check can see a badge
 *       at all. Each scheme starts from zero unread, and the board must keep every reply before a count is read.
 *       The replies are real: posted to POST /api/reply as the agent, with a token minted in the board's own store.
 *   no page errors.
 *
 * Run: NODE_PATH=$HOME/work/pw-runtime/node_modules HEADED=0 node docs/browser-checks/render-agentmute-11485.js
 */
require('./lib-sandbox-home.js'); // #3675: never read the host Mac's real accounts
const { pastFirstRun } = require('./lib-past-firstrun.js'); // kosmos#9519
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const REPO = path.resolve(__dirname, '..', '..');
const OUT = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentmute-11485-shots-'));
const freePort = () => Number(require('node:child_process').execFileSync(process.execPath, ['-e', "const s=require('node:net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close();})"], { encoding: 'utf8' }));
const PORT = freePort();

let failures = 0, ran = 0;
const ok = (n) => { ran++; console.log('PASS  ' + n); };
const bad = (n, why) => { ran++; failures++; console.log('FAIL  ' + n + '  --  ' + why); };
const check = (cond, n, why) => (cond ? ok(n) : bad(n, why));

(async () => {
  const roots = {};
  for (const k of ['DATA', 'WORKERS', 'LAUNCH', 'PROJECTS']) roots[k] = fs.mkdtempSync(path.join(os.tmpdir(), 'am-' + k.toLowerCase() + '-'));
  // M8: before anything loads engine/store (test-support/fleet does, below), so the token minted here lands in the
  // spawned board's own store (engine/sendertoken reads its files on every request).
  process.env.AGENT_WORKFORCE_DATA = roots.DATA;
  fs.writeFileSync(roots.DATA + '/fake-panes', require('../../test-support/fleet').line({ session: 'ada-discord', claim: 'ada', title: '✳ idle' }) + '\n');
  fs.writeFileSync(roots.DATA + '/fake-sessions', 'ada-discord\n');
  fs.writeFileSync(roots.DATA + '/fake-screen', '❯ \n  ⏵⏵ bypass permissions on (shift+tab to cycle)\n');
  const AGENT_TOKEN = require('../../engine/sendertoken').mint('ada').token;
  if (!AGENT_TOKEN || !fs.existsSync(path.join(roots.DATA, 'Kosmos', 'sendertokens'))) throw new Error('M8: the agent token is not in the board\'s store');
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
  for (let i = 0; i < 50; i++) {   // wait for the board to answer, not a fixed sleep
    try { if ((await fetch('http://127.0.0.1:' + PORT + '/api/projects')).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  const browser = await chromium.launch({ headless: process.env.HEADED === '0' });
  try {
    for (const scheme of ['light', 'dark']) {
      const p = await browser.newPage({ viewport: { width: 1200, height: 900 }, colorScheme: scheme });
      const errs = [];
      p.on('pageerror', (e) => errs.push(String(e)));
      const t = (n) => scheme + ' ' + n;
      await p.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
      await pastFirstRun(p);
      const stored = () => p.evaluate(async () => (await (await fetch('/api/agent-notify', { cache: 'no-store' })).json()).muted);
      const rowNotify = () => p.evaluate(async () => {
        const j = await (await fetch('/api/status', { cache: 'no-store' })).json();
        const a = (j.agents || []).find((x) => x.sessionName === 'ada');
        return a ? (a.notify === undefined ? 'absent' : a.notify) : 'missing';
      });
      const pressed = () => p.getAttribute('#d-mute', 'aria-pressed');
      // The bell-slash after the name in the agent list (and on cards): which agents' rows carry one.
      const marked = () => p.evaluate(() => [...document.querySelectorAll('.amuted')].filter((m) => m.offsetParent !== null)
        .map((m) => { const r = m.closest('[data-agent]'); return r ? r.dataset.agent : '?'; }));
      // M8: the agent writes to the person (a real reply, counted unread by the board), and its card's badge.
      const agentSays = (text) => fetch('http://127.0.0.1:' + PORT + '/api/reply', { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-kosmos-agent-token': AGENT_TOKEN },
        body: JSON.stringify({ from_pane: '', text }) }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
      // The badge and the bell-slash are read off the SAME element (a card or a list row), so "beside" means beside.
      const cardBadge = () => p.evaluate(() => {
        const vis = (x) => !!x && x.offsetParent !== null;
        const rows = [...document.querySelectorAll('[data-agent="ada"]')].filter(vis);
        const r = rows.find((x) => vis(x.querySelector('.dmbadge')));
        return r ? { badge: r.querySelector('.dmbadge').textContent.trim(), muted: vis(r.querySelector('.amuted')), on: r.className.split(' ')[0] }
          : { badge: null, muted: rows.some((x) => vis(x.querySelector('.amuted'))), on: null };
      });
      const waitBadge = (want) => p.waitForFunction((w) => {
        const rows = [...document.querySelectorAll('[data-agent="ada"]')].filter((r) => r.offsetParent !== null);
        return rows.some((r) => { const b = r.querySelector('.dmbadge'); return b && b.offsetParent !== null && b.textContent.trim() === w; });
      }, want, { timeout: 20000 }).catch(() => {});
      const openChat = async () => {
        await p.click('[data-tab="agents"]').catch(() => {});
        await p.click('.acard[data-agent="ada"]');
        await p.waitForSelector('#d-mute', { state: 'visible', timeout: 8000 });
      };

      // M8 starts from zero unread in each scheme (the light scheme's replies are read by its M1, but say so, not lean on it).
      await p.click('[data-tab="agents"]').catch(() => {});
      await p.evaluate(() => fetch('/api/agent/ada/seen', { method: 'POST' }).then((r) => r.text()));
      await p.waitForFunction(() => ![...document.querySelectorAll('[data-agent="ada"] .dmbadge')].some((b) => b.offsetParent !== null), null, { timeout: 20000 }).catch(() => {});
      // M8 CONTROL: unmuted, one reply while no chat is open shows "1" on its card.
      const said = await agentSays('one thing for you (' + scheme + ')');
      check(said.status === 200 && said.json && said.json.kept === true, t('M8 CONTROL: the board kept the agent\'s reply'), JSON.stringify(said));
      await waitBadge('1');
      const before = await cardBadge();
      check(before.badge === '1' && !before.muted, t('M8 CONTROL: unmuted, its card shows the unread count'), JSON.stringify(before));
      // M8: muted (through the board's own PUT, so the chat is never opened: the board hides the badge of the last agent
      // opened, whatever its mute, kosmos#11757), two more replies: the card keeps the bell-slash AND shows "3".
      const notifyPut = (nf) => p.evaluate((v) => fetch('/api/agent-notify', { method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'ada', notify: v }) }).then((r) => r.status), nf);
      check((await notifyPut('muted')) === 200, t('M8: the board took the mute'), 'refused');
      await p.waitForFunction(() => [...document.querySelectorAll('[data-agent="ada"] .amuted')].some((m) => m.offsetParent !== null), null, { timeout: 20000 }).catch(() => {});
      const kept = [];
      for (const n of [1, 2]) { const r = await agentSays('muted news ' + n + ' (' + scheme + ')'); kept.push(r.status === 200 && !!r.json && r.json.kept === true); }
      check(kept.every(Boolean), t('M8: the board kept both of the muted agent\'s replies'), JSON.stringify(kept));
      await waitBadge('3');
      const after = await cardBadge();
      check(after.badge === '3' && after.muted, t('M8: muted, its card still shows the unread count beside the bell-slash'), JSON.stringify({ after, replies: kept }));
      await p.screenshot({ path: path.join(OUT, 'card-muted-unread-' + scheme + '.png') });
      check((await notifyPut('all')) === 200, t('M8: unmuted again, so M1 starts with nobody muted'), 'refused');
      await p.waitForFunction(() => ![...document.querySelectorAll('[data-agent="ada"] .amuted')].some((m) => m.offsetParent !== null), null, { timeout: 20000 }).catch(() => {});

      await openChat();
      const beside = await p.evaluate(() => { const c = document.getElementById('d-conv'), m = document.getElementById('d-mute'); return !!c && !!m && c.parentElement === m.parentElement; });
      check(beside && (await pressed()) === 'false' && JSON.stringify(await stored()) === '[]', t('M1: the button sits beside read-aloud, unpressed, and nobody is muted'),
        JSON.stringify({ beside, pressed: await pressed(), stored: await stored() }));
      await p.locator('#d-talk-box .d-talk-caprow').screenshot({ path: path.join(OUT, 'header-unmuted-' + scheme + '.png') });

      await p.click('#d-mute');
      await p.waitForFunction(() => document.getElementById('d-mute').getAttribute('aria-pressed') === 'true' && !document.getElementById('d-mute').disabled, null, { timeout: 5000 }).catch(() => {});
      check(JSON.stringify(await stored()) === '["ada"]', t('M2: pressing it saves the agent as muted on the board'), JSON.stringify(await stored()));
      check((await pressed()) === 'true', t('M2: the button is pressed'), String(await pressed()));
      check((await rowNotify()) === 'muted', t('M2: the agents list carries notify muted on its row'), String(await rowNotify()));
      await p.waitForFunction(() => document.querySelectorAll('.amuted').length > 0, null, { timeout: 5000 }).catch(() => {});
      check(JSON.stringify(await marked()) === '["ada"]', t('M6: the agent list shows the bell-slash on its row, at once'), JSON.stringify(await marked()));
      check((await p.getAttribute('#d-mute', 'aria-label')) === "Unmute this agent's notifications", t('M2: the button says what pressing it now does'), String(await p.getAttribute('#d-mute', 'aria-label')));
      await p.locator('#d-talk-box .d-talk-caprow').screenshot({ path: path.join(OUT, 'header-muted-' + scheme + '.png') });
      await p.screenshot({ path: path.join(OUT, 'chat-muted-' + scheme + '.png') });

      await p.reload({ waitUntil: 'networkidle' });
      await pastFirstRun(p);
      await openChat();
      await p.waitForFunction(() => document.getElementById('d-mute').getAttribute('aria-pressed') === 'true', null, { timeout: 8000 }).catch(() => {});
      check((await pressed()) === 'true', t('M3: a reload keeps it'), String(await pressed()));
      check(JSON.stringify(await marked()) === '["ada"]', t('M6: after a reload the list still shows it'), JSON.stringify(await marked()));

      // M4: the shipped page's own sound and Mac-notice rules, fed a rise in each agent's unread count.
      const rang = await p.evaluate(() => {
        const pops = [];
        const real = playBubblePop, realOn = soundMasterOn, realDnd = soundIsQuietedByDnd;
        playBubblePop = () => pops.push(1);   // eslint-disable-line no-global-assign
        soundMasterOn = () => true; soundIsQuietedByDnd = () => false;   // sound on, so the control can only pass by popping
        const was = { seen: AGENT_DM_SEEN, last: BUBBLE_LAST, current: CURRENT };
        CURRENT = null;
        try {
          const run = (notify) => {
            AGENT_DM_SEEN = null; BUBBLE_LAST = 0; pops.length = 0;
            const rowAt = (n) => [{ sessionName: 'probe', name: 'Probe', dmUnread: n, ...(notify ? { notify } : {}) }];
            ringNewAgentMessages(rowAt(0)); ringNewAgentMessages(rowAt(1));
            const first = macNoticeRises(null, rowAt(0));
            return { pops: pops.length, notices: macNoticeRises(first.next, rowAt(1)).rises.length };
          };
          return { muted: run('muted'), control: run(null) };
        } finally { playBubblePop = real; soundMasterOn = realOn; soundIsQuietedByDnd = realDnd; AGENT_DM_SEEN = was.seen; BUBBLE_LAST = was.last; CURRENT = was.current; }   // eslint-disable-line no-global-assign
      });
      check(rang.control.pops === 1, t('M4 CONTROL: an unmuted agent\'s rise pops'), JSON.stringify(rang));
      check(rang.control.notices === 1, t('M4 CONTROL: an unmuted agent\'s rise is a Mac notice'), JSON.stringify(rang));
      check(rang.muted.pops === 0 && rang.muted.notices === 0, t('M4: a muted agent\'s rise plays no pop and makes no Mac notice'), JSON.stringify(rang));

      await p.click('#d-mute');
      await p.waitForFunction(() => document.getElementById('d-mute').getAttribute('aria-pressed') === 'false' && !document.getElementById('d-mute').disabled, null, { timeout: 5000 }).catch(() => {});
      await p.waitForFunction(() => document.querySelectorAll('.amuted').length === 0, null, { timeout: 5000 }).catch(() => {});
      check(JSON.stringify(await marked()) === '[]', t('M6: unmuted, no row shows the bell-slash'), JSON.stringify(await marked()));
      check(JSON.stringify(await stored()) === '[]' && (await rowNotify()) === 'absent' && (await pressed()) === 'false',
        t('M5: pressing it again unmutes, on the board and on the row'), JSON.stringify({ stored: await stored(), row: await rowNotify(), pressed: await pressed() }));

      // M7: muted from another device (a PUT this page did not make), the open chat's button follows on a poll.
      const elsewhere = (notify) => p.evaluate((nf) => fetch('/api/agent-notify', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'ada', notify: nf }) }).then((r) => r.status), notify);
      check((await elsewhere('muted')) === 200, t('M7 CONTROL: the board took the other device\'s mute'), 'refused');
      await p.waitForFunction(() => document.getElementById('d-mute').getAttribute('aria-pressed') === 'true', null, { timeout: 25000 }).catch(() => {});
      check((await pressed()) === 'true', t('M7: a mute from another device shows on the open chat, no reopen'), String(await pressed()));
      await elsewhere('all');
      await p.waitForFunction(() => document.getElementById('d-mute').getAttribute('aria-pressed') === 'false', null, { timeout: 25000 }).catch(() => {});
      check((await pressed()) === 'false', t('M7: and an unmute from there too'), String(await pressed()));

      check(!errs.length, t('no page errors'), errs.join(' | '));
      await p.close();
    }
  } catch (e) {
    bad('the check itself', String((e && e.message) || e));
  } finally {
    await browser.close().catch(() => {});
    srv.kill();
  }
  console.log('shots: ' + OUT);
  if (ran < 46) { console.log('agentmute: only ' + ran + ' checks ran, so this proved nothing'); process.exit(1); }
  if (failures) { console.log('agentmute: ' + failures + ' FAILED'); process.exit(1); }
  console.log('all checks passed');
})();
